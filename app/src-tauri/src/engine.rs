//! Motor: açılış, ilk kurulum aktarımı, canlı yakalama → bildirim → sunucu kaydı, oyun takibi ve periyodik senkron.
//! Saf kurallar `engine_logic`, `presence`, `detect`, `toast_queue` içinde test edilir; burası onları bağlar.

use crate::api::{AchInfo, Api, ApiError};
use crate::auth;
use crate::config::SUPABASE_URL;
use crate::detect::{Detector, Unlock};
use crate::engine_logic::{flush_pending, offline_summary, unlock_toast};
use crate::pending::{retry_delays, PendingStore};
use crate::presence::{PresenceAction, PresenceTracker, POLL_SECS};
use crate::scoring::{level_for, points_for};
use crate::steam_locator::{running_app_id, stats_dir, steam_path};
use crate::toast::ToastController;
use crate::toast_queue::{ToastKind, ToastPayload, ToastTier};
use crate::util::account_id;
use crate::watcher::{self, WatchConfig, WatchHandle};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const FULL_SYNC_EVERY: Duration = Duration::from_secs(6 * 3600);
const RATE_LIMIT_PAUSE: Duration = Duration::from_secs(60);
const REGISTER_CHUNK: usize = 300;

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

/// Diskte tutulan küçük durum (`state.json`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct LocalState {
    setup_done: bool,
    last_achievement_count: u64,
    last_total_points: u64,
}

struct GameInfo {
    name: String,
    achs: HashMap<String, AchInfo>,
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

    async fn api(&self) -> Option<Arc<Api>> {
        self.api.read().await.clone()
    }

    /// Açılış: Steam'i bul, kayıtlı oturumla gir; oturum yoksa pencerede giriş beklenir.
    pub async fn boot(self: Arc<Self>) {
        let dir = steam_path().and_then(|p| stats_dir(&p).ok());
        self.set_status(|s| s.steam_found = dir.is_some());
        *self.stats_dir.lock().expect("klasör") = dir;

        let Some(rt) = auth::load_refresh_token() else { return };
        match auth::refresh(&rt).await {
            Ok(session) => {
                let _ = auth::store_refresh_token(&session.refresh_token);
                self.start_signed_in(session).await;
            }
            Err(auth::AuthError::Network(_)) => {
                self.set_status(|s| s.error = Some("İnternet bağlantısı yok. Bağlantı gelince yeniden denenecek.".into()));
                // Bağlantı gelene kadar 30 sn'de bir dene.
                let me = self.clone();
                tauri::async_runtime::spawn(async move {
                    loop {
                        tokio::time::sleep(Duration::from_secs(30)).await;
                        if let Ok(s) = auth::refresh(&rt).await {
                            let _ = auth::store_refresh_token(&s.refresh_token);
                            me.start_signed_in(s).await;
                            break;
                        }
                    }
                });
            }
            Err(_) => auth::clear(),
        }
    }

