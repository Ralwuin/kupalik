//! Motorun saf parçaları (Tauri'siz, test edilebilir): "Sen yokken" özeti, bekleyen kayıtların gönderimi,
//! bildirim içeriğinin hazırlanması.

use crate::api::{AchInfo, ApiError, RecordResult, SyncBatch};
use crate::pending::PendingStore;
use crate::scoring::{points_for, tier_for};
use crate::toast_queue::{ToastKind, ToastPayload};
use crate::util::fix_icon_url;
use std::collections::BTreeMap;
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::time::Duration;

/// Diskte tutulan küçük durum (`state.json`). Eski dosyalarda olmayan alanlar varsayılanla yüklenir.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct LocalState {
    pub setup_done: bool,
    pub last_achievement_count: u64,
    pub last_total_points: u64,
    /// Bağlı hesabın SteamID64'ü: internet yokken de izleyici hemen başlasın diye saklanır.
    pub steam_id: Option<u64>,
    /// Durumun ait olduğu Kupalık hesabı: başka bir hesapla girişte yerel durum sıfırlanır.
    pub user_id: Option<String>,
}

/// Sunucunun tek istekte kabul ettiği en çok başarım adı (`record-unlock`).
pub const MAX_NAMES_PER_REQUEST: usize = 200;

/// Adları sunucunun kabul ettiği boyutta parçalara böler.
pub fn name_chunks(names: &[String]) -> std::slice::Chunks<'_, String> {
    names.chunks(MAX_NAMES_PER_REQUEST)
}

/// Yerel durum başka bir hesaba mı ait? Kullanıcı kimliği farklıysa ya da (eski sürümden kalan durumda)
/// saklı SteamID sunucunun bildirdiğinden farklıysa evet.
pub fn account_switched(state: &LocalState, user_id: &str, server_steam_id: Option<u64>) -> bool {
    if state.user_id.as_deref().is_some_and(|u| u != user_id) {
        return true;
    }
    matches!((state.steam_id, server_steam_id), (Some(a), Some(b)) if a != b)
}

/// İlk aktarımın ihtiyaç duyduğu tek işlem (testte sahtesi kullanılır).
pub trait SyncPort: Send + Sync {
    fn sync_games(&self) -> impl Future<Output = Result<SyncBatch, ApiError>> + Send;
}

impl SyncPort for crate::api::Api {
    fn sync_games(&self) -> impl Future<Output = Result<SyncBatch, ApiError>> + Send {
        crate::api::Api::sync_games(self)
    }
}

/// `sync-games`'i kalan kalmayana kadar çağırır; Steam ya da sunucu yavaşla derse `pause` bekler.
/// Başka bir hata olursa onu döndürür (aktarım bitmiş sayılmasın).
pub async fn drain_sync(api: &impl SyncPort, mut on_progress: impl FnMut(u32), pause: Duration) -> Result<(), ApiError> {
    loop {
        match api.sync_games().await {
            Ok(b) => {
                on_progress(b.remaining);
                if b.rate_limited {
                    tokio::time::sleep(pause).await;
                } else if b.remaining == 0 {
                    return Ok(());
                }
            }
            Err(ApiError::RateLimited) => tokio::time::sleep(pause).await,
            Err(e) => return Err(e),
        }
    }
}

/// İlk kurulum gibi işlerin yeniden deneme aralığı: 30 sn'den başlayıp ikiye katlanır, en fazla 5 dk.
pub fn retry_backoff(attempt: u32) -> Duration {
    Duration::from_secs((30u64 << attempt.min(10)).min(300))
}

/// Sunucu kaydı için motorun ihtiyaç duyduğu tek işlem (testte sahtesi kullanılır).
pub trait ApiPort: Send + Sync {
    fn record_unlock(&self, app_id: u32, api_names: &[String]) -> impl Future<Output = Result<RecordResult, ApiError>> + Send;
}

impl ApiPort for crate::api::Api {
    fn record_unlock(&self, app_id: u32, api_names: &[String]) -> impl Future<Output = Result<RecordResult, ApiError>> + Send {
        crate::api::Api::record_unlock(self, app_id, api_names)
    }
}

