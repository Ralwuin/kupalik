//! Motor: açılış, ilk kurulum aktarımı, canlı yakalama → bildirim → sunucu kaydı, oyun takibi ve periyodik senkron.
//! Saf kurallar `engine_logic`, `presence`, `detect`, `toast_queue` içinde test edilir; burası onları bağlar.

use crate::api::{AchInfo, Api, ApiError, Totals};
use crate::auth;
use crate::config::SUPABASE_URL;
use crate::detect::{Detector, Unlock};
use crate::engine_logic::{account_switched, drain_sync, flush_pending, name_chunks, offline_summary, retry_backoff, steam_id_required, unlock_toast, LocalState};
use crate::pending::{retry_delays, PendingStore, PendingUnlock};
use crate::presence::{Played, PlayClock, PresenceAction, PresenceTracker, POLL_SECS};
use crate::scoring::points_for;
use crate::stats::Progress;
use crate::steam_locator::{active_user, running_app_id, running_for, stats_dir, steam_path};
use crate::toast::ToastController;
use crate::toast_queue::{ToastKind, ToastPayload, ToastTier};
use crate::util::{account_id, write_atomic};
use crate::views::app_id_of;
use crate::watcher::{self, WatchConfig, WatchHandle};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const FULL_SYNC_EVERY: Duration = Duration::from_secs(6 * 3600);
/// Bekleyen (kaydedilemeyen) açılışlar varken bu aralıkla yeniden gönderilir.
const PENDING_FLUSH_EVERY: Duration = Duration::from_secs(180);
/// Oyun kapandıktan sonra özet için beklenen süre.
const SESSION_DELAY: Duration = Duration::from_secs(6);
/// Başarım açılmadan bundan kısa süren oturumun özeti çıkmaz.
const SESSION_MIN_MINUTES: u32 = 5;
/// Bildirim için başarım bilgisi en fazla bu kadar beklenir; gelmezse nötr bildirim gösterilir.
const GAME_INFO_TIMEOUT: Duration = Duration::from_millis(1500);
const RATE_LIMIT_PAUSE: Duration = Duration::from_secs(60);
const REGISTER_CHUNK: usize = 300;
/// Açılıştaki senkron geçici bir hatayla yarıda kalırsa en fazla bu kadar denenir (sonrası 6 saatlik senkronda).
const STARTUP_SYNC_TRIES: u32 = 5;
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
    /// Oturum düştü ya da değişti: bu aktarım bırakıldı.
    Stopped,
}

pub struct Engine {
    app: AppHandle,
    data_dir: PathBuf,
    status: Mutex<Status>,
    /// Pencerenin ve izleyicinin kullandığı oturum (hesap değiştiyse eski veriler temizlendikten sonra konur).
    api: tokio::sync::RwLock<Option<Arc<Api>>>,
    /// Geçerli oturum: yenisi benimsenince eskisi emekliye ayrılır, yani etkin olan tek `Api` budur.
    session: Mutex<Option<Arc<Api>>>,
    /// Oturum geçişleri (giriş, düşme, çıkış) sırayla yapılır. İçerideyken ağ isteği beklenmez.
    gate: tokio::sync::Mutex<()>,
    pending: tokio::sync::Mutex<PendingStore>,
    info: tokio::sync::Mutex<HashMap<u32, Arc<GameInfo>>>,
    local: Mutex<LocalState>,
    caught_live: AtomicU64,
    /// Her gizleme/gösterme isteğinin başında ve sonunda artar: o sırada istenmiş eski toplamlar kaydedilmez.
    hides: AtomicU64,
    stats_dir: Mutex<Option<PathBuf>>,
    watch: Mutex<Option<WatchHandle>>,
    started: Mutex<bool>,
    /// Oturum her yeniden başladığında artar; eski arka plan döngüleri bunu görünce durur.
    generation: AtomicU64,
    /// Açık oyun oturumu (kapanışta kapatılır).
    open_session: Mutex<Option<i64>>,
    platinum_seen: Mutex<Option<HashSet<u32>>>,
    /// Hesap verisi her silindiğinde artar: eski izleyicinin kuyruktaki paketleri yeni hesaba karışmaz.
    watch_epoch: AtomicU64,
    /// Önceki çalışmadan kalan bekleyenlerin sayısı: o zaman kutlandılar, "Sen yokken" sayısına girmezler.
    carried: AtomicU64,
    /// Bu çalışmada canlı kutlanan oyunlar: platini hangi istek tamamlarsa tamamlasın bildirimi gösterilir.
    live_apps: Mutex<HashSet<u32>>,
    /// Tamamlanan tarayıcı girişleri ve çıkışlar: beklerken biri olduysa geç gelen giriş sayılmaz.
    logins: AtomicU64,
    /// "Sen yokken" özeti uygulama açılışı başına bir kez.
    summary_done: AtomicBool,
}