    /// Pencereden "Steam ile giriş yap".
    pub async fn login(self: Arc<Self>) -> Result<(), String> {
        let app = self.app.clone();
        let session = tauri::async_runtime::spawn_blocking(move || {
            auth::login_via_browser(|url| {
                let _ = tauri_plugin_opener::open_url(url, None::<&str>);
                let _ = &app;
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
        self.start_signed_in(session).await;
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
        let api = Arc::new(Api::new(SUPABASE_URL, session));
        *self.api.write().await = Some(api.clone());
        self.set_status(|s| {
            s.signed_in = true;
            s.error = None;
        });

        let setup_done = self.local.lock().expect("yerel").setup_done;
        if !setup_done {
            if !self.first_run(&api).await {
                // Gizlilik ayarı kapalı: kullanıcı düzeltince "Tekrar dene" ile `retry_setup` çağrılır.
                *self.started.lock().expect("başlangıç") = false;
                return;
            }
        } else {
            self.full_sync(&api, true).await;
        }

        self.start_watcher(&api).await;
        self.spawn_presence(api.clone());
        self.spawn_periodic(api.clone());
        let mut store = self.pending.lock().await;
        flush_pending(api.as_ref(), &mut store).await;
    }

    /// İlk kurulum: kütüphane + yerel (aile paylaşımı) oyunlar + tüm başarımlar. Gizlilik kapalıysa false.
    async fn first_run(&self, api: &Arc<Api>) -> bool {
        match api.sync_library().await {
            Err(ApiError::GameDetailsPrivate) => {
                self.set_status(|s| s.privacy_ok = Some(false));
                return false;
            }
            Err(_) => {
                self.set_status(|s| s.error = Some("Steam kütüphanen okunamadı. Biraz sonra yeniden dene.".into()));
                return false;
            }
            Ok(pending) => self.set_status(|s| {
                s.privacy_ok = Some(true);
                s.importing = Some(pending);
            }),
        }
        let dir = self.stats_dir.lock().expect("klasör").clone();
        if let (Some(dir), Ok(steam_id)) = (dir, api.own_steam_id().await) {
            let ids = watcher::local_app_ids(&dir, account_id(steam_id));
            for chunk in ids.chunks(REGISTER_CHUNK) {
                let _ = api.register_local_games(chunk).await;
            }
        }
        self.drain_sync(api).await;
        if let Ok(t) = api.profile_totals().await {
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
        true
    }

    /// `sync-games`'i kalan kalmayana kadar çağırır; Steam yavaşla derse 60 sn bekler.
    async fn drain_sync(&self, api: &Arc<Api>) {
        loop {
            match api.sync_games().await {
                Ok(b) => {
                    self.set_status(|s| {
                        if s.importing.is_some() {
                            s.importing = Some(b.remaining);
                        }
                    });
                    if b.rate_limited {
                        tokio::time::sleep(RATE_LIMIT_PAUSE).await;
                    } else if b.remaining == 0 {
                        return;
                    }
                }
                Err(ApiError::RateLimited) => tokio::time::sleep(RATE_LIMIT_PAUSE).await,
                Err(_) => return,
            }
        }
    }

    /// Tam senkron; açılıştaysa uygulama kapalıyken kazanılanlar için tek "Sen yokken" bildirimi.
    async fn full_sync(&self, api: &Arc<Api>, at_startup: bool) {
        let before = self.local.lock().expect("yerel").last_achievement_count;
        if api.sync_library().await.is_err() {
            return;
        }
        self.drain_sync(api).await;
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

    async fn start_watcher(self: &Arc<Self>, api: &Arc<Api>) {
        let Some(dir) = self.stats_dir.lock().expect("klasör").clone() else { return };
        let Ok(steam_id) = api.own_steam_id().await else { return };
        let baseline_path = self.data_dir.join("baseline.json");
        let detector = std::fs::read_to_string(&baseline_path)
            .ok()
            .and_then(|s| Detector::from_json(&s).ok())
            .unwrap_or_default();
        let (tx, rx) = std::sync::mpsc::channel::<Unlock>();
        let cfg = WatchConfig { stats_dir: dir, account_id: account_id(steam_id), baseline_path, now: watcher::unix_now };
        match watcher::start(cfg, Arc::new(Mutex::new(detector)), tx) {
            Ok(h) => *self.watch.lock().expect("izleyici") = Some(h),
            Err(e) => {
                self.set_status(|s| s.error = Some(format!("Steam klasörü izlenemiyor: {e}")));
                return;
            }
        }
        // std kanalından gelen açılışları async işleyiciye aktar.
        let me = self.clone();
        let handle = tauri::async_runtime::handle();
        std::thread::spawn(move || {
            while let Ok(u) = rx.recv() {
                let me = me.clone();
                handle.spawn(async move { me.on_unlock(u).await });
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

    async fn on_unlock(self: Arc<Self>, u: Unlock) {
        let api = self.api().await;
        if u.celebrate {
            self.caught_live.fetch_add(1, Ordering::Relaxed);
            let info = match &api {
                Some(a) => self.game_info(a, u.app_id).await,
                None => None,
            };
            let local_names = self.stats_dir.lock().expect("klasör").clone().map(|d| watcher::schema_names(&d, u.app_id)).unwrap_or_default();
            let ach = info.as_ref().and_then(|g| g.achs.get(&u.api_name));
            let game_name = info.as_ref().map(|g| g.name.as_str()).unwrap_or("");
            let toast = unlock_toast(u.app_id, &u.api_name, local_names.get(&u.api_name).map(String::as_str), ach, game_name);
            // Tahmini seviye atlama: aynı kutucuğa "Seviye N" satırı.
            let predicted_points = ach.map(|a| points_for(a.global_percent) as u64).unwrap_or(0);
            let (old_level, new_level) = {
                let mut l = self.local.lock().expect("yerel");
                let old = level_for(l.last_total_points).level;
                l.last_total_points += predicted_points;
                (old, level_for(l.last_total_points).level)
            };
            let ctl = self.toasts();
            ctl.push(toast);
            if new_level > old_level {
                ctl.attach_level_up(new_level);
            }
        }
        self.pending.lock().await.add(u.app_id, &u.api_name);
        if let Some(api) = api {
            self.record_with_retries(api, u).await;
        }
    }

    async fn record_with_retries(&self, api: Arc<Api>, u: Unlock) {
        for delay in retry_delays() {
            tokio::time::sleep(Duration::from_secs(delay)).await;
            match api.record_unlock(u.app_id, std::slice::from_ref(&u.api_name)).await {
                Ok(r) if r.recorded.iter().any(|x| x.api_name == u.api_name) => {
                    self.pending.lock().await.remove(u.app_id, &u.api_name);
                    {
                        let mut l = self.local.lock().expect("yerel");
                        l.last_achievement_count = r.totals.achievement_count;
                        l.last_total_points = r.totals.total_points;
                    }
                    self.save_local();
                    if r.is_platinum && u.celebrate {
                        self.platinum_toast(&api, u.app_id, r.platinum_points).await;
                    }
                    return;
                }
                Ok(_) => {} // Steam henüz göstermiyor: bir sonraki denemede.
                Err(ApiError::NotVerified) => {
                    self.pending.lock().await.remove(u.app_id, &u.api_name);
                    return;
                }
                Err(_) => {}
            }
        }
        // Kayıt edilemedi: `pending.json`'da kalır, bir sonraki tam senkron/açılışta gönderilir.
    }

    async fn platinum_toast(&self, api: &Api, app_id: u32, points: Option<u32>) {
        let shown = self.data_dir.join("platinum_shown.json");
        let mut seen: Vec<u32> = std::fs::read_to_string(&shown).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        if seen.contains(&app_id) {
            return;
        }
        seen.push(app_id);
        let _ = std::fs::write(&shown, serde_json::to_string(&seen).unwrap_or_default());
        let info = self.game_info(api, app_id).await;
        let total = info.as_ref().map(|g| g.achs.len()).unwrap_or(0);
        let name = info.as_ref().map(|g| g.name.clone()).unwrap_or_default();
        let min_p = info.as_ref().and_then(|g| g.achs.values().filter_map(|a| a.global_percent).reduce(f64::min));
        self.toasts().push(ToastPayload {
            kind: ToastKind::Platinum,
            app_id,
            tier: Some(ToastTier::Platinum),
            title: if name.is_empty() { "Platin".into() } else { name.clone() },
            description: format!("{total}/{total} başarımın hepsini açtın."),
            icon_url: None,
            game_name: name,
            percent: min_p,
            points,
            level_up: None,
            extra_count: None,
        });
    }

    fn spawn_presence(self: &Arc<Self>, api: Arc<Api>) {
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut tracker = PresenceTracker::new();
            loop {
                let running = running_app_id();
                for action in tracker.on_tick(running) {
                    match action {
                        PresenceAction::CloseSession(id) => {
                            let _ = api.close_session(id).await;
                        }
                        PresenceAction::OpenSession(app) => {
                            if let Ok(id) = api.open_session(&format!("steam:{app}")).await {
                                tracker.session_opened(id);
                            }
                        }
                        PresenceAction::SetNowPlaying(app) => {
                            let gid = app.map(|a| format!("steam:{a}"));
                            let _ = api.set_now_playing(gid.as_deref()).await;
                            me.set_status(|s| s.now_playing = app);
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

    fn spawn_periodic(self: &Arc<Self>, api: Arc<Api>) {
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(FULL_SYNC_EVERY).await;
                me.full_sync(&api, false).await;
                let mut store = me.pending.lock().await;
                flush_pending(api.as_ref(), &mut store).await;
            }
        });
    }

    /// Gizlilik ayarı düzeltildikten sonra "Tekrar dene".
    pub async fn retry_setup(self: Arc<Self>) {
        if let Some(rt) = auth::load_refresh_token() {
            if let Ok(s) = auth::refresh(&rt).await {
                let _ = auth::store_refresh_token(&s.refresh_token);
                self.start_signed_in(s).await;
            }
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
