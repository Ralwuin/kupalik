//! Motorun saf parçaları (Tauri'siz, test edilebilir): "Sen yokken" özeti, bekleyen kayıtların gönderimi,
//! bildirim içeriğinin hazırlanması.

use crate::api::{AchInfo, ApiError, RecordResult};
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
    for (app, names) in by_app {
        match api.record_unlock(app, &names).await {
            Ok(r) => {
                for x in &r.recorded {
                    store.remove(app, &x.api_name);
                    recorded += 1;
                }
            }
            Err(ApiError::NotVerified) => {
                for n in &names {
                    store.remove(app, n);
                }
            }
            Err(ApiError::Unauthorized) => return Err(ApiError::Unauthorized),
            Err(_) => {}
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
}
