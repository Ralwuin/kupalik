//! `appcache/stats` klasörünü izler; yalnızca bağlı hesabın dosyalarında yeni açılan başarımları kanala gönderir.

use crate::debounce::{Debouncer, WINDOW};
use crate::detect::{Detector, Unlock};
use crate::kv::parse;
use crate::stats::{progress, schema_bits, unlocked, Progress};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub struct WatchConfig {
    pub stats_dir: PathBuf,
    pub account_id: u32,
    /// Taban dosyası (`%APPDATA%/kupalik/baseline.json`); testlerde geçici yol.
    pub baseline_path: PathBuf,
    /// Şimdiki unix zamanı (testte sabitlenir).
    pub now: fn() -> u32,
    /// Okunamayan dosyanın yeniden deneme aralıkları (testte kısaltılır).
    pub retry_delays: &'static [Duration],
}

/// Şema henüz inmemiş ya da dosya yarım yazılmış olabilir: Steam dosyaya bir daha dokunmasa da yeniden okunur.
pub const RETRY_DELAYS: [Duration; 5] =
    [Duration::from_millis(500), Duration::from_millis(1500), Duration::from_secs(5), Duration::from_secs(20), Duration::from_secs(60)];

/// Yeni açılışları kalıcı listeye yazar; taban dosyasından önce çağrılır ki arada kapanırsa kayıp olmasın.
/// Döner: yazılabildi mi?
pub type Persist = Box<dyn Fn(&[Unlock]) -> bool + Send>;

/// İzleme sürdükçe canlı tutulur; düşürülünce izleme durur.
pub struct WatchHandle {
    _watcher: RecommendedWatcher,
    stopped: Arc<Mutex<bool>>,
}

impl Drop for WatchHandle {
    /// Süren kontrol bitene kadar bekler; bundan sonra eski hesabın dosyalarına yazılmaz.
    fn drop(&mut self) {
        *self.stopped.lock().unwrap_or_else(|e| e.into_inner()) = true;
    }
}

/// Açılış zamanı yazılmamış başarım için en fazla bu kadar beklenir (~7 sn); sonra kutlanmadan kaydedilir.
const UNTIMED_ATTEMPTS: usize = 3;

pub fn unix_now() -> u32 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as u32).unwrap_or(0)
}

/// `UserGameStats_<acct>_<app>.bin` → app kimliği (yalnızca bu hesap için).
pub fn app_id_of(path: &Path, account_id: u32) -> Option<u32> {
    let name = path.file_name()?.to_str()?;
    name.strip_prefix(&format!("UserGameStats_{account_id}_"))?.strip_suffix(".bin")?.parse().ok()
}

/// `UserGameStatsSchema_<app>.bin` → app kimliği.
fn schema_app_id_of(path: &Path) -> Option<u32> {
    path.file_name()?.to_str()?.strip_prefix("UserGameStatsSchema_")?.strip_suffix(".bin")?.parse().ok()
}

/// Bir oyunun şu anki açık başarımları; dosya yarım/bozuksa `None`.
pub fn read_current(stats_dir: &Path, path: &Path, app_id: u32) -> Option<Vec<(String, Option<u32>)>> {
    let schema = parse(&std::fs::read(stats_dir.join(format!("UserGameStatsSchema_{app_id}.bin"))).ok()?).ok()?;
    let user = parse(&std::fs::read(path).ok()?).ok()?;
    Some(unlocked(&user, &schema_bits(&schema, app_id)))
}

/// Steam'in saydığı başarımlarda gelinen yer; bu hesabın dosyası yoksa ya da o an yazılıyorsa `None`.
pub fn read_progress(stats_dir: &Path, account_id: u32, app_id: u32) -> Option<HashMap<String, Progress>> {
    let read = |name: String| parse(&std::fs::read(stats_dir.join(name)).ok()?).ok();
    let schema = read(format!("UserGameStatsSchema_{app_id}.bin"))?;
    let user = read(format!("UserGameStats_{account_id}_{app_id}.bin"))?;
    Some(progress(&user, &schema, app_id))
}