/// Uygulama kapalıyken kazanılan başarım sayısı: senkron öncesi/sonrası farkından canlı yakalananlar düşülür.
pub fn offline_summary(before: u64, after: u64, caught_live: u64) -> Option<u32> {
    let n = after.saturating_sub(before).saturating_sub(caught_live);
    (n > 0).then_some(n as u32)
}

/// Bekleyen kayıtları gönderir. Kaydedilen ve Steam'in doğrulamadığı (`NotVerified`) adlar listeden çıkar;
/// bağlantı yoksa/geçici hatada kalır. Döner: kaydedilen sayısı.
/// Bekleyen açılışları oyun başına tek istekle gönderir. Oturum geçersizse (`Unauthorized`) durur ve bunu bildirir;
/// bekleyenler silinmez.
pub async fn flush_pending(api: &impl ApiPort, store: &mut PendingStore) -> Result<usize, ApiError> {
    let mut by_app: BTreeMap<u32, Vec<String>> = BTreeMap::new();
    for p in store.all() {
        by_app.entry(p.app_id).or_default().push(p.api_name);
    }
    let mut recorded = 0;
    for (app, all) in by_app {
        for names in name_chunks(&all) {
            match api.record_unlock(app, names).await {
                Ok(r) => {
                    for x in &r.recorded {
                        store.remove(app, &x.api_name);
                        recorded += 1;
                    }
                }
                Err(ApiError::NotVerified) => {
                    for n in names {
                        store.remove(app, n);
                    }
                }
                Err(ApiError::Unauthorized) => return Err(ApiError::Unauthorized),
                Err(_) => {}
            }
        }
    }
    Ok(recorded)
}

