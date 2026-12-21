//! Motor: açılış, ilk kurulum aktarımı, canlı yakalama → bildirim → sunucu kaydı, oyun takibi ve periyodik senkron.
//! Saf kurallar `engine_logic`, `presence`, `detect`, `toast_queue` içinde test edilir; burası onları bağlar.

use crate::api::{AchInfo, Api, ApiError};
use crate::auth;
use crate::config::SUPABASE_URL;
use crate::detect::{Detector, Unlock};
use crate::engine_logic::{account_switched, drain_sync, flush_pending, name_chunks, offline_summary, retry_backoff, unlock_toast, LocalState};
use crate::pending::{retry_delays, PendingStore};
use crate::presence::{PresenceAction, PresenceTracker, POLL_SECS};
use crate::scoring::{level_for, points_for};
use crate::steam_locator::{running_app_id, stats_dir, steam_path};
use crate::toast::ToastController;
use crate::toast_queue::{ToastKind, ToastPayload, ToastTier};
use crate::util::account_id;
use crate::watcher::{self, WatchConfig, WatchHandle};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const FULL_SYNC_EVERY: Duration = Duration::from_secs(6 * 3600);
/// Bekleyen (kaydedilemeyen) açılışlar varken bu aralıkla yeniden gönderilir.
const PENDING_FLUSH_EVERY: Duration = Duration::from_secs(180);
/// Bildirim için başarım bilgisi en fazla bu kadar beklenir; gelmezse nötr bildirim gösterilir.
const GAME_INFO_TIMEOUT: Duration = Duration::from_millis(1500);
const RATE_LIMIT_PAUSE: Duration = Duration::from_secs(60);
const REGISTER_CHUNK: usize = 300;
const SESSION_LOST: &str = "Oturumun sona erdi. Steam ile yeniden giriş yap.";

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub signed_in: bool,
    pub steam_found: bool,
    /// None: henüz bilinmiyor; Some(false): Steam "Oyun ayrıntıları" gizli.
    pub privacy_ok: Option<bool>,
    /// İlk aktarım sürerken kalan oyun sayısı.
    pub importing: Option<u32>,
    pub last_sync: Option<i64>,
    pub now_playing: Option<u32>,
    pub error: Option<String>,
}

struct GameInfo {
    name: String,
    achs: HashMap<String, AchInfo>,
}

enum FirstRun {
    Done,
    /// Steam "Oyun ayrıntıları" gizli: kullanıcı düzeltip "Tekrar dene"ye basmalı.
    Private,
    /// Geçici hata (ağ, Steam): kendiliğinden yeniden denenir.
    Failed,
    /// Oturum geçersiz: yeniden giriş istendi, aktarım durdu.
    SessionLost,
}

pub struct Engine {
    app: AppHandle,
    data_dir: PathBuf,
    status: Mutex<Status>,
    api: tokio::sync::RwLock<Option<Arc<Api>>>,
    pending: tokio::sync::Mutex<PendingStore>,
    info: tokio::sync::Mutex<HashMap<u32, Arc<GameInfo>>>,
    local: Mutex<LocalState>,
    caught_live: AtomicU64,
    stats_dir: Mutex<Option<PathBuf>>,
    watch: Mutex<Option<WatchHandle>>,
    started: Mutex<bool>,
    /// Oturum her yeniden başladığında artar; eski arka plan döngüleri bunu görünce durur.
    generation: AtomicU64,
    /// Açık oyun oturumu (kapanışta kapatılır).
    open_session: Mutex<Option<i64>>,
    platinum_seen: Mutex<Option<HashSet<u32>>>,
}