/// Yerel şemadaki başarım adları (api adı → görünen ad); sunucu bilgisi yokken bildirim için.
pub fn schema_names(stats_dir: &Path, app_id: u32) -> HashMap<String, String> {
    std::fs::read(stats_dir.join(format!("UserGameStatsSchema_{app_id}.bin")))
        .ok()
        .and_then(|b| parse(&b).ok())
        .map(|s| schema_bits(&s, app_id).into_values().map(|a| (a.api_name, a.display_name)).collect())
        .unwrap_or_default()
}

/// Bu hesabın yerelde istatistik dosyası olan tüm oyunları (aile paylaşımı dahil).
pub fn local_app_ids(stats_dir: &Path, account_id: u32) -> Vec<u32> {
    let mut ids: Vec<u32> = std::fs::read_dir(stats_dir)
        .map(|it| it.flatten().filter_map(|e| app_id_of(&e.path(), account_id)).collect())
        .unwrap_or_default();
    ids.sort_unstable();
    ids
}

fn save_baseline(path: &Path, detector: &Detector) {
    let _ = crate::util::write_atomic(path, &detector.to_json());
}

fn user_files(cfg: &WatchConfig) -> Vec<PathBuf> {
    std::fs::read_dir(&cfg.stats_dir)
        .map(|it| it.flatten().map(|e| e.path()).filter(|p| app_id_of(p, cfg.account_id).is_some()).collect())
        .unwrap_or_default()
}

/// İlk açılış (taban yok): bütün oyunların şimdiki durumunu taban olarak al (olay üretmez).
fn seed_existing(cfg: &WatchConfig, detector: &Mutex<Detector>) {
    let mut d = detector.lock().expect("taban kilidi");
    for path in user_files(cfg) {
        let Some(app) = app_id_of(&path, cfg.account_id) else { continue };
        if let Some(current) = read_current(&cfg.stats_dir, &path, app) {
            d.seed(app, current.into_iter().map(|(n, _)| n));
        }
    }
    save_baseline(&cfg.baseline_path, &d);
}

struct Worker {
    cfg: WatchConfig,
    detector: Arc<Mutex<Detector>>,
    persist: Persist,
    tx: Sender<Vec<Unlock>>,
    stopped: Arc<Mutex<bool>>,
}

impl Worker {
    /// Dosyayı tabanla karşılaştırıp yeni açılanları gönderir. Döner: dosya birazdan yeniden okunmalı mı?
    fn check(&self, path: &Path, attempt: usize) -> bool {
        let Some(app) = app_id_of(path, self.cfg.account_id) else { return false };
        let Some(mut current) = read_current(&self.cfg.stats_dir, path, app) else { return true };
        // İzleyici bırakıldıysa (çıkış, hesap değişimi) hiçbir dosyaya yazılmaz.
        let stopped = self.stopped.lock().expect("durdurma kilidi");
        if *stopped {
            return false;
        }
        let mut d = self.detector.lock().expect("taban kilidi");
        // Açılış zamanı henüz yazılmamışsa kutlanıp kutlanmayacağı bilinmez: kısa süre beklenir.
        let mut waiting = false;
        if attempt < UNTIMED_ATTEMPTS {
            current.retain(|(name, at)| {
                let wait = at.is_none() && !d.knows(app, name);
                waiting |= wait;
                !wait
            });
        }
        let unlocks = d.on_file(app, &current, (self.cfg.now)());
        if !unlocks.is_empty() {
            // Kaydedilemediyse diskteki taban ilerlemez: uygulama kapanırsa sonraki açılışta yeniden yakalanır.
            if (self.persist)(&unlocks) {
                save_baseline(&self.cfg.baseline_path, &d);
            }
            let _ = self.tx.send(unlocks);
        }
        waiting
    }