/// Bildirim içeriği. Sunucudaki başarım bilgisi yoksa (`info = None`) yerel şemadaki adla, nötr çerçeveyle.
pub fn unlock_toast(app_id: u32, api_name: &str, local_name: Option<&str>, info: Option<&AchInfo>, game_name: &str) -> ToastPayload {
    let title = info.map(|i| i.name.clone()).or_else(|| local_name.map(str::to_string)).unwrap_or_else(|| api_name.to_string());
    let p = info.and_then(|i| i.global_percent);
    ToastPayload {
        kind: ToastKind::Unlock,
        app_id,
        tier: info.map(|_| tier_for(p).into()),
        title,
        description: info.map(|i| i.description.clone()).unwrap_or_default(),
        icon_url: info.and_then(|i| i.icon_url.as_deref()).map(fix_icon_url),
        game_name: game_name.to_string(),
        percent: p,
        points: info.map(|_| points_for(p)),
        level_up: None,
        extra_count: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::{Recorded, Totals};
    use crate::scoring::Tier;
    use std::sync::Mutex;

    struct FakeApi {
        offline: Mutex<bool>,
        calls: Mutex<Vec<(u32, Vec<String>)>>,
        not_verified: u32,
        unauthorized: Mutex<bool>,
    }

    impl ApiPort for FakeApi {
        fn record_unlock(&self, app_id: u32, names: &[String]) -> impl Future<Output = Result<RecordResult, ApiError>> + Send {
            self.calls.lock().unwrap().push((app_id, names.to_vec()));
            let offline = *self.offline.lock().unwrap();
            let nv = app_id == self.not_verified;
            let unauth = *self.unauthorized.lock().unwrap();
            let names = names.to_vec();
            async move {
                if offline {
                    return Err(ApiError::Offline);
                }
                if unauth {
                    return Err(ApiError::Unauthorized);
                }
                if nv {
                    return Err(ApiError::NotVerified);
                }
                Ok(RecordResult {
                    recorded: names.iter().map(|n| Recorded { api_name: n.clone(), tier: Tier::Silver, points: 40, rarity: Some(10.0) }).collect(),
                    missing: vec![],
                    is_platinum: false,
                    became_platinum: false,
                    platinum_points: None,
                    totals: Totals { total_points: 0, achievement_count: 0, platinum_count: 0 },
                })
            }
        }
    }

    #[test]
    fn retry_backoff_grows_and_caps_at_five_minutes() {
        let secs: Vec<u64> = (0..6).map(|n| retry_backoff(n).as_secs()).collect();
        assert_eq!(secs, vec![30, 60, 120, 240, 300, 300]);
    }

    #[test]
    fn old_state_files_without_steam_id_still_load() {
        let s: LocalState = serde_json::from_str(r#"{"setup_done":true,"last_achievement_count":5,"last_total_points":9}"#).unwrap();
        assert!(s.setup_done);
        assert_eq!(s.steam_id, None);
        let back: LocalState = serde_json::from_str(&serde_json::to_string(&LocalState { steam_id: Some(7), ..s }).unwrap()).unwrap();
        assert_eq!(back.steam_id, Some(7));
    }

    #[tokio::test]
    async fn flush_reports_an_expired_session_and_keeps_the_unlocks() {
        let tmp = tempfile::tempdir().unwrap();
        let mut store = PendingStore::open(tmp.path().join("p.json"));
        store.add(10, "A");
        store.add(20, "B");
        let api = FakeApi { offline: Mutex::new(false), calls: Mutex::new(vec![]), not_verified: 0, unauthorized: Mutex::new(true) };
        assert_eq!(flush_pending(&api, &mut store).await, Err(ApiError::Unauthorized));
        assert_eq!(store.all().len(), 2);
        assert_eq!(api.calls.lock().unwrap().len(), 1, "oturum geçersizse diğer oyunlar denenmez");
    }

    #[test]
    fn offline_summary_counts_only_uncaught_unlocks() {
        assert_eq!(offline_summary(100, 105, 2), Some(3));
        assert_eq!(offline_summary(100, 102, 2), None);
        assert_eq!(offline_summary(100, 99, 0), None);
    }

    #[tokio::test]
    async fn pending_unlocks_are_sent_on_reconnect() {
        let tmp = tempfile::tempdir().unwrap();
        let mut store = PendingStore::open(tmp.path().join("p.json"));
        store.add(10, "A");
        store.add(10, "B");
        store.add(20, "C");
        let api = FakeApi { offline: Mutex::new(true), calls: Mutex::new(vec![]), not_verified: 0, unauthorized: Mutex::new(false) };
        assert_eq!(flush_pending(&api, &mut store).await, Ok(0));
        assert_eq!(store.all().len(), 3, "çevrimdışıyken hiçbiri silinmez");
        *api.offline.lock().unwrap() = false;
        assert_eq!(flush_pending(&api, &mut store).await, Ok(3));
        assert!(store.all().is_empty());
        let calls = api.calls.lock().unwrap();
        assert!(calls.iter().any(|(a, n)| *a == 10 && n.len() == 2), "aynı oyunun adları tek istekte gider");
    }

    #[tokio::test]
    async fn not_verified_games_are_dropped() {
        let tmp = tempfile::tempdir().unwrap();
        let mut store = PendingStore::open(tmp.path().join("p.json"));
        store.add(30, "A");
        let api = FakeApi { offline: Mutex::new(false), calls: Mutex::new(vec![]), not_verified: 30, unauthorized: Mutex::new(false) };
        assert_eq!(flush_pending(&api, &mut store).await, Ok(0));
        assert!(store.all().is_empty());
    }

    #[test]
    fn unlock_toast_uses_server_info_and_predicts_tier_and_points() {
        let info = AchInfo {
            api_name: "A".into(),
            name: "Saf Rüya".into(),
            description: "Rüyayı tamamla.".into(),
            icon_url: Some("https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/10/x.jpg".into()),
            global_percent: Some(1.0),
        };
        let t = unlock_toast(10, "A", Some("Pure Dream"), Some(&info), "Hollow Knight");
        assert_eq!(t.kind, ToastKind::Unlock);
        assert_eq!(t.title, "Saf Rüya");
        assert_eq!(t.tier, Some(tier_for(Some(1.0)).into()));
        assert_eq!(t.points, Some(points_for(Some(1.0))));
        assert_eq!(t.icon_url.as_deref(), Some("https://shared.akamai.steamstatic.com/community_assets/images/apps/10/x.jpg"));
    }

    #[test]
    fn unlock_toast_without_server_info_is_neutral_with_local_name() {
        let t = unlock_toast(10, "ACH_A", Some("Pure Dream"), None, "");
        assert_eq!(t.tier, None);
        assert_eq!(t.points, None);
        assert_eq!(t.title, "Pure Dream");
        let bare = unlock_toast(10, "ACH_A", None, None, "");
        assert_eq!(bare.title, "ACH_A");
    }

    #[test]
    fn unknown_percent_is_bronze_15() {
        let info = AchInfo { api_name: "A".into(), name: "A".into(), description: String::new(), icon_url: None, global_percent: None };
        let t = unlock_toast(10, "A", None, Some(&info), "");
        assert_eq!(t.points, Some(15));
        let _ = BTreeMap::<u8, u8>::new();
    }

    #[test]
    fn a_different_account_is_detected_by_user_or_steam_id() {
        let mine = LocalState { user_id: Some("u1".into()), steam_id: Some(7), setup_done: true, ..Default::default() };
        assert!(!account_switched(&mine, "u1", Some(7)));
        assert!(!account_switched(&mine, "u1", None), "SteamID öğrenilemediyse kullanıcı kimliği yeter");
        assert!(account_switched(&mine, "u2", Some(7)));
        let legacy = LocalState { steam_id: Some(7), setup_done: true, ..Default::default() };
        assert!(!account_switched(&legacy, "u1", Some(7)), "eski sürümden kalan durum aynı SteamID'yle sahiplenilir");
        assert!(account_switched(&legacy, "u1", Some(8)));
        assert!(!account_switched(&LocalState::default(), "u1", Some(8)));
    }

    #[test]
    fn names_are_sent_in_chunks_the_server_accepts() {
        let names: Vec<String> = (0..450).map(|i| format!("N{i}")).collect();
        let sizes: Vec<usize> = name_chunks(&names).map(|c| c.len()).collect();
        assert_eq!(sizes, vec![200, 200, 50]);
    }

    #[tokio::test]
    async fn flush_splits_a_large_game_into_server_sized_requests() {
        let tmp = tempfile::tempdir().unwrap();
        let mut store = PendingStore::open(tmp.path().join("p.json"));
        for i in 0..250 {
            store.add(10, &format!("N{i}"));
        }
        let api = FakeApi { offline: Mutex::new(false), calls: Mutex::new(vec![]), not_verified: 0, unauthorized: Mutex::new(false) };
        assert_eq!(flush_pending(&api, &mut store).await, Ok(250));
        let calls = api.calls.lock().unwrap();
        assert!(calls.iter().all(|(_, n)| n.len() <= MAX_NAMES_PER_REQUEST));
        assert!(store.all().is_empty());
    }

    struct FakeSync {
        answers: Mutex<Vec<Result<SyncBatch, ApiError>>>,
    }

    impl SyncPort for FakeSync {
        fn sync_games(&self) -> impl Future<Output = Result<SyncBatch, ApiError>> + Send {
            let next = self.answers.lock().unwrap().remove(0);
            async move { next }
        }
    }

    fn batch(remaining: u32, rate_limited: bool) -> Result<SyncBatch, ApiError> {
        Ok(SyncBatch { processed: 1, remaining, rate_limited })
    }

    #[tokio::test]
    async fn drain_reports_progress_and_finishes_at_zero() {
        let api = FakeSync { answers: Mutex::new(vec![batch(5, false), batch(2, true), Err(ApiError::RateLimited), batch(0, false)]) };
        let mut seen = vec![];
        assert_eq!(drain_sync(&api, |n| seen.push(n), Duration::ZERO).await, Ok(()));
        assert_eq!(seen, vec![5, 2, 0]);
    }

    #[tokio::test]
    async fn drain_returns_the_error_instead_of_finishing_silently() {
        let api = FakeSync { answers: Mutex::new(vec![batch(5, false), Err(ApiError::Offline)]) };
        assert_eq!(drain_sync(&api, |_| {}, Duration::ZERO).await, Err(ApiError::Offline));
    }
}
