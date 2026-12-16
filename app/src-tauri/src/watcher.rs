//! `appcache/stats` klasörünü izler; yalnızca bağlı hesabın dosyalarında yeni açılan başarımları kanala gönderir.

use crate::debounce::{Debouncer, WINDOW};
use crate::detect::{Detector, Unlock};
use crate::kv::parse;
use crate::stats::{schema_bits, unlocked};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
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
}

/// İzleme sürdükçe canlı tutulur; düşürülünce izleme durur.
pub struct WatchHandle {
    _watcher: RecommendedWatcher,
}

pub fn unix_now() -> u32 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as u32).unwrap_or(0)
}

/// `UserGameStats_<acct>_<app>.bin` → app kimliği (yalnızca bu hesap için).
pub fn app_id_of(path: &Path, account_id: u32) -> Option<u32> {
    let name = path.file_name()?.to_str()?;
    name.strip_prefix(&format!("UserGameStats_{account_id}_"))?.strip_suffix(".bin")?.parse().ok()
}

/// Bir oyunun şu anki açık başarımları; dosya yarım/bozuksa `None`.
pub fn read_current(stats_dir: &Path, path: &Path, app_id: u32) -> Option<Vec<(String, Option<u32>)>> {
    let schema = parse(&std::fs::read(stats_dir.join(format!("UserGameStatsSchema_{app_id}.bin"))).ok()?).ok()?;
    let user = parse(&std::fs::read(path).ok()?).ok()?;
    Some(unlocked(&user, &schema_bits(&schema, app_id)))
}

/// Yerel şemadaki başarım adları (api adı → görünen ad); sunucu bilgisi yokken bildirim için.
pub fn schema_names(stats_dir: &Path, app_id: u32) -> std::collections::HashMap<String, String> {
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
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let tmp = path.with_extension("json.tmp");
    if std::fs::write(&tmp, detector.to_json()).is_ok() {
        let _ = std::fs::rename(&tmp, path);
    }
}

/// Açılışta: tabanda olmayan oyunların şimdiki durumunu taban olarak al (olay üretmez).
fn seed_existing(cfg: &WatchConfig, detector: &Mutex<Detector>) {
    let Ok(entries) = std::fs::read_dir(&cfg.stats_dir) else { return };
    let mut d = detector.lock().expect("taban kilidi");
    for e in entries.flatten() {
        let path = e.path();
        let Some(app) = app_id_of(&path, cfg.account_id) else { continue };
        if d.knows_app(app) {
            continue;
        }
        if let Some(current) = read_current(&cfg.stats_dir, &path, app) {
            d.seed(app, current.into_iter().map(|(n, _)| n));
        }
    }
    save_baseline(&cfg.baseline_path, &d);
}

/// Bir dosya yazımında açılan başarımlar tek paket (`Vec`) olarak gönderilir: tek sunucu kaydı, sıralı bildirimler.
pub fn start(cfg: WatchConfig, detector: Arc<Mutex<Detector>>, tx: Sender<Vec<Unlock>>) -> notify::Result<WatchHandle> {
    seed_existing(&cfg, &detector);

    let (ev_tx, ev_rx) = mpsc::channel::<PathBuf>();
    let account = cfg.account_id;
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            for p in ev.paths {
                if app_id_of(&p, account).is_some() {
                    let _ = ev_tx.send(p);
                }
            }
        }
    })?;
    watcher.watch(&cfg.stats_dir, RecursiveMode::NonRecursive)?;

    std::thread::spawn(move || {
        let mut deb = Debouncer::new(WINDOW);
        loop {
            match ev_rx.recv_timeout(Duration::from_millis(50)) {
                Ok(p) => deb.push(p, Instant::now()),
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
            for path in deb.due(Instant::now()) {
                let Some(app) = app_id_of(&path, cfg.account_id) else { continue };
                // Yarım/bozuk dosya: taban değişmez; Steam'in bir sonraki yazımında yeniden denenir.
                let Some(current) = read_current(&cfg.stats_dir, &path, app) else { continue };
                let unlocks = {
                    let mut d = detector.lock().expect("taban kilidi");
                    let u = d.on_file(app, &current, (cfg.now)());
                    if !u.is_empty() {
                        save_baseline(&cfg.baseline_path, &d);
                    }
                    u
                };
                if !unlocks.is_empty() && tx.send(unlocks).is_err() {
                    return;
                }
            }
        }
    });

    Ok(WatchHandle { _watcher: watcher })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kv::{encode, o, Kv};
    use std::sync::mpsc::Receiver;

    const ACCT: u32 = 124_985_259;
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
        };
        let (tx, rx) = mpsc::channel();
        (tmp, cfg, Arc::new(Mutex::new(Detector::new())), rx, tx)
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
        assert_eq!(app_id_of(Path::new("x/UserGameStats_124985259_367520.bin"), ACCT), Some(367520));
        assert_eq!(app_id_of(Path::new("x/UserGameStats_1_367520.bin"), ACCT), None);
        assert_eq!(app_id_of(Path::new("x/UserGameStatsSchema_367520.bin"), ACCT), None);
    }

    #[test]
    fn existing_files_are_seeded_without_events() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        std::fs::write(tmp.path().join(format!("UserGameStats_{ACCT}_10.bin")), user_bytes(0b01)).unwrap();
        let _h = start(cfg, det.clone(), tx).unwrap();
        assert!(drain(&rx, Duration::from_millis(600)).is_empty());
        assert!(det.lock().unwrap().knows_app(10));
    }

    #[test]
    fn watcher_emits_once_for_a_rewritten_file() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b01)).unwrap();
        let _h = start(cfg, det, tx).unwrap();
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
        let _h = start(cfg, det, tx).unwrap();
        std::fs::write(&f, user_bytes(0b11)).unwrap();
        let got = drain(&rx, Duration::from_millis(1200));
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].iter().map(|u| u.api_name.as_str()).collect::<Vec<_>>(), vec!["A", "B"]);
    }

    #[test]
    fn watcher_ignores_other_accounts() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let _h = start(cfg, det, tx).unwrap();
        std::fs::write(tmp.path().join("UserGameStats_999_10.bin"), user_bytes(0b11)).unwrap();
        assert!(drain(&rx, Duration::from_millis(900)).is_empty());
    }

    #[test]
    fn half_written_file_is_retried_on_next_event() {
        let (tmp, cfg, det, rx, tx) = setup();
        write_schema(tmp.path(), 10);
        let f = tmp.path().join(format!("UserGameStats_{ACCT}_10.bin"));
        std::fs::write(&f, user_bytes(0b00)).unwrap();
        let _h = start(cfg, det, tx).unwrap();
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
        let _h = start(cfg, det, tx).unwrap();
        std::fs::write(&f, user_bytes(0b01)).unwrap();
        drain(&rx, Duration::from_millis(1200));
        let saved = Detector::from_json(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert!(saved.knows_app(10));
    }
}