/// Sunucudan okunan sayılar ve okunmaya başlandığı andaki gizleme sayacı.
struct OwnNumbers {
    hides: u64,
    totals: Totals,
    count: u64,
    hidden: Vec<u32>,
}

/// Oturumun nereden geldiği; içindeki sayı beklemeye başlarkenki durumdur.
enum Start {
    /// Kayıtlı oturumla devam: o arada giriş ya da çıkış yapıldıysa geçersiz.
    Resume(u64),
    /// Kullanıcının tarayıcı girişi: o arada başka bir giriş tamamlandıysa geçersiz.
    Login(u64),
}

impl Engine {
    pub fn new(app: AppHandle) -> Arc<Self> {
        let data_dir = app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("kupalik"));
        let _ = std::fs::create_dir_all(&data_dir);
        let local = std::fs::read_to_string(data_dir.join("state.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let pending = PendingStore::open(data_dir.join("pending.json"));
        Arc::new(Self {
            carried: AtomicU64::new(pending.all().len() as u64),
            live_apps: Mutex::new(HashSet::new()),
            logins: AtomicU64::new(0),
            pending: tokio::sync::Mutex::new(pending),
            app,
            data_dir,
            status: Mutex::new(Status::default()),
            api: tokio::sync::RwLock::new(None),
            session: Mutex::new(None),
            gate: tokio::sync::Mutex::new(()),
            info: tokio::sync::Mutex::new(HashMap::new()),
            local: Mutex::new(local),
            caught_live: AtomicU64::new(0),
            hides: AtomicU64::new(0),
            stats_dir: Mutex::new(None),
            watch: Mutex::new(None),
            started: Mutex::new(false),
            generation: AtomicU64::new(0),
            open_session: Mutex::new(None),
            platinum_seen: Mutex::new(None),
            watch_epoch: AtomicU64::new(0),
            summary_done: AtomicBool::new(false),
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
        let _ = write_atomic(&self.data_dir.join("state.json"), &serde_json::to_string(&s).unwrap_or_default());
    }

    /// Yerel sayaçları değiştirip saklar; yanıt gelene kadar oturum değiştiyse yeni hesabınkilere dokunmaz.
    fn update_local(&self, api: &Api, f: impl FnOnce(&mut LocalState)) {
        {
            let mut l = self.local.lock().expect("yerel");
            if !api.is_active() {
                return;
            }
            f(&mut l);
        }
        self.save_local();
    }

    /// Kullanıcının sayıları sunucudan: profil toplamları, gizliler dahil başarım sayısı ve gizli oyunlar.
    async fn own_numbers(&self, api: &Api) -> Result<OwnNumbers, ApiError> {
        let hides = self.hides.load(Ordering::SeqCst);
        Ok(OwnNumbers { hides, totals: api.profile_totals().await?, count: api.unlock_count().await?, hidden: api.hidden_apps().await? })
    }

    fn save_own(&self, api: &Api, own: OwnNumbers) {
        let current = self.hides.load(Ordering::SeqCst) == own.hides;
        self.update_local(api, |l| {
            l.last_achievement_count = own.count;
            if current {
                l.last_total_points = own.totals.total_points;
                l.hidden_apps = own.hidden;
            }
        });
    }

    /// Yeni kaydedilen başarımlardan sonra. `hides`: kayıt isteğinden önceki gizleme sayacı.
    async fn save_recorded(&self, api: &Api, t: &Totals, recorded: usize, hides: u64) {
        let count = api.unlock_count().await.ok();
        let current = self.hides.load(Ordering::SeqCst) == hides;
        self.update_local(api, |l| {
            l.last_achievement_count = count.unwrap_or(l.last_achievement_count + recorded as u64).max(l.last_achievement_count);
            if current {
                l.last_total_points = t.total_points;
            }
        });
    }

    /// Oyunu profilden gizler ya da gösterir; açık pencere yeni sayıları ister.
    pub async fn set_game_hidden(&self, api: &Api, game_id: &str, hidden: bool) -> Result<(), ApiError> {
        self.hides.fetch_add(1, Ordering::SeqCst);
        let res = api.set_game_hidden(game_id, hidden).await;
        self.hides.fetch_add(1, Ordering::SeqCst);
        let t = res?;
        let app = app_id_of(game_id);
        self.update_local(api, |l| {
            l.last_total_points = t.total_points;
            l.hidden_apps.retain(|a| *a != app);
            if hidden {
                l.hidden_apps.push(app);
            }
        });
        // Gizlenirken "şu an oynuyor" bilgisini sunucu siler; oynanan oyun geri gösterilince yeniden yazılır.
        if !hidden && self.status().now_playing == Some(app) {
            self.send_now_playing(api, Some(app)).await;
        }
        self.data_changed();
        Ok(())
    }

    /// Oyunun sayılı başarımlarında gelinen yer, bu bilgisayardaki Steam dosyalarından.
    pub fn progress(&self, game_id: &str) -> Option<HashMap<String, Progress>> {
        let dir = self.stats_dir.lock().expect("klasör").clone()?;
        let account = self.local.lock().expect("yerel").steam_id.map(account_id)?;
        watcher::read_progress(&dir, account, app_id_of(game_id))
    }

    /// Dil değişti: başarım adları yeni dilde yeniden istenir, açık pencere de yenilenir.
    pub async fn language_changed(&self) {
        self.info.lock().await.clear();
        self.data_changed();
    }

    /// Pencere açıksa gösterdiği verileri yenilesin.
    fn data_changed(&self) {
        let _ = self.app.emit("data:changed", ());
    }

    fn toasts(&self) -> Arc<ToastController> {
        self.app.state::<Arc<ToastController>>().inner().clone()
    }

    pub async fn api(&self) -> Option<Arc<Api>> {
        self.api.read().await.clone()
    }

    fn is_started(&self) -> bool {
        *self.started.lock().expect("başlangıç")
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
            if !self.alive(gen0) || self.is_started() {
                return;
            }
            match result {
                Ok(session) => {
                    if let Ok(Some((api, generation))) = self.adopt(session, Start::Resume(gen0)).await {
                        self.run_session(api, generation).await;
                    }
                    return;
                }
                Err(auth::AuthError::Network(_)) => {
                    self.set_status(|s| s.error = Some("İnternet bağlantısı yok. Bağlantı gelince yeniden denenecek.".into()));
                    tokio::time::sleep(retry_backoff(attempt)).await;
                    attempt += 1;
                }
                Err(_) => return self.refresh_rejected(gen0).await,
            }
        }
    }

    /// Pencereden "Steam ile giriş yap". Giriş bitince döner; aktarım arka planda sürer.
    pub async fn login(self: Arc<Self>) -> Result<(), String> {
        let logins = self.logins.load(Ordering::SeqCst);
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
        if let Some((api, generation)) = self.adopt(session, Start::Login(logins)).await? {
            tauri::async_runtime::spawn(async move { self.run_session(api, generation).await });
        }
        Ok(())
    }

    /// Yeni oturumu geçerli kılar ve eskisini kapatır. Beklerken durum değiştiyse vazgeçilir (`None`).
    async fn adopt(&self, session: auth::Session, start: Start) -> Result<Option<(Arc<Api>, u64)>, String> {
        let _gate = self.gate.lock().await;
        let stale = match start {
            Start::Resume(generation) => !self.alive(generation) || self.is_started(),
            Start::Login(logins) => self.logins.load(Ordering::SeqCst) != logins,
        };
        if stale {
            return Ok(None);
        }
        let token = session.refresh_token.clone();
        let api = Arc::new(Api::new(SUPABASE_URL, session));
        // Önce eski oturum emekli olur: süren bir yenilemesi yeni tokenın üzerine yazamaz.
        if let Some(old) = self.session.lock().expect("geçerli oturum").replace(api.clone()) {
            old.retire();
        }
        let generation = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        if auth::store_refresh_token(&token).is_err() && matches!(start, Start::Login(_)) {
            self.drop_session().await;
            return Err("Oturum kaydedilemedi.".into());
        }
        if matches!(start, Start::Login(_)) {
            self.logins.fetch_add(1, Ordering::SeqCst);
        }
        *self.started.lock().expect("başlangıç") = true;
        Ok(Some((api, generation)))
    }

    async fn run_session(self: &Arc<Self>, api: Arc<Api>, generation: u64) {
        let user_id = api.user_id().await;
        // SteamID bilinmeden izleyici başlayamaz; ilk aktarımda geçici bir hata yüzünden onsuz devam edilmez.
        let mut attempt = 0;
        let server_steam_id = loop {
            match api.own_steam_id().await {
                Ok(id) => break Some(id),
                Err(ApiError::Unauthorized) => return self.session_lost_for(&api).await,
                Err(_) => {}
            }
            if !self.alive(generation) {
                return;
            }
            if !steam_id_required(&self.local.lock().expect("yerel"), &user_id) {
                break None;
            }
            self.set_status(|s| {
                s.signed_in = true;
                s.importing = Some(0);
                s.error = Some("Sunucuya ulaşılamadı. Birazdan kendiliğinden yeniden denenecek.".into());
            });
            tokio::time::sleep(retry_backoff(attempt)).await;
            attempt += 1;
        };

        let (setup_done, steam_id, before) = {
            let _gate = self.gate.lock().await;
            if !self.alive(generation) {
                return; // bu arada çıkış yapıldı ya da yeniden girildi
            }
            // Yerel durum başka bir hesaba aitse (oturum düştükten sonra farklı hesapla giriş) sıfırla:
            // eski hesabın izleyicisi, bekleyenleri ve "kurulum bitti" bilgisi yeni hesaba karışmasın.
            // Yeni oturum ancak temizlikten sonra devreye girer (eski izleyicinin paketi yeni hesaba gitmesin).
            let switched = account_switched(&self.local.lock().expect("yerel"), &user_id, server_steam_id);
            if switched {
                *self.api.write().await = None;
                self.clear_account_data().await;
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
            let l = self.local.lock().expect("yerel").clone();
            *self.api.write().await = Some(api.clone());
            self.set_status(|s| {
                s.signed_in = true;
                s.error = None;
                // İlk aktarım henüz başlamadıysa pencere boş profil yerine aktarım ekranını göstersin.
                s.importing = (!l.setup_done).then_some(0);
            });
            // Hesabın SteamID'si saklanır: sonraki açılışlarda izleyici internetsiz başlar.
            if let Some(id) = l.steam_id {
                self.start_watcher(id);
            }
            (l.setup_done, l.steam_id, l.last_achievement_count)
        };

        if setup_done {
            self.spawn_play_clock(api.clone(), generation);
            self.spawn_presence(api.clone(), generation);
            self.spawn_periodic(api.clone(), generation);
            self.startup_sync(&api, generation, before).await;
            return;
        }
        let mut attempt = 0;
        loop {
            match self.first_run(&api, generation, steam_id).await {
                FirstRun::Done => break,
                FirstRun::Stopped => return,
                FirstRun::Private => {
                    let _gate = self.gate.lock().await;
                    if self.alive(generation) {
                        self.set_status(|s| s.importing = None);
                        *self.started.lock().expect("başlangıç") = false;
                    }
                    return;
                }
                FirstRun::Failed => {
                    tokio::time::sleep(retry_backoff(attempt)).await;
                    attempt += 1;
                }
            }
        }
        self.spawn_play_clock(api.clone(), generation);
        self.spawn_presence(api.clone(), generation);
        self.spawn_periodic(api.clone(), generation);
        self.flush(&api).await;
    }

    /// Geçerli oturumu yerelde kapatır ve yeniden giriş ister; açılışlar bekleyende kalır. Çağıran `gate`'i tutar.
    async fn drop_session(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
        if let Some(old) = self.session.lock().expect("geçerli oturum").take() {
            old.retire();
        }
        *self.api.write().await = None;
        *self.started.lock().expect("başlangıç") = false;
        auth::clear();
        self.set_status(|s| {
            s.signed_in = false;
            s.importing = None;
            s.now_playing = None;
            s.error = Some(SESSION_LOST.into());
        });
    }

    /// Kayıtlı oturum yenilenemedi (token iptal/süresi dolmuş). O arada yeni giriş yapıldıysa dokunulmaz.
    async fn refresh_rejected(&self, gen0: u64) {
        let _gate = self.gate.lock().await;
        if self.alive(gen0) && !self.is_started() {
            self.drop_session().await;
        }
    }

    /// Bu isteğin oturumu düştü. Emekli bir oturumun 401'i yeni girişi bozmaz.
    pub(crate) async fn session_lost_for(&self, api: &Api) {
        let _gate = self.gate.lock().await;
        if api.is_active() {
            self.drop_session().await;
        }
    }

    /// Bekleyenleri gönderir. Ağ beklenirken liste kilitli değildir: yeni açılışlar hemen eklenebilir.
    async fn flush(&self, api: &Api) {
        let items = self.pending.lock().await.all();
        if items.is_empty() {
            return;
        }
        let hides = self.hides.load(Ordering::SeqCst);
        let out = flush_pending(api, &items).await;
        {
            let mut p = self.pending.lock().await;
            if api.is_active() {
                p.remove_all(&out.done);
                p.missed(&out.missing);
            }
        }
        if let Some(t) = &out.totals {
            self.save_recorded(api, t, out.done.len(), hides).await;
            self.data_changed();
        }
        for (app_id, points) in out.platinums {
            // Uygulama kapalıyken tamamlanan platin sessizce kaydedilir; canlı kutlananınki burada da gösterilir.
            if self.live_apps.lock().expect("canlı").contains(&app_id) {
                self.platinum_toast(api, app_id, points).await;
            }
        }
        if out.unauthorized {
            self.session_lost_for(api).await;
        }
    }

    /// Bilgisayarda dosyası olan oyunları (aile paylaşımı dahil) kütüphaneye kaydettirir; bilinenler atlanır.
    async fn register_local(&self, api: &Api, steam_id: Option<u64>) {
        let dir = self.stats_dir.lock().expect("klasör").clone();
        if let (Some(dir), Some(steam_id)) = (dir, steam_id) {
            let ids = watcher::local_app_ids(&dir, account_id(steam_id));
            for chunk in ids.chunks(REGISTER_CHUNK) {
                let _ = api.register_local_games(chunk).await;
            }
        }
    }

    /// İlk kurulum: kütüphane + yerel (aile paylaşımı) oyunlar + tüm başarımlar.
    async fn first_run(&self, api: &Arc<Api>, generation: u64, steam_id: Option<u64>) -> FirstRun {
        let failed = |text: &str| {
            if !self.alive(generation) {
                return FirstRun::Stopped;
            }
            self.set_status(|s| s.error = Some(text.into()));
            FirstRun::Failed
        };
        const INTERRUPTED: &str = "Aktarım yarıda kaldı. Birazdan kaldığı yerden devam edecek.";
        let library = api.sync_library().await;
        if !self.alive(generation) {
            return FirstRun::Stopped;
        }
        match library {
            Err(ApiError::Unauthorized) => return self.stopped(api).await,
            Err(ApiError::GameDetailsPrivate) => {
                self.set_status(|s| s.privacy_ok = Some(false));
                return FirstRun::Private;
            }
            Err(_) => return failed("Steam kütüphanen okunamadı. Birazdan kendiliğinden yeniden denenecek."),
            Ok(pending) => self.set_status(|s| {
                s.privacy_ok = Some(true);
                s.importing = Some(pending);
                s.error = None;
            }),
        }
        self.register_local(api, steam_id).await;
        match self.drain(api).await {
            Ok(()) => {}
            Err(ApiError::Unauthorized) => return self.stopped(api).await,
            Err(_) => return failed(INTERRUPTED),
        }
        let own = match self.own_numbers(api).await {
            Ok(own) => own,
            Err(ApiError::Unauthorized) => return self.stopped(api).await,
            Err(_) => return failed(INTERRUPTED),
        };
        {
            let mut l = self.local.lock().expect("yerel");
            if !self.alive(generation) {
                return FirstRun::Stopped;
            }
            l.setup_done = true;
        }
        self.save_own(api, own);
        self.set_status(|s| {
            s.importing = None;
            s.last_sync = Some(chrono::Utc::now().timestamp());
        });
        FirstRun::Done
    }

    async fn stopped(&self, api: &Api) -> FirstRun {
        self.session_lost_for(api).await;
        FirstRun::Stopped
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

    /// Açılış senkronu; geçici hatada birkaç kez yeniden denenir.
    async fn startup_sync(&self, api: &Arc<Api>, generation: u64, before: u64) {
        for attempt in 0..STARTUP_SYNC_TRIES {
            if !self.alive(generation) || self.full_sync(api, Some(before)).await {
                return;
            }
            tokio::time::sleep(retry_backoff(attempt)).await;
        }
    }

    /// Tam senkron. `before`: açılışta, uygulama kapalıyken kazanılanlar için tek "Sen yokken" bildirimi.
    /// Döner: tamamlandı mı?
    async fn full_sync(&self, api: &Arc<Api>, before: Option<u64>) -> bool {
        match self.try_full_sync(api).await {
            Ok(own) => {
                if let Some(before) = before.filter(|_| api.is_active() && !self.summary_done.swap(true, Ordering::SeqCst)) {
                    let celebrated = self.caught_live.load(Ordering::Relaxed) + self.carried.load(Ordering::Relaxed);
                    if let Some(n) = offline_summary(before, own.count, celebrated) {
                        self.toasts().push(ToastPayload::away(n));
                    }
                }
                self.save_own(api, own);
                if api.is_active() {
                    self.set_status(|s| s.last_sync = Some(chrono::Utc::now().timestamp()));
                }
                true
            }
            Err(ApiError::Unauthorized) => {
                self.session_lost_for(api).await;
                false
            }
            Err(_) => false,
        }
    }

    async fn try_full_sync(&self, api: &Arc<Api>) -> Result<OwnNumbers, ApiError> {
        api.sync_library().await?;
        let steam_id = self.local.lock().expect("yerel").steam_id;
        self.register_local(api, steam_id).await;
        self.flush(api).await;
        self.drain(api).await?;
        self.own_numbers(api).await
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
        let cfg = WatchConfig { stats_dir: dir, account_id: account_id(steam_id), baseline_path, now: watcher::unix_now, retry_delays: &watcher::RETRY_DELAYS };
        // Açılışlar diskteki bekleyenlere, taban dosyasından önce yazılır (izleyicinin kendi iş parçacığında).
        let me = Arc::downgrade(self);
        let persist: watcher::Persist = Box::new(move |unlocks| {
            me.upgrade().is_some_and(|me| {
                // Gönderime açılmadan önce: kaydı hangi istek yaparsa yapsın platini kutlanabilsin.
                me.live_apps.lock().expect("canlı").extend(unlocks.iter().filter(|u| u.celebrate).map(|u| u.app_id));
                me.pending.blocking_lock().add_all(unlocks.iter().map(|u| PendingUnlock { app_id: u.app_id, api_name: u.api_name.clone() }))
            })
        });
        match watcher::start(cfg, Arc::new(Mutex::new(detector)), persist, tx) {
            Ok(h) => *watch = Some(h),
            Err(e) => {
                drop(watch);
                eprintln!("Steam klasörü izlenemiyor: {e}");
                self.set_status(|s| s.error = Some("Steam klasörü izlenemiyor.".into()));
                return;
            }
        }
        // std kanalından gelen paketleri sırayla async işleyiciye aktar.
        let me = self.clone();
        let epoch = self.watch_epoch.load(Ordering::SeqCst);
        let handle = tauri::async_runtime::handle();
        std::thread::spawn(move || {
            while let Ok(batch) = rx.recv() {
                let me = me.clone();
                handle.block_on(async move { me.on_batch(epoch, batch).await });
            }
        });
    }

    async fn game_info(&self, api: &Api, app_id: u32) -> Option<Arc<GameInfo>> {
        if let Some(g) = self.info.lock().await.get(&app_id) {
            if !g.achs.is_empty() {
                return Some(g.clone());
            }
        }
        let lang = crate::i18n::lang();
        let game_id = format!("steam:{app_id}");
        let achs: HashMap<String, AchInfo> = api.game_achievements(&game_id).await.ok()?.into_iter().map(|a| (a.api_name.clone(), a)).collect();
        let name = api.game_name(&game_id).await.unwrap_or_default();
        let g = Arc::new(GameInfo { name, achs });
        let mut info = self.info.lock().await;
        // İstek sürerken dil değiştiyse eski dildeki adlar saklanmaz.
        if lang == crate::i18n::lang() {
            info.insert(app_id, g.clone());
        }
        Some(g)
    }

    /// Bir dosya yazımında açılan başarımlar: oyun başına tek bilgi isteği, sıralı bildirimler, tek kayıt isteği.
    /// (Açılışlar bekleyenlere izleyici tarafından zaten yazıldı.)
    async fn on_batch(self: Arc<Self>, epoch: u64, batch: Vec<Unlock>) {
        let api = self.api().await;
        if self.watch_epoch.load(Ordering::SeqCst) != epoch {
            return; // hesap değişti: bu paket eski hesabın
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
            let info = match &api {
                Some(a) => tokio::time::timeout(GAME_INFO_TIMEOUT, self.game_info(a, app)).await.ok().flatten(),
                None => None,
            };
            if self.watch_epoch.load(Ordering::SeqCst) != epoch {
                return; // bilgi beklenirken hesap değişti
            }
            self.caught_live.fetch_add(live.len() as u64, Ordering::Relaxed);
            let local_names = self.stats_dir.lock().expect("klasör").clone().map(|d| watcher::schema_names(&d, app)).unwrap_or_default();
            let game_name = info.as_ref().map(|g| g.name.as_str()).unwrap_or("");
            let ctl = self.toasts();
            for u in live {
                let ach = info.as_ref().and_then(|g| g.achs.get(&u.api_name));
                let mut toast = unlock_toast(app, &u.api_name, local_names.get(&u.api_name).map(String::as_str), ach, game_name);
                // Tahmini seviye atlama: aynı kutucuğa "Seviye N" satırı.
                let predicted_points = ach.map(|a| points_for(a.global_percent) as u64).unwrap_or(0);
                // Kuyruğa girmeden yazılır: giren kutucuk hemen gösterilebilir.
                toast.level_up = self.local.lock().expect("yerel").predict_level_up(app, predicted_points);
                ctl.push(toast);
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
            let hides = self.hides.load(Ordering::SeqCst);
            let res = api.record_unlock(app_id, &names).await;
            if !api.is_active() {
                return; // yanıt gelene kadar oturum değişti: yeni hesabın sayaçlarına dokunma
            }
            match res {
                Ok(r) => {
                    let done: Vec<PendingUnlock> = r.recorded.iter().map(|x| PendingUnlock { app_id, api_name: x.api_name.clone() }).collect();
                    {
                        let mut p = self.pending.lock().await;
                        if !api.is_active() {
                            return;
                        }
                        p.remove_all(&done);
                    }
                    names.retain(|n| !r.recorded.iter().any(|x| &x.api_name == n));
                    self.save_recorded(&api, &r.totals, done.len(), hides).await;
                    self.data_changed();
                    if r.became_platinum && celebrate {
                        self.platinum_toast(&api, app_id, r.platinum_points).await;
                    }
                    if names.is_empty() {
                        return;
                    }
                    // Kalanları Steam henüz göstermiyor: bir sonraki denemede.
                }
                Err(ApiError::NotVerified) => {
                    let done: Vec<PendingUnlock> = names.iter().map(|n| PendingUnlock { app_id, api_name: n.clone() }).collect();
                    let mut p = self.pending.lock().await;
                    if api.is_active() {
                        p.remove_all(&done);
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
        let _ = write_atomic(&path, &serde_json::to_string(seen).unwrap_or_default());
        true
    }

    async fn platinum_toast(&self, api: &Api, app_id: u32, points: Option<u32>) {
        if !api.is_active() || !self.claim_platinum(app_id) {
            return;
        }
        let info = tokio::time::timeout(GAME_INFO_TIMEOUT, self.game_info(api, app_id)).await.ok().flatten();
        let total = info.as_ref().map(|g| g.achs.len()).unwrap_or(0);
        let name = info.as_ref().map(|g| g.name.clone()).unwrap_or_default();
        self.toasts().push(ToastPayload {
            kind: ToastKind::Platinum,
            app_id,
            tier: Some(ToastTier::Platinum),
            title: if name.is_empty() { crate::i18n::pick("Platin", "Platinum", "Platino").into() } else { name.clone() },
            description: if total > 0 {
                format!("{total}/{total} {}", if total == 1 { crate::i18n::pick("başarım", "achievement", "logro") } else { crate::i18n::pick("başarım", "achievements", "logros") })
            } else {
                crate::i18n::pick("Tüm başarımlar", "All achievements", "Todos los logros").into()
            },
            icon_url: None,
            game_name: name,
            percent: None, // en nadir başarımın oranı, oyunu bitirenlerin oranı sanılıyordu
            points,
            level_up: None,
            extra_count: None,
            tiers: Vec::new(),
            rung: false,
        });
    }

    /// Oyun kapandı: ne kadar oynandı, kaç başarım açıldı, platine kaç kaldı.
    async fn session_toast(&self, api: &Api, generation: u64, played: Played) {
        // Steam son açılışları oyun kapanırken yazar; onların bildirimleri de önce gelsin.
        tokio::time::sleep(SESSION_DELAY).await;
        let app = played.app_id;
        let info = tokio::time::timeout(SESSION_DELAY, self.game_info(api, app)).await.ok().flatten();
        if !self.alive(generation) {
            return;
        }
        let dir = self.stats_dir.lock().expect("klasör").clone();
        let account = self.local.lock().expect("yerel").steam_id.map(account_id);
        let open = dir.zip(account).and_then(|(d, acc)| watcher::read_current(&d, &d.join(format!("UserGameStats_{acc}_{app}.bin")), app));
        let won = open.iter().flatten().filter(|(_, at)| at.is_some_and(|t| t >= played.since && t <= played.until)).count() as u32;
        let total = info.as_ref().map_or(0, |g| g.achs.len());
        let left = open.as_ref().filter(|_| total > 0).map(|o| total.saturating_sub(o.len()) as u32);
        // Açılıp hemen kapanan oyun için kutucuk çıkmaz.
        if won == 0 && played.minutes.is_none_or(|m| m < SESSION_MIN_MINUTES) {
            return;
        }
        let name = info.as_ref().map_or("", |g| g.name.as_str());
        if let Some(t) = ToastPayload::session(app, name, played.minutes.filter(|m| *m > 0), won, left) {
            self.toasts().push(t);
        }
    }

    async fn send_now_playing(&self, api: &Api, app: Option<u32>) -> bool {
        let gid = app.map(|a| format!("steam:{a}"));
        api.set_now_playing(gid.as_deref()).await.is_ok()
    }

    /// Oynama süresini sayar. `spawn_presence`'tan ayrıdır: orası ağı bekler, yavaş bağlantıda kapanışı kaçırırdı.
    fn spawn_play_clock(self: &Arc<Self>, api: Arc<Api>, generation: u64) {
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut clock = PlayClock::default();
            while me.alive(generation) {
                let account = me.local.lock().expect("yerel").steam_id.map(account_id);
                let running = running_for(running_app_id(), active_user(), account);
                if let Some(played) = clock.on_tick(running, std::time::Instant::now(), watcher::unix_now()) {
                    let (me, api) = (me.clone(), api.clone());
                    tauri::async_runtime::spawn(async move { me.session_toast(&api, generation, played).await });
                }
                tokio::time::sleep(Duration::from_secs(POLL_SECS)).await;
            }
        });
    }

    fn spawn_presence(self: &Arc<Self>, api: Arc<Api>, generation: u64) {
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut tracker = PresenceTracker::new();
            while me.alive(generation) {
                let account = me.local.lock().expect("yerel").steam_id.map(account_id);
                let running = running_for(running_app_id(), active_user(), account);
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
                            if me.alive(generation) {
                                me.set_status(|s| s.now_playing = app);
                            }
                            tracker.now_playing_saved(me.send_now_playing(&api, app).await);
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
                                    me.data_changed();
                                }
                            }
                            // Oyun sunucuda henüz yokken "şu an oyunda" kabul edilmez: kayıttan sonra yeniden gönderilir.
                            if tracker.needs_now_playing() {
                                tracker.now_playing_saved(me.send_now_playing(&api, Some(app)).await);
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
                me.full_sync(&api, None).await;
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

    /// Sunucuya henüz gönderilemeyen açılış sayısı (çıkış uyarısı için).
    pub async fn unsent_count(&self) -> usize {
        self.pending.lock().await.all().len()
    }

    /// Ayarlardan "Çıkış yap": bekleyenleri bir kez göndermeyi dener, oyunda bilgisini temizler, oturumu ve
    /// bu hesaba ait yerel durumu siler (başka bir hesapla girişte karışmasın).
    pub async fn sign_out(&self) {
        // Arka plan döngüleri hemen durur: temizlenen "şu an oyunda" bilgisini yeniden yazmasınlar.
        self.generation.fetch_add(1, Ordering::SeqCst);
        self.logins.fetch_add(1, Ordering::SeqCst); // tarayıcıda yarım kalan giriş artık geçersiz
        let api = self.session.lock().expect("geçerli oturum").clone();
        // Bekleyenler yalnızca yerel verinin sahibi olan (devreye girmiş) oturumla gönderilir.
        if let Some(published) = self.api().await {
            self.flush(&published).await;
        }
        self.shutdown().await;
        let token = match &api {
            Some(api) => Some(api.access_token().await),
            None => None,
        };
        {
            let _gate = self.gate.lock().await;
            // Ağ beklenirken yeniden giriş yapıldıysa o oturuma ve verilerine dokunulmaz.
            let current = self.session.lock().expect("geçerli oturum").clone();
            let replaced = current.is_some_and(|c| !api.as_ref().is_some_and(|a| Arc::ptr_eq(a, &c)));
            if !replaced {
                self.drop_session().await;
                self.clear_account_data().await;
                self.set_status(|s| {
                    let steam_found = s.steam_found;
                    *s = Status { steam_found, ..Status::default() };
                });
            }
        }
        // Sunucudaki oturumu da kapat: yenileme tokenı başka bir yerde kullanılamasın.
        if let Some(t) = token {
            auth::logout(&t).await;
        }
    }

    /// Bu bilgisayardaki hesaba ait yerel durumu siler: izleyici, temel çizgi, bekleyenler, platin listesi.
    async fn clear_account_data(&self) {
        *self.watch.lock().expect("izleyici") = None;
        self.watch_epoch.fetch_add(1, Ordering::SeqCst);
        *self.open_session.lock().expect("oturum") = None;
        self.carried.store(0, Ordering::Relaxed);
        self.live_apps.lock().expect("canlı").clear();
        // Kilit silme boyunca tutulur: süren bir kayıt eski listeyi yeniden yazamaz. (İzleyici yukarıda durdu.)
        let mut pending = self.pending.lock().await;
        for f in ["state.json", "baseline.json", "pending.json", "platinum_shown.json"] {
            let _ = std::fs::remove_file(self.data_dir.join(f));
        }
        *self.local.lock().expect("yerel") = LocalState::default();
        *pending = PendingStore::open(self.data_dir.join("pending.json"));
        drop(pending);
        *self.platinum_seen.lock().expect("platin") = None;
        self.info.lock().await.clear();
        self.caught_live.store(0, Ordering::Relaxed);
    }

    /// "Tekrar dene": gizlilik ayarı düzeltildikten ya da bir hatadan sonra.
    pub async fn retry_setup(self: Arc<Self>) {
        let gen0 = self.generation.load(Ordering::SeqCst);
        if self.is_started() {
            return;
        }
        let Some(rt) = auth::load_refresh_token() else { return };
        match auth::refresh(&rt).await {
            Ok(s) => {
                if let Ok(Some((api, generation))) = self.adopt(s, Start::Resume(gen0)).await {
                    tauri::async_runtime::spawn(async move { self.run_session(api, generation).await });
                }
            }
            Err(auth::AuthError::Network(_)) => {
                self.set_status(|s| s.error = Some("İnternet bağlantısı yok. Bağlantı gelince yeniden dene.".into()));
            }
            Err(_) => self.refresh_rejected(gen0).await,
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