    /// `startup`: uygulama kapalıyken değişmiş olabilecek dosyalar; olaylardan önce bir kez bakılır.
    fn run(self, events: mpsc::Receiver<PathBuf>, startup: Vec<PathBuf>) {
        let mut deb = Debouncer::new(WINDOW);
        let mut retries: HashMap<PathBuf, (Instant, usize)> = HashMap::new();
        let mut due: Vec<(PathBuf, usize)> = startup.into_iter().map(|p| (p, 0)).collect();
        loop {
            for (path, attempt) in due.drain(..) {
                if self.check(&path, attempt) {
                    if let Some(delay) = self.cfg.retry_delays.get(attempt) {
                        retries.insert(path, (Instant::now() + *delay, attempt + 1));
                    }
                }
            }
            match events.recv_timeout(Duration::from_millis(50)) {
                Ok(p) => deb.push(p, Instant::now()),
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
            let now = Instant::now();
            for path in deb.due(now) {
                retries.remove(&path); // yeni yazım: denemeler baştan
                due.push((path, 0));
            }
            let ready: Vec<PathBuf> = retries.iter().filter(|(_, (at, _))| *at <= now).map(|(p, _)| p.clone()).collect();
            for path in ready {
                if let Some((_, attempt)) = retries.remove(&path) {
                    due.push((path, attempt));
                }
            }
        }
    }
}

/// Bir dosya yazımında açılan başarımlar tek paket (`Vec`) olarak gönderilir: tek sunucu kaydı, sıralı bildirimler.
pub fn start(cfg: WatchConfig, detector: Arc<Mutex<Detector>>, persist: Persist, tx: Sender<Vec<Unlock>>) -> notify::Result<WatchHandle> {
    let (ev_tx, ev_rx) = mpsc::channel::<PathBuf>();
    let account = cfg.account_id;
    let dir = cfg.stats_dir.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            for p in ev.paths {
                if app_id_of(&p, account).is_some() {
                    let _ = ev_tx.send(p);
                } else if let Some(app) = schema_app_id_of(&p) {
                    // Şema oyuncu dosyasından sonra inebilir: o oyuna yeniden bakılır.
                    let user = dir.join(format!("UserGameStats_{account}_{app}.bin"));
                    if user.exists() {
                        let _ = ev_tx.send(user);
                    }
                }
            }
        }
    })?;
    // Taramadan önce izlemeye başlanır: tarama sürerken yazılan dosyanın olayı kaçmaz.
    watcher.watch(&cfg.stats_dir, RecursiveMode::NonRecursive)?;

    let first_time = detector.lock().expect("taban kilidi").is_empty();
    let startup = if first_time {
        seed_existing(&cfg, &detector);
        Vec::new()
    } else {
        user_files(&cfg)
    };
    let stopped = Arc::new(Mutex::new(false));
    let worker = Worker { cfg, detector, persist, tx, stopped: stopped.clone() };
    std::thread::spawn(move || worker.run(ev_rx, startup));

    Ok(WatchHandle { _watcher: watcher, stopped })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kv::{encode, o, Kv};
    use std::sync::mpsc::Receiver;

    const ACCT: u32 = 39_734_273;
    const NOW: u32 = 1_800_000_000;
    fn fixed_now() -> u32 {
        NOW
    }

    fn write_schema(dir: &Path, app: u32) {
        let bit = |n: &str| o(&[("name", Kv::Str(n.into())), ("display", o(&[("name", o(&[("english", Kv::Str(n.into()))]))]))]);
        let schema = o(&[(&app.to_string(), o(&[("stats", o(&[("1", o(&[("bits", o(&[("0", bit("A")), ("1", bit("B"))]))]))]))]))]);
        std::fs::write(dir.join(format!("UserGameStatsSchema_{app}.bin")), encode(&schema)).unwrap();
    }

    fn user_bytes(bits: i32) -> Vec<u8> {
        encode(&o(&[("cache", o(&[("1", o(&[
            ("data", Kv::Int(bits)),
            ("AchievementTimes", o(&[("0", Kv::Int((NOW - 5) as i32)), ("1", Kv::Int((NOW - 5) as i32))])),
        ]))]))]))
    }

    fn setup() -> (tempfile::TempDir, WatchConfig, Arc<Mutex<Detector>>, Receiver<Vec<Unlock>>, Sender<Vec<Unlock>>) {
        let tmp = tempfile::tempdir().unwrap();
        let cfg = WatchConfig {
            stats_dir: tmp.path().to_path_buf(),
            account_id: ACCT,
            baseline_path: tmp.path().join("baseline.json"),
            now: fixed_now,
            retry_delays: &RETRY_DELAYS,
        };
        let (tx, rx) = mpsc::channel();
        (tmp, cfg, Arc::new(Mutex::new(Detector::new())), rx, tx)
    }

    fn none() -> Persist {
        Box::new(|_| true)
    }

    fn names(got: &[Vec<Unlock>]) -> Vec<&str> {
        got.iter().flatten().map(|u| u.api_name.as_str()).collect()
    }

    fn drain(rx: &Receiver<Vec<Unlock>>, wait: Duration) -> Vec<Vec<Unlock>> {
        let mut out = Vec::new();
        let end = Instant::now() + wait;
        while let Ok(u) = rx.recv_timeout(end.saturating_duration_since(Instant::now())) {
            out.push(u);
        }
        out
    }

    #[test]
    fn app_id_of_filters_by_account() {
        assert_eq!(app_id_of(Path::new("x/UserGameStats_39734273_367520.bin"), ACCT), Some(367520));
        assert_eq!(app_id_of(Path::new("x/UserGameStats_1_367520.bin"), ACCT), None);
        assert_eq!(app_id_of(Path::new("x/UserGameStatsSchema_367520.bin"), ACCT), None);
    }

    #[test]
    fn existing_files_are_seeded_without_events() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        std::fs::write(tmp.path().join(format!("UserGameStats_{ACCT}_10.bin")), user_bytes(0b01)).unwrap();
        let _h = start(cfg, det.clone(), none(), tx).unwrap();
        assert!(drain(&rx, Duration::from_millis(600)).is_empty());
        assert!(det.lock().unwrap().knows_app(10));
    }

    #[test]
    fn watcher_emits_once_for_a_rewritten_file() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b01)).unwrap();
        let _h = start(cfg, det, none(), tx).unwrap();
        for _ in 0..8 {
            std::fs::write(&f, user_bytes(0b11)).unwrap();
            std::thread::sleep(Duration::from_millis(30));
        }
        let got = drain(&rx, Duration::from_millis(1500));
        assert_eq!(got, vec![vec![Unlock { app_id: 10, api_name: "B".into(), unlocked_at: Some(NOW - 5), celebrate: true }]]);
    }

    #[test]
    fn several_unlocks_in_one_write_arrive_as_one_batch() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b00)).unwrap();
        let _h = start(cfg, det, none(), tx).unwrap();
        std::fs::write(&f, user_bytes(0b11)).unwrap();
        let got = drain(&rx, Duration::from_millis(1200));
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].iter().map(|u| u.api_name.as_str()).collect::<Vec<_>>(), vec!["A", "B"]);
    }

    #[test]
    fn watcher_ignores_other_accounts() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let _h = start(cfg, det, none(), tx).unwrap();
        std::fs::write(tmp.path().join("UserGameStats_999_10.bin"), user_bytes(0b11)).unwrap();
        assert!(drain(&rx, Duration::from_millis(900)).is_empty());
    }

    #[test]
    fn the_baseline_on_disk_waits_until_the_unlock_is_saved() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b01)).unwrap();
        let baseline = cfg.baseline_path.clone();
        let _h = start(cfg, det, Box::new(|_| false), tx).unwrap();
        std::fs::write(&f, user_bytes(0b11)).unwrap();
        assert_eq!(names(&drain(&rx, Duration::from_millis(1200))), vec!["B"], "bildirim yine gösterilir");
        let saved = Detector::from_json(&std::fs::read_to_string(baseline).unwrap()).unwrap();
        assert!(!saved.knows(10, "B"), "uygulama kapanırsa sonraki açılışta yeniden yakalanır");
    }

    #[test]
    fn half_written_file_is_retried_on_next_event() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b00)).unwrap();
        let _h = start(cfg, det, none(), tx).unwrap();
        let full = user_bytes(0b01);
        std::fs::write(&f, &full[..full.len() - 4]).unwrap();
        assert!(drain(&rx, Duration::from_millis(700)).is_empty());
        std::fs::write(&f, &full).unwrap();
        let got = drain(&rx, Duration::from_millis(1200));
        assert_eq!(got.len(), 1);
        assert_eq!(got[0][0].api_name, "A");
    }

    #[test]
    fn local_app_ids_lists_only_this_account() {
        let (tmp, ..) = setup();
        std::fs::write(tmp.path().join(format!("UserGameStats_{ACCT}_20.bin")), b"x").unwrap();
        std::fs::write(tmp.path().join(format!("UserGameStats_{ACCT}_10.bin")), b"x").unwrap();
        std::fs::write(tmp.path().join("UserGameStats_5_30.bin"), b"x").unwrap();
        assert_eq!(local_app_ids(tmp.path(), ACCT), vec![10, 20]);
    }

    #[test]
    fn schema_names_reads_display_names() {
        let (tmp, ..) = setup();
        write_schema(tmp.path(), 10);
        assert_eq!(schema_names(tmp.path(), 10).get("A").map(String::as_str), Some("A"));
        assert!(schema_names(tmp.path(), 99).is_empty());
    }

    #[test]
    fn baseline_is_written_to_disk() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b00)).unwrap();
        let path = cfg.baseline_path.clone();
        let _h = start(cfg, det, none(), tx).unwrap();
        std::fs::write(&f, user_bytes(0b01)).unwrap();
        drain(&rx, Duration::from_millis(1200));
        let saved = Detector::from_json(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert!(saved.knows_app(10));
    }

    #[test]
    fn an_unlock_is_not_lost_when_the_schema_arrives_after_it() {
        let (tmp, cfg, det, rx, tx) = setup();
        let _h = start(cfg, det, none(), tx).unwrap();
        std::fs::write(tmp.path().join(format!("UserGameStats_{ACCT}_10.bin")), user_bytes(0b01)).unwrap();
        assert!(drain(&rx, Duration::from_millis(600)).is_empty());
        write_schema(tmp.path(), 10);
        let got = drain(&rx, Duration::from_millis(1500));
        assert_eq!(names(&got), vec!["A"]);
        assert!(got[0][0].celebrate);
    }

    #[test]
    fn unlocks_made_while_the_app_was_closed_are_reported_at_startup() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        std::fs::write(tmp.path().join(format!("UserGameStats_{ACCT}_10.bin")), user_bytes(0b11)).unwrap();
        det.lock().unwrap().seed(10, ["A".to_string()]);
        let _h = start(cfg, det, none(), tx).unwrap();
        assert_eq!(names(&drain(&rx, Duration::from_millis(1000))), vec!["B"]);
    }

    #[test]
    fn an_unlock_without_a_time_yet_is_celebrated_once_the_time_is_written() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b00)).unwrap();
        let _h = start(cfg, det, none(), tx).unwrap();
        std::fs::write(&f, encode(&o(&[("cache", o(&[("1", o(&[("data", Kv::Int(1))]))]))]))).unwrap();
        std::thread::sleep(Duration::from_millis(500));
        std::fs::write(&f, user_bytes(0b01)).unwrap();
        let got = drain(&rx, Duration::from_millis(1500));
        assert_eq!(names(&got), vec!["A"]);
        assert!(got[0][0].celebrate);
    }

    #[test]
    fn an_unlock_that_never_gets_a_time_is_still_recorded() {
        let (tmp, mut cfg, det, rx, tx) = setup();
        const FAST: [Duration; 5] = [Duration::from_millis(100); 5];
        cfg.retry_delays = &FAST;
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b00)).unwrap();
        let _h = start(cfg, det, none(), tx).unwrap();
        std::fs::write(&f, encode(&o(&[("cache", o(&[("1", o(&[("data", Kv::Int(1))]))]))]))).unwrap();
        let got = drain(&rx, Duration::from_millis(1500));
        assert_eq!(names(&got), vec!["A"]);
        assert!(!got[0][0].celebrate);
    }

    #[test]
    fn unlocks_are_made_durable_before_the_baseline_forgets_them() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b00)).unwrap();
        let baseline = cfg.baseline_path.clone();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        let persist: Persist = Box::new(move |u| {
            let on_disk = std::fs::read_to_string(&baseline).unwrap();
            log.lock().unwrap().push((u[0].api_name.clone(), on_disk.contains("\"A\"")));
            true
        });
        let _h = start(cfg, det, persist, tx).unwrap();
        std::fs::write(&f, user_bytes(0b01)).unwrap();
        drain(&rx, Duration::from_millis(1000));
        assert_eq!(*seen.lock().unwrap(), vec![("A".to_string(), false)]);
    }

    #[test]
    fn nothing_is_written_after_the_watcher_is_dropped() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b00)).unwrap();
        let baseline = cfg.baseline_path.clone();
        let h = start(cfg, det, none(), tx).unwrap();
        std::fs::write(&f, user_bytes(0b01)).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        drop(h);
        std::fs::remove_file(&baseline).unwrap();
        assert!(drain(&rx, Duration::from_millis(800)).is_empty());
        assert!(!baseline.exists(), "eski hesabın tabanı geri yazılmamalı");
    }
}