impl Engine {
    pub fn new(app: AppHandle) -> Arc<Self> {
        let data_dir = app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("kupalik"));
        let _ = std::fs::create_dir_all(&data_dir);
        let local = std::fs::read_to_string(data_dir.join("state.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        Arc::new(Self {
            pending: tokio::sync::Mutex::new(PendingStore::open(data_dir.join("pending.json"))),
            app,
            data_dir,
            status: Mutex::new(Status::default()),
            api: tokio::sync::RwLock::new(None),
            info: tokio::sync::Mutex::new(HashMap::new()),
            local: Mutex::new(local),
            caught_live: AtomicU64::new(0),
            stats_dir: Mutex::new(None),
            watch: Mutex::new(None),
            started: Mutex::new(false),
            generation: AtomicU64::new(0),
            open_session: Mutex::new(None),
            platinum_seen: Mutex::new(None),
        })
    }

    pub fn status(&self) -> Status {
        self.status.lock().expect("durum").clone()
    }

    fn set_status(&self, f: impl FnOnce(&mut Status)) {
        let s = {
            let mut s = self.status.lock().expect("durum");
            f(&mut s);
            s.clone()
        };
        let _ = self.app.emit("status:changed", s);
    }

    fn save_local(&self) {
        let s = self.local.lock().expect("yerel").clone();
        let _ = std::fs::write(self.data_dir.join("state.json"), serde_json::to_string(&s).unwrap_or_default());
    }

    fn toasts(&self) -> Arc<ToastController> {
        self.app.state::<Arc<ToastController>>().inner().clone()
    }

    pub async fn api(&self) -> Option<Arc<Api>> {
        self.api.read().await.clone()
    }

    fn alive(&self, generation: u64) -> bool {
        self.generation.load(Ordering::SeqCst) == generation
    }

    /// Açılış: Steam'i bul; kayıtlı oturum varsa izleyiciyi internetten önce başlat (çevrimdışıyken
    /// açılan başarımlar da yakalanır, bağlantı gelince gönderilir), sonra oturumu yenile.
    pub async fn boot(self: Arc<Self>) {
        let dir = steam_path().and_then(|p| stats_dir(&p).ok());
        self.set_status(|s| s.steam_found = dir.is_some());
        *self.stats_dir.lock().expect("klasör") = dir;

        let Some(rt) = auth::load_refresh_token() else { return };
        let cached = self.local.lock().expect("yerel").steam_id;
        if let Some(steam_id) = cached {
            self.start_watcher(steam_id);
        }
        // Bu sırada kullanıcı çıkış yapar ya da başka hesapla girerse bu döngü sessizce çekilir.
        let gen0 = self.generation.load(Ordering::SeqCst);
        let mut attempt = 0;
        loop {
            let result = auth::refresh(&rt).await;
            if !self.alive(gen0) || *self.started.lock().expect("başlangıç") {
                return;
            }
            match result {
                Ok(session) => {
                    let _ = auth::store_refresh_token(&session.refresh_token);
                    self.start_signed_in(session).await;
                    return;
                }
                Err(auth::AuthError::Network(_)) => {
                    self.set_status(|s| s.error = Some("İnternet bağlantısı yok. Bağlantı gelince yeniden denenecek.".into()));
                    tokio::time::sleep(retry_backoff(attempt)).await;
                    attempt += 1;
                }
                Err(_) => {
                    auth::clear();
                    self.set_status(|s| s.error = Some(SESSION_LOST.into()));
                    return;
                }
            }
        }
    }

    /// Pencereden "Steam ile giriş yap". Giriş bitince döner; aktarım arka planda sürer.
    pub async fn login(self: Arc<Self>) -> Result<(), String> {
        let session = tauri::async_runtime::spawn_blocking(|| {
            auth::login_via_browser(|url| {
                let _ = tauri_plugin_opener::open_url(url, None::<&str>);
            })
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| match e {
            auth::AuthError::Login { message, .. } => message,
            auth::AuthError::Timeout => "Giriş 5 dakika içinde tamamlanmadı. Yeniden dene.".into(),
            _ => "Giriş tamamlanamadı. Yeniden dene.".into(),
        })?;
        auth::store_refresh_token(&session.refresh_token).map_err(|_| "Oturum kaydedilemedi.".to_string())?;
        tauri::async_runtime::spawn(async move { self.start_signed_in(session).await });
        Ok(())
    }

    async fn start_signed_in(self: &Arc<Self>, session: auth::Session) {
        {
            let mut started = self.started.lock().expect("başlangıç");
            if *started {
                return;
            }
            *started = true;
        }
        let generation = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        let user_id = session.user_id.clone();
        let api = Arc::new(Api::new(SUPABASE_URL, session));

        // Yerel durum başka bir hesaba aitse (oturum düştükten sonra farklı hesapla giriş) sıfırla:
        // eski hesabın izleyicisi, bekleyenleri ve "kurulum bitti" bilgisi yeni hesaba karışmasın.
        // Yeni oturum ancak temizlikten sonra devreye girer (eski izleyicinin paketi yeni hesaba gitmesin).
        let server_steam_id = api.own_steam_id().await.ok();
        let switched = account_switched(&self.local.lock().expect("yerel"), &user_id, server_steam_id);
        if switched {
            if let Some(old) = self.api.write().await.take() {
                old.retire();
            }
            self.clear_account_data().await;
            *self.open_session.lock().expect("oturum") = None;
            self.set_status(|s| {
                s.privacy_ok = None;
                s.last_sync = None;
                s.now_playing = None;
            });
        }
        {
            let mut l = self.local.lock().expect("yerel");
            // Kimliği bilinmeyen eski durum, SteamID doğrulanmadan bu hesaba bağlanmaz.
            if l.user_id.is_some() || server_steam_id.is_some() || !l.setup_done {
                l.user_id = Some(user_id);
            }
            if server_steam_id.is_some() {
                l.steam_id = server_steam_id;
            }
        }
        self.save_local();
        if !self.alive(generation) {
            return; // bu arada çıkış yapıldı
        }
        if let Some(old) = self.api.write().await.replace(api.clone()) {
            old.retire();
        }
        let setup_done = self.local.lock().expect("yerel").setup_done;
        self.set_status(|s| {
            s.signed_in = true;
            s.error = None;
            // İlk aktarım henüz başlamadıysa pencere boş profil yerine aktarım ekranını göstersin.
            if !setup_done {
                s.importing = Some(0);
            }
        });

        // Hesabın SteamID'si saklanır: sonraki açılışlarda izleyici internetsiz başlar.
        let steam_id = self.local.lock().expect("yerel").steam_id;
        if let Some(id) = steam_id {
            self.start_watcher(id);
        }

        if setup_done {
            self.full_sync(&api, true).await;
        } else {
            let mut attempt = 0;
            loop {
                if !self.alive(generation) {
                    return;
                }
                match self.first_run(&api, steam_id).await {
                    FirstRun::Done => break,
                    FirstRun::Private => {
                        self.set_status(|s| s.importing = None);
                        *self.started.lock().expect("başlangıç") = false;
                        return;
                    }
                    FirstRun::SessionLost => {
                        self.set_status(|s| s.importing = None);
                        return;
                    }
                    FirstRun::Failed => {
                        tokio::time::sleep(retry_backoff(attempt)).await;
                        attempt += 1;
                    }
                }
            }
        }

        self.spawn_presence(api.clone(), generation);
        self.spawn_periodic(api.clone(), generation);
        self.flush(&api).await;
    }

    /// Oturum yenilenemiyor (token iptal/süresi dolmuş): yeniden giriş istenir, açılışlar bekleyende kalır.
    pub(crate) async fn session_lost(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
        if let Some(old) = self.api.write().await.take() {
            old.retire();
        }
        *self.started.lock().expect("başlangıç") = false;
        auth::clear();
        self.set_status(|s| {
            s.signed_in = false;
            s.error = Some(SESSION_LOST.into());
        });
    }

    /// Oturum düştü ama yalnızca bu istek hâlâ geçerli oturuma aitse: eski bir oturumun 401'i yeni girişi bozmasın.
    async fn session_lost_for(&self, api: &Api) {
        let current = self.api().await.is_some_and(|a| std::ptr::eq(Arc::as_ptr(&a), api));
        if current && api.is_active() {
            self.session_lost().await;
        }
    }

    async fn flush(&self, api: &Api) {
        let mut store = self.pending.lock().await;
        if store.all().is_empty() {
            return;
        }
        let res = flush_pending(api, &mut store).await;
        drop(store);
        if res == Err(ApiError::Unauthorized) {
            self.session_lost_for(api).await;
        }
    }

    /// İlk kurulum: kütüphane + yerel (aile paylaşımı) oyunlar + tüm başarımlar.
    async fn first_run(&self, api: &Arc<Api>, steam_id: Option<u64>) -> FirstRun {
        match api.sync_library().await {
            Err(ApiError::GameDetailsPrivate) => {
                self.set_status(|s| s.privacy_ok = Some(false));
                return FirstRun::Private;
            }
            Err(_) => {
                self.set_status(|s| s.error = Some("Steam kütüphanen okunamadı. Birazdan kendiliğinden yeniden denenecek.".into()));
                return FirstRun::Failed;
            }
            Ok(pending) => self.set_status(|s| {
                s.privacy_ok = Some(true);
                s.importing = Some(pending);
                s.error = None;
            }),
        }
        let dir = self.stats_dir.lock().expect("klasör").clone();
        if let (Some(dir), Some(steam_id)) = (dir, steam_id) {
            let ids = watcher::local_app_ids(&dir, account_id(steam_id));
            for chunk in ids.chunks(REGISTER_CHUNK) {
                let _ = api.register_local_games(chunk).await;
            }
        }
        match self.drain(api).await {
            Ok(()) => {}
            Err(ApiError::Unauthorized) => {
                self.session_lost_for(api).await;
                return FirstRun::SessionLost;
            }
            Err(_) => {
                self.set_status(|s| s.error = Some("Aktarım yarıda kaldı. Birazdan kaldığı yerden devam edecek.".into()));
                return FirstRun::Failed;
            }
        }
        let Ok(t) = api.profile_totals().await else { return FirstRun::Failed };
        {
            let mut l = self.local.lock().expect("yerel");
            l.setup_done = true;
            l.last_achievement_count = t.achievement_count;
            l.last_total_points = t.total_points;
        }
        self.save_local();
        self.set_status(|s| {
            s.importing = None;
            s.last_sync = Some(chrono::Utc::now().timestamp());
        });
        FirstRun::Done
    }

    /// `sync-games`'i kalan kalmayana kadar çağırır; aktarım sürüyorsa kalan sayıyı pencereye yansıtır.
    async fn drain(&self, api: &Arc<Api>) -> Result<(), ApiError> {
        let progress = |remaining: u32| {
            self.set_status(|s| {
                if s.importing.is_some() {
                    s.importing = Some(remaining);
                }
            })
        };
        drain_sync(api.as_ref(), progress, RATE_LIMIT_PAUSE).await
    }

    /// Tam senkron; açılıştaysa uygulama kapalıyken kazanılanlar için tek "Sen yokken" bildirimi.
    async fn full_sync(&self, api: &Arc<Api>, at_startup: bool) {
        let before = self.local.lock().expect("yerel").last_achievement_count;
        if api.sync_library().await.is_err() {
            return;
        }
        if self.drain(api).await.is_err() {
            return;
        }
        let Ok(t) = api.profile_totals().await else { return };
        if at_startup {
            if let Some(n) = offline_summary(before, t.achievement_count, self.caught_live.load(Ordering::Relaxed)) {
                let mut p = ToastPayload::summary(n);
                p.title = format!("Sen yokken {n} başarım kazandın");
                self.toasts().push(p);
            }
        }
        {
            let mut l = self.local.lock().expect("yerel");
            l.last_achievement_count = t.achievement_count;
            l.last_total_points = t.total_points;
        }
        self.save_local();
        self.set_status(|s| s.last_sync = Some(chrono::Utc::now().timestamp()));
    }

    /// Steam istatistik klasörünü izlemeye başlar (zaten başladıysa bir şey yapmaz). Ağ gerektirmez.
    fn start_watcher(self: &Arc<Self>, steam_id: u64) {
        let mut watch = self.watch.lock().expect("izleyici");
        if watch.is_some() {
            return;
        }
        let Some(dir) = self.stats_dir.lock().expect("klasör").clone() else { return };
        let baseline_path = self.data_dir.join("baseline.json");
        let detector = std::fs::read_to_string(&baseline_path)
            .ok()
            .and_then(|s| Detector::from_json(&s).ok())
            .unwrap_or_default();
        let (tx, rx) = std::sync::mpsc::channel::<Vec<Unlock>>();
        let cfg = WatchConfig { stats_dir: dir, account_id: account_id(steam_id), baseline_path, now: watcher::unix_now };
        match watcher::start(cfg, Arc::new(Mutex::new(detector)), tx) {
            Ok(h) => *watch = Some(h),
            Err(e) => {
                drop(watch);
                self.set_status(|s| s.error = Some(format!("Steam klasörü izlenemiyor: {e}")));
                return;
            }
        }
        // std kanalından gelen paketleri sırayla async işleyiciye aktar.
        let me = self.clone();
        let handle = tauri::async_runtime::handle();
        std::thread::spawn(move || {
            while let Ok(batch) = rx.recv() {
                let me = me.clone();
                handle.block_on(async move { me.on_batch(batch).await });
            }
        });
    }

    async fn game_info(&self, api: &Api, app_id: u32) -> Option<Arc<GameInfo>> {
        if let Some(g) = self.info.lock().await.get(&app_id) {
            if !g.achs.is_empty() {
                return Some(g.clone());
            }
        }
        let game_id = format!("steam:{app_id}");
        let achs: HashMap<String, AchInfo> = api.game_achievements(&game_id).await.ok()?.into_iter().map(|a| (a.api_name.clone(), a)).collect();
        let name = api.game_name(&game_id).await.unwrap_or_default();
        let g = Arc::new(GameInfo { name, achs });
        self.info.lock().await.insert(app_id, g.clone());
        Some(g)
    }

    /// Bir dosya yazımında açılan başarımlar: oyun başına tek bilgi isteği, sıralı bildirimler, tek kayıt isteği.
    async fn on_batch(self: Arc<Self>, batch: Vec<Unlock>) {
        let api = self.api().await;
        {
            let mut p = self.pending.lock().await;
            for u in &batch {
                p.add(u.app_id, &u.api_name);
            }
        }
        let mut apps: Vec<u32> = Vec::new();
        for u in &batch {
            if !apps.contains(&u.app_id) {
                apps.push(u.app_id);
            }
        }
        for &app in &apps {
            let live: Vec<&Unlock> = batch.iter().filter(|u| u.app_id == app && u.celebrate).collect();
            if live.is_empty() {
                continue;
            }
            self.caught_live.fetch_add(live.len() as u64, Ordering::Relaxed);
            let info = match &api {
                Some(a) => tokio::time::timeout(GAME_INFO_TIMEOUT, self.game_info(a, app)).await.ok().flatten(),
                None => None,
            };
            let local_names = self.stats_dir.lock().expect("klasör").clone().map(|d| watcher::schema_names(&d, app)).unwrap_or_default();
            let game_name = info.as_ref().map(|g| g.name.as_str()).unwrap_or("");
            let ctl = self.toasts();
            for u in live {
                let ach = info.as_ref().and_then(|g| g.achs.get(&u.api_name));
                let toast = unlock_toast(app, &u.api_name, local_names.get(&u.api_name).map(String::as_str), ach, game_name);
                // Tahmini seviye atlama: aynı kutucuğa "Seviye N" satırı.
                let predicted_points = ach.map(|a| points_for(a.global_percent) as u64).unwrap_or(0);
                let (old_level, new_level) = {
                    let mut l = self.local.lock().expect("yerel");
                    let old = level_for(l.last_total_points).level;
                    l.last_total_points += predicted_points;
                    (old, level_for(l.last_total_points).level)
                };
                ctl.push(toast);
                if new_level > old_level {
                    ctl.attach_level_up(new_level);
                }
            }
        }
        let Some(api) = api else { return };
        for app in apps {
            let names: Vec<String> = batch.iter().filter(|u| u.app_id == app).map(|u| u.api_name.clone()).collect();
            let celebrate = batch.iter().any(|u| u.app_id == app && u.celebrate);
            // Sunucu tek istekte en çok 200 ad kabul eder.
            for chunk in name_chunks(&names) {
                let me = self.clone();
                let api = api.clone();
                let chunk = chunk.to_vec();
                tauri::async_runtime::spawn(async move { me.record_with_retries(api, app, chunk, celebrate).await });
            }
        }
    }

    async fn record_with_retries(&self, api: Arc<Api>, app_id: u32, mut names: Vec<String>, celebrate: bool) {
        for delay in retry_delays() {
            tokio::time::sleep(Duration::from_secs(delay)).await;
            if !api.is_active() {
                return; // Oturum değişti; açılışlar bekleyende, yeni oturum gönderir.
            }
            let res = api.record_unlock(app_id, &names).await;
            if !api.is_active() {
                return; // yanıt gelene kadar oturum değişti: yeni hesabın sayaçlarına dokunma
            }
            match res {
                Ok(r) => {
                    {
                        let mut p = self.pending.lock().await;
                        for x in &r.recorded {
                            p.remove(app_id, &x.api_name);
                        }
                    }
                    names.retain(|n| !r.recorded.iter().any(|x| &x.api_name == n));
                    {
                        let mut l = self.local.lock().expect("yerel");
                        l.last_achievement_count = r.totals.achievement_count;
                        l.last_total_points = r.totals.total_points;
                    }
                    self.save_local();
                    if r.became_platinum && celebrate {
                        self.platinum_toast(&api, app_id, r.platinum_points).await;
                    }
                    if names.is_empty() {
                        return;
                    }
                    // Kalanları Steam henüz göstermiyor: bir sonraki denemede.
                }
                Err(ApiError::NotVerified) => {
                    let mut p = self.pending.lock().await;
                    for n in &names {
                        p.remove(app_id, n);
                    }
                    return;
                }
                Err(ApiError::Unauthorized) => {
                    self.session_lost_for(&api).await;
                    return;
                }
                Err(_) => {}
            }
        }
        // Kayıt edilemedi: `pending.json`'da kalır; birkaç dakikada bir yeniden gönderilir.
    }

    /// Platin bildirimi oyun başına bir kez (bellekte kilitli kontrol + diskte kalıcı liste).
    fn claim_platinum(&self, app_id: u32) -> bool {
        let path = self.data_dir.join("platinum_shown.json");
        let mut guard = self.platinum_seen.lock().expect("platin");
        let seen = guard.get_or_insert_with(|| {
            std::fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
        });
        if !seen.insert(app_id) {
            return false;
        }
        let _ = std::fs::write(&path, serde_json::to_string(seen).unwrap_or_default());
        true
    }

    async fn platinum_toast(&self, api: &Api, app_id: u32, points: Option<u32>) {
        if !self.claim_platinum(app_id) {
            return;
        }
        let info = tokio::time::timeout(GAME_INFO_TIMEOUT, self.game_info(api, app_id)).await.ok().flatten();
        let total = info.as_ref().map(|g| g.achs.len()).unwrap_or(0);
        let name = info.as_ref().map(|g| g.name.clone()).unwrap_or_default();
        let min_p = info.as_ref().and_then(|g| g.achs.values().filter_map(|a| a.global_percent).reduce(f64::min));
        self.toasts().push(ToastPayload {
            kind: ToastKind::Platinum,
            app_id,
            tier: Some(ToastTier::Platinum),
            title: if name.is_empty() { "Platin".into() } else { name.clone() },
            description: if total > 0 { format!("{total}/{total} başarımın hepsini açtın.") } else { "Tüm başarımları açtın.".into() },
            icon_url: None,
            game_name: name,
            percent: min_p,
            points,
            level_up: None,
            extra_count: None,
        });
    }

    fn spawn_presence(self: &Arc<Self>, api: Arc<Api>, generation: u64) {
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut tracker = PresenceTracker::new();
            while me.alive(generation) {
                let running = running_app_id();
                for action in tracker.on_tick(running) {
                    match action {
                        PresenceAction::CloseSession(id) => {
                            let _ = api.close_session(id).await;
                            *me.open_session.lock().expect("oturum") = None;
                        }
                        PresenceAction::OpenSession(app) => {
                            if let Ok(id) = api.open_session(&format!("steam:{app}")).await {
                                tracker.session_opened(id);
                                *me.open_session.lock().expect("oturum") = Some(id);
                            }
                        }
                        PresenceAction::SetNowPlaying(app) => {
                            let gid = app.map(|a| format!("steam:{a}"));
                            let _ = api.set_now_playing(gid.as_deref()).await;
                            me.set_status(|s| s.now_playing = app);
                        }
                        PresenceAction::Heartbeat => {
                            let _ = api.heartbeat().await;
                        }
                        PresenceAction::RegisterGame(app) => {
                            // Oyun başladı: kütüphanede yoksa (yeni alım ya da aile paylaşımı) ekle ve şemasını getir,
                            // böylece ilk başarımda nadirlik büyük olasılıkla bilinir.
                            if let Ok(r) = api.register_local_games(&[app]).await {
                                if !r.added.is_empty() {
                                    let _ = api.sync_games().await;
                                }
                            }
                            me.info.lock().await.remove(&app);
                            let _ = me.game_info(&api, app).await;
                        }
                    }
                }
                tokio::time::sleep(Duration::from_secs(POLL_SECS)).await;
            }
        });
    }

    fn spawn_periodic(self: &Arc<Self>, api: Arc<Api>, generation: u64) {
        let me = self.clone();
        let flush_api = api.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(FULL_SYNC_EVERY).await;
                if !me.alive(generation) {
                    return;
                }
                me.full_sync(&api, false).await;
            }
        });
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(PENDING_FLUSH_EVERY).await;
                if !me.alive(generation) {
                    return;
                }
                me.flush(&flush_api).await;
            }
        });
    }

    /// Uygulama kapanırken: açık oyun oturumunu kapat, "şu an oyunda" bilgisini temizle.
    pub async fn shutdown(&self) {
        let Some(api) = self.api().await else { return };
        let session = self.open_session.lock().expect("oturum").take();
        if let Some(id) = session {
            let _ = api.close_session(id).await;
        }
        if session.is_some() || self.status().now_playing.is_some() {
            let _ = api.set_now_playing(None).await;
        }
    }

    /// Ayarlardan "Çıkış yap": bekleyenleri bir kez göndermeyi dener, oyunda bilgisini temizler, oturumu ve
    /// bu hesaba ait yerel durumu siler (başka bir hesapla girişte karışmasın).
    pub async fn sign_out(&self) {
        let token = match self.api().await {
            Some(api) => {
                self.flush(&api).await;
                Some(api.access_token().await)
            }
            None => None,
        };
        self.shutdown().await;
        self.generation.fetch_add(1, Ordering::SeqCst);
        if let Some(old) = self.api.write().await.take() {
            old.retire();
        }
        // Sunucudaki oturumu da kapat: yenileme tokenı başka bir yerde kullanılamasın. Bu bitmeden yeni giriş
        // başlamasın diye `started` en sonda bırakılır.
        if let Some(t) = token {
            auth::logout(&t).await;
        }
        auth::clear();
        self.clear_account_data().await;
        *self.open_session.lock().expect("oturum") = None;
        *self.started.lock().expect("başlangıç") = false;
        self.set_status(|s| {
            let steam_found = s.steam_found;
            *s = Status { steam_found, ..Status::default() };
        });
    }

    /// Bu bilgisayardaki hesaba ait yerel durumu siler: izleyici, temel çizgi, bekleyenler, platin listesi.
    async fn clear_account_data(&self) {
        *self.watch.lock().expect("izleyici") = None;
        for f in ["state.json", "baseline.json", "pending.json", "platinum_shown.json"] {
            let _ = std::fs::remove_file(self.data_dir.join(f));
        }
        *self.local.lock().expect("yerel") = LocalState::default();
        *self.pending.lock().await = PendingStore::open(self.data_dir.join("pending.json"));
        *self.platinum_seen.lock().expect("platin") = None;
        self.info.lock().await.clear();
        self.caught_live.store(0, Ordering::Relaxed);
    }

    /// "Tekrar dene": gizlilik ayarı düzeltildikten ya da bir hatadan sonra.
    pub async fn retry_setup(self: Arc<Self>) {
        let Some(rt) = auth::load_refresh_token() else { return };
        match auth::refresh(&rt).await {
            Ok(s) => {
                let _ = auth::store_refresh_token(&s.refresh_token);
                tauri::async_runtime::spawn(async move { self.start_signed_in(s).await });
            }
            Err(auth::AuthError::Network(_)) => {
                self.set_status(|s| s.error = Some("İnternet bağlantısı yok. Bağlantı gelince yeniden dene.".into()));
            }
            Err(_) => self.session_lost().await,
        }
    }
}

#[tauri::command]
pub async fn start_login(engine: tauri::State<'_, Arc<Engine>>) -> Result<(), String> {
    engine.inner().clone().login().await
}

#[tauri::command]
pub fn get_status(engine: tauri::State<'_, Arc<Engine>>) -> Status {
    engine.status()
}

#[tauri::command]
pub async fn retry_setup(engine: tauri::State<'_, Arc<Engine>>) -> Result<(), String> {
    engine.inner().clone().retry_setup().await;
    Ok(())
}
