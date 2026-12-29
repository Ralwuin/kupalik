//! Motorun saf parçaları (Tauri'siz, test edilebilir): "Sen yokken" özeti, bekleyen kayıtların gönderimi,
//! bildirim içeriğinin hazırlanması.

use crate::i18n::{lang, Lang};
use crate::api::{AchInfo, ApiError, RecordResult, SyncBatch, Totals};
use crate::pending::PendingUnlock;
use crate::scoring::{level_for, points_for, tier_for};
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
    /// Gizli oyunlar dahil bütün başarımlar ("Sen yokken" sayımı için; profildeki sayı değildir).
    pub last_achievement_count: u64,
    pub last_total_points: u64,
    /// Bağlı hesabın SteamID64'ü: internet yokken de izleyici hemen başlasın diye saklanır.
    pub steam_id: Option<u64>,
    /// Durumun ait olduğu Kupalık hesabı: başka bir hesapla girişte yerel durum sıfırlanır.
    pub user_id: Option<String>,
    /// Profilden gizlenen oyunlar: başarımları seviyeyi etkilemez.
    pub hidden_apps: Vec<u32>,
}

impl LocalState {
    /// Yeni başarımın puanını yerel toplama ekler; seviye atlandıysa yeni seviyeyi döner.
    pub fn predict_level_up(&mut self, app_id: u32, points: u64) -> Option<u32> {
        if self.hidden_apps.contains(&app_id) {
            return None;
        }
        let old = level_for(self.last_total_points).level;
        self.last_total_points += points;
        let new = level_for(self.last_total_points).level;
        (new > old).then_some(new)
    }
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

/// Steam yanıt vermezken üst üste en fazla bu kadar beklenir; sonrası yeniden deneme aralıklarına kalır.
const MAX_STALLS: u32 = 10;

/// `sync-games`'i kalan kalmayana kadar çağırır; Steam ya da sunucu yavaşla derse `pause` bekler.
/// Üst üste `MAX_STALLS` beklemede hiç ilerleme olmazsa ya da başka bir hatada vazgeçer (aktarım bitmiş sayılmasın).
pub async fn drain_sync(api: &impl SyncPort, mut on_progress: impl FnMut(u32), pause: Duration) -> Result<(), ApiError> {
    let mut least = u32::MAX;
    let mut stalls = 0;
    loop {
        match api.sync_games().await {
            Ok(b) => {
                on_progress(b.remaining);
                if b.remaining < least {
                    least = b.remaining;
                    stalls = 0;
                }
                if !b.rate_limited {
                    if b.remaining == 0 {
                        return Ok(());
                    }
                    continue;
                }
            }
            Err(ApiError::RateLimited) => {}
            Err(e) => return Err(e),
        }
        stalls += 1;
        if stalls > MAX_STALLS {
            return Err(ApiError::RateLimited);
        }
        tokio::time::sleep(pause).await;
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

/// Uygulama kapalıyken kazanılan başarım sayısı: senkron öncesi/sonrası farkından zaten kutlananlar (canlı
/// yakalananlar ve önceki çalışmadan gönderilmeyi bekleyenler) düşülür. Sayılar gizli oyunları da kapsar: bir oyunu
/// gizlemek ya da geri göstermek yeni başarım gibi görünmez.
pub fn offline_summary(before: u64, after: u64, celebrated: u64) -> Option<u32> {
    let n = after.saturating_sub(before).saturating_sub(celebrated);
    (n > 0).then_some(n as u32)
}

/// Bekleyenlerin gönderim sonucu; listeyi değiştirmek çağıranın işidir (ağ beklenirken liste kilitli kalmasın).
#[derive(Debug, Default, PartialEq)]
pub struct FlushOutcome {
    /// Listeden çıkacaklar: kaydedilenler ve Steam'in doğrulamadığı oyunlarınkiler.
    pub done: Vec<PendingUnlock>,
    /// Son başarılı kaydın bildirdiği toplamlar.
    pub totals: Option<Totals>,
    /// Oturum geçersiz: gönderim yarıda durdu.
    pub unauthorized: bool,
    /// Steam'in henüz açık göstermediği adlar.
    pub missing: Vec<PendingUnlock>,
    /// Bu gönderimle platini tamamlanan oyunlar ve platin puanları.
    pub platinums: Vec<(u32, Option<u32>)>,
}

/// Bekleyen açılışları oyun başına (en çok 200 adlık parçalarla) gönderir. Bağlantı yoksa ya da geçici hatada
/// o parça beklemede kalır; oturum geçersizse durur.
pub async fn flush_pending(api: &impl ApiPort, items: &[PendingUnlock]) -> FlushOutcome {
    let mut by_app: BTreeMap<u32, Vec<String>> = BTreeMap::new();
    for p in items {
        by_app.entry(p.app_id).or_default().push(p.api_name.clone());
    }
    let mut out = FlushOutcome::default();
    for (app_id, all) in by_app {
        for names in name_chunks(&all) {
            let item = |n: &str| PendingUnlock { app_id, api_name: n.to_string() };
            match api.record_unlock(app_id, names).await {
                Ok(r) => {
                    out.done.extend(r.recorded.iter().map(|x| item(&x.api_name)));
                    out.missing.extend(r.missing.iter().map(|n| item(n)));
                    if r.became_platinum {
                        out.platinums.push((app_id, r.platinum_points));
                    }
                    out.totals = Some(r.totals);
                }
                Err(ApiError::NotVerified) => out.done.extend(names.iter().map(|n| item(n))),
                Err(ApiError::Unauthorized) => {
                    out.unauthorized = true;
                    return out;
                }
                Err(_) => {}
            }
        }
    }
    out
}

/// Hesabın SteamID'si öğrenilmeden devam edilemez mi? Yerel durum başka hesabınsa ya da sahibi bilinmiyorsa (eski
/// sürümden kalan) doğrulanmadan kullanılmaz; ilk aktarımda da beklenir, çünkü kimliksiz izleyici başlamaz.
pub fn steam_id_required(state: &LocalState, user_id: &str) -> bool {
    account_switched(state, user_id, None) || state.user_id.is_none() || (state.steam_id.is_none() && !state.setup_done)
}

/// Bildirim içeriği. Sunucudaki başarım bilgisi yoksa (`info = None`) yerel şemadaki adla, nötr çerçeveyle.
pub fn unlock_toast(app_id: u32, api_name: &str, local_name: Option<&str>, info: Option<&AchInfo>, game_name: &str) -> ToastPayload {
    // Sunucuda o dilin metni henüz yoksa bilgisayardaki Steam dosyasının adı, Türkçesinden önce gelir.
    let own = info.filter(|i| lang() == Lang::Tr || i.local_name.as_ref().is_some_and(|n| !n.is_empty())).map(|i| i.name.as_str());
    let title = own.or(local_name).or(info.map(|i| i.name.as_str())).unwrap_or(api_name).to_string();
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
        tiers: Vec::new(),
        rung: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::Recorded;
    use crate::scoring::Tier;
    use std::sync::Mutex;

    struct FakeApi {
        offline: Mutex<bool>,
        calls: Mutex<Vec<(u32, Vec<String>)>>,
        not_verified: u32,
        unauthorized: Mutex<bool>,
        platinum: u32,
    }

    impl ApiPort for FakeApi {
        fn record_unlock(&self, app_id: u32, names: &[String]) -> impl Future<Output = Result<RecordResult, ApiError>> + Send {
            self.calls.lock().unwrap().push((app_id, names.to_vec()));
            let offline = *self.offline.lock().unwrap();
            let nv = app_id == self.not_verified;
            let plat = app_id == self.platinum;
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
                    recorded: names.iter().filter(|n| *n != "YOK").map(|n| Recorded { api_name: n.clone(), tier: Tier::Silver, points: 40, rarity: Some(10.0) }).collect(),
                    missing: names.iter().filter(|n| *n == "YOK").cloned().collect(),
                    is_platinum: plat,
                    became_platinum: plat,
                    platinum_points: plat.then_some(300),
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

    fn items(list: &[(u32, &str)]) -> Vec<PendingUnlock> {
        list.iter().map(|(a, n)| PendingUnlock { app_id: *a, api_name: n.to_string() }).collect()
    }

    fn fake(offline: bool, unauthorized: bool, not_verified: u32) -> FakeApi {
        FakeApi { offline: Mutex::new(offline), calls: Mutex::new(vec![]), not_verified, unauthorized: Mutex::new(unauthorized), platinum: 77 }
    }

    #[tokio::test]
    async fn flush_reports_an_expired_session_and_keeps_the_unlocks() {
        let api = fake(false, true, 0);
        let out = flush_pending(&api, &items(&[(10, "A"), (20, "B")])).await;
        assert!(out.unauthorized && out.done.is_empty());
        assert_eq!(api.calls.lock().unwrap().len(), 1, "oturum geçersizse diğer oyunlar denenmez");
    }

    #[test]
    fn offline_summary_counts_only_uncaught_unlocks() {
        assert_eq!(offline_summary(100, 105, 2), Some(3));
        assert_eq!(offline_summary(100, 102, 2), None);
        assert_eq!(offline_summary(100, 99, 0), None);
    }

    #[test]
    fn an_unlock_in_a_hidden_game_does_not_raise_the_level() {
        let mut l = LocalState { last_total_points: 90, hidden_apps: vec![7], ..Default::default() };
        assert_eq!(l.predict_level_up(7, 15), None, "gizli oyunun puanı profile girmez");
        assert_eq!(l.last_total_points, 90);
        assert_eq!(l.predict_level_up(8, 15), Some(2));
        assert_eq!(l.last_total_points, 105);
    }

    #[tokio::test]
    async fn pending_unlocks_are_sent_on_reconnect() {
        let all = items(&[(10, "A"), (10, "B"), (20, "C")]);
        let api = fake(true, false, 0);
        assert_eq!(flush_pending(&api, &all).await, FlushOutcome::default(), "çevrimdışıyken hiçbiri silinmez");
        *api.offline.lock().unwrap() = false;
        let out = flush_pending(&api, &all).await;
        assert_eq!(out.done, all);
        assert!(out.totals.is_some(), "toplamlar yerel sayaca yazılır");
        let calls = api.calls.lock().unwrap();
        assert!(calls.iter().any(|(a, n)| *a == 10 && n.len() == 2), "aynı oyunun adları tek istekte gider");
    }

    #[tokio::test]
    async fn not_verified_games_are_dropped() {
        let all = items(&[(30, "A")]);
        let out = flush_pending(&fake(false, false, 30), &all).await;
        assert_eq!(out.done, all);
        assert_eq!(out.totals, None);
    }

    #[tokio::test]
    async fn flush_reports_games_that_became_platinum() {
        let out = flush_pending(&fake(false, false, 0), &items(&[(10, "A"), (77, "SON")])).await;
        assert_eq!(out.platinums, vec![(77, Some(300))], "canlı kayıttan önce gönderilse de platin kutlanabilsin");
    }

    #[tokio::test]
    async fn flush_reports_what_steam_does_not_show_yet() {
        let out = flush_pending(&fake(false, false, 0), &items(&[(10, "A"), (10, "YOK")])).await;
        assert_eq!(out.done, items(&[(10, "A")]));
        assert_eq!(out.missing, items(&[(10, "YOK")]));
    }

    #[test]
    fn a_state_with_no_owner_waits_for_the_steam_id() {
        let legacy = LocalState { steam_id: Some(7), setup_done: true, ..Default::default() };
        assert!(steam_id_required(&legacy, "u1"), "sahibi bilinmeyen durum doğrulanmadan bu hesaba bağlanmaz");
    }

    #[test]
    fn the_first_import_waits_for_the_steam_id() {
        assert!(steam_id_required(&LocalState::default(), "u1"));
        let ready = LocalState { user_id: Some("u1".into()), steam_id: Some(7), setup_done: true, ..Default::default() };
        assert!(!steam_id_required(&ready, "u1"));
        assert!(steam_id_required(&ready, "u2"), "başka hesabın SteamID'si kullanılmaz");
        assert!(!steam_id_required(&LocalState { steam_id: None, ..ready }, "u1"), "kurulumu bitmiş eski durum beklemez");
    }

    #[test]
    fn unlock_toast_uses_server_info_and_predicts_tier_and_points() {
        let info = AchInfo {
            api_name: "A".into(),
            name: "Saf Rüya".into(),
            description: "Rüyayı tamamla.".into(),
            icon_url: Some("https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/10/x.jpg".into()),
            global_percent: Some(1.0),
            local_name: None,
            local_description: None,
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
        crate::i18n::set_lang(Lang::En);
        let mut info = AchInfo { api_name: "A".into(), name: "Saf Rüya".into(), description: String::new(), icon_url: None, global_percent: None, local_name: None, local_description: None };
        assert_eq!(unlock_toast(10, "A", Some("Pure Dream"), Some(&info), "").title, "Pure Dream");
        assert_eq!(unlock_toast(10, "A", None, Some(&info), "").title, "Saf Rüya");
        info.local_name = Some("Pure Dream!".into());
        info.name = "Pure Dream!".into();
        assert_eq!(unlock_toast(10, "A", Some("Pure Dream"), Some(&info), "").title, "Pure Dream!");
    }

    #[test]
    fn unknown_percent_is_bronze_15() {
        let info = AchInfo { api_name: "A".into(), name: "A".into(), description: String::new(), icon_url: None, global_percent: None, local_name: None, local_description: None };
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
        let all: Vec<PendingUnlock> = (0..250).map(|i| PendingUnlock { app_id: 10, api_name: format!("N{i}") }).collect();
        let api = fake(false, false, 0);
        assert_eq!(flush_pending(&api, &all).await.done.len(), 250);
        assert!(api.calls.lock().unwrap().iter().all(|(_, n)| n.len() <= MAX_NAMES_PER_REQUEST));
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
    async fn drain_gives_up_when_nothing_moves() {
        let api = FakeSync { answers: Mutex::new((0..100).map(|_| batch(5, true)).collect()) };
        assert_eq!(drain_sync(&api, |_| {}, Duration::ZERO).await, Err(ApiError::RateLimited));
        let api = FakeSync { answers: Mutex::new((0..100).rev().map(|n| batch(n, n > 0)).collect()) };
        assert_eq!(drain_sync(&api, |_| {}, Duration::ZERO).await, Ok(()), "yavaş da olsa ilerliyorsa sürer");
    }

    #[tokio::test]
    async fn drain_returns_the_error_instead_of_finishing_silently() {
        let api = FakeSync { answers: Mutex::new(vec![batch(5, false), Err(ApiError::Offline)]) };
        assert_eq!(drain_sync(&api, |_| {}, Duration::ZERO).await, Err(ApiError::Offline));
    }
}
