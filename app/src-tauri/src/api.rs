//! Supabase istemcisi: Faz 1/2a Edge Function'ları ve kullanıcının kendi satırlarına REST erişimi.
//! Oturum süresi dolmadan 60 sn önce kendini yeniler; yeni yenileme tokenı kimlik kasasına yazılır.

use crate::auth::{self, AuthError, Session};
use crate::config::SUPABASE_ANON_KEY;
use crate::scoring::Tier;
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

#[derive(Debug, PartialEq)]
pub enum ApiError {
    Offline,
    Unauthorized,
    GameDetailsPrivate,
    NotVerified,
    RateLimited,
    Server(u16),
    /// Gönderilmeden reddedildi: görsel 5 MB'tan büyük.
    TooLarge,
    /// Sunucu isteği geçersiz buldu (400); ham sunucu mesajı, kullanıcıya gösterilmez.
    Invalid(String),
    /// Kullanıcıya gösterilecek Türkçe ret metni (bilinen 400 nedenleri çevrildikten sonra).
    Rejected(String),
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncBatch {
    pub processed: u32,
    pub remaining: u32,
    pub rate_limited: bool,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Totals {
    pub total_points: u64,
    pub achievement_count: u64,
    pub platinum_count: u64,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recorded {
    pub api_name: String,
    pub tier: Tier,
    pub points: u32,
    pub rarity: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordResult {
    pub recorded: Vec<Recorded>,
    pub missing: Vec<String>,
    pub is_platinum: bool,
    #[serde(default)]
    pub became_platinum: bool,
    pub platinum_points: Option<u32>,
    pub totals: Totals,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Registered {
    pub added: Vec<u32>,
    pub skipped: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct AchInfo {
    pub api_name: String,
    pub name: String,
    pub description: String,
    pub icon_url: Option<String>,
    pub global_percent: Option<f64>,
    /// Seçilen dilin sunucudaki metni; yoksa `name` Türkçedir.
    #[serde(default)]
    pub local_name: Option<String>,
    #[serde(default)]
    pub local_description: Option<String>,
}

pub struct Api {
    base: String,
    pub(crate) http: reqwest::Client,
    session: Mutex<Session>,
    /// Oturum bittiğinde ya da başka bir oturum başladığında kapatılır: eski arka plan işleri artık token
    /// yenileyip yeni hesabın kayıtlı oturumunu ezemez.
    active: std::sync::atomic::AtomicBool,
}

impl Api {
    pub fn new(base: &str, session: Session) -> Self {
        Self {
            base: base.trim_end_matches('/').to_string(),
            http: reqwest::Client::new(),
            session: Mutex::new(session),
            active: std::sync::atomic::AtomicBool::new(true),
        }
    }

    /// Bu oturumu emekliye ayırır: bundan sonra token yenilenmez, istekler `Unauthorized` döner.
    pub fn retire(&self) {
        self.active.store(false, std::sync::atomic::Ordering::SeqCst);
    }

    pub fn is_active(&self) -> bool {
        self.active.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub async fn access_token(&self) -> String {
        self.session.lock().await.access_token.clone()
    }

    pub async fn user_id(&self) -> String {
        self.session.lock().await.user_id.clone()
    }

    async fn refresh_locked(&self, s: &mut Session) -> Result<(), ApiError> {
        if !self.is_active() {
            return Err(ApiError::Unauthorized);
        }
        let fresh = auth::refresh_at(&self.base, &s.refresh_token).await.map_err(|e| match e {
            AuthError::Network(_) => ApiError::Offline,
            _ => ApiError::Unauthorized,
        })?;
        // Yenileme sürerken oturum kapandıysa yeni token kaydedilmez (yeni hesabın oturumunu ezmesin).
        if !auth::store_refresh_token_if(&fresh.refresh_token, || self.is_active()) {
            return Err(ApiError::Unauthorized);
        }
        *s = fresh;
        Ok(())
    }

    async fn token(&self) -> Result<String, ApiError> {
        let mut s = self.session.lock().await;
        if s.expires_at - chrono::Utc::now().timestamp() < 60 {
            self.refresh_locked(&mut s).await?;
        }
        Ok(s.access_token.clone())
    }

    /// Sunucu 401 dedi: saat farkı ya da iptal edilmiş token olabilir; bir kez yenile.
    async fn force_refresh(&self) -> Result<(), ApiError> {
        let mut s = self.session.lock().await;
        self.refresh_locked(&mut s).await
    }

    pub(crate) async fn send(&self, req: reqwest::RequestBuilder) -> Result<reqwest::Response, ApiError> {
        let retry = req.try_clone();
        match self.send_once(req).await {
            Err(ApiError::Unauthorized) if retry.is_some() => {
                self.force_refresh().await?;
                self.send_once(retry.expect("kopya")).await
            }
            other => other,
        }
    }

    async fn send_once(&self, req: reqwest::RequestBuilder) -> Result<reqwest::Response, ApiError> {
        if !self.is_active() {
            return Err(ApiError::Unauthorized);
        }
        let token = self.token().await?;
        let res = req
            .header("apikey", SUPABASE_ANON_KEY)
            .bearer_auth(token)
            .timeout(std::time::Duration::from_secs(60))
            .send()
            .await
            .map_err(|_| ApiError::Offline)?;
        let status = res.status().as_u16();
        match status {
            200..=299 => Ok(res),
            401 | 403 => Err(ApiError::Unauthorized),
            429 => Err(ApiError::RateLimited),
            400 => {
                // Ham sunucu mesajı; kullanıcıya gösterilmeden önce çağıran yer Türkçeye çevirir.
                let body: serde_json::Value = res.json().await.unwrap_or_default();
                Err(ApiError::Invalid(body.get("message").and_then(|m| m.as_str()).unwrap_or_default().to_string()))
            }
            409 => {
                let body: serde_json::Value = res.json().await.unwrap_or_default();
                match body.get("error").and_then(|e| e.as_str()) {
                    Some("GAME_DETAILS_PRIVATE") => Err(ApiError::GameDetailsPrivate),
                    Some("NOT_VERIFIED") => Err(ApiError::NotVerified),
                    _ => Err(ApiError::Server(409)),
                }
            }
            s => Err(ApiError::Server(s)),
        }
    }

    pub(crate) fn base_url(&self) -> &str {
        &self.base
    }

    pub(crate) fn rest(&self, path: &str) -> String {
        format!("{}/rest/v1/{path}", self.base)
    }

    pub(crate) fn enc(v: &str) -> String {
        url::form_urlencoded::byte_serialize(v.as_bytes()).collect()
    }

    async fn function<T: for<'de> Deserialize<'de>>(&self, name: &str, body: serde_json::Value) -> Result<T, ApiError> {
        let res = self.send(self.http.post(format!("{}/functions/v1/{name}", self.base)).json(&body)).await?;
        res.json().await.map_err(|_| ApiError::Server(200))
    }

    pub async fn sync_library(&self) -> Result<u32, ApiError> {
        #[derive(Deserialize)]
        struct R {
            pending: u32,
        }
        Ok(self.function::<R>("sync-library", serde_json::json!({})).await?.pending)
    }

    pub async fn sync_games(&self) -> Result<SyncBatch, ApiError> {
        self.function("sync-games", serde_json::json!({})).await
    }

    pub async fn record_unlock(&self, app_id: u32, api_names: &[String]) -> Result<RecordResult, ApiError> {
        self.function("record-unlock", serde_json::json!({ "app_id": app_id, "api_names": api_names })).await
    }

    pub async fn register_local_games(&self, app_ids: &[u32]) -> Result<Registered, ApiError> {
        self.function("register-local-games", serde_json::json!({ "app_ids": app_ids })).await
    }

    pub async fn profile_totals(&self) -> Result<Totals, ApiError> {
        #[derive(Deserialize)]
        struct Row {
            total_points: u64,
            achievement_count: u64,
            platinum_count: u64,
        }
        let uid = self.user_id().await;
        let url = self.rest(&format!("profiles?id=eq.{}&select=total_points,achievement_count,platinum_count", Self::enc(&uid)));
        let rows: Vec<Row> = self.send(self.http.get(url)).await?.json().await.map_err(|_| ApiError::Server(200))?;
        let r = rows.into_iter().next().ok_or(ApiError::Server(404))?;
        Ok(Totals { total_points: r.total_points, achievement_count: r.achievement_count, platinum_count: r.platinum_count })
    }

    /// Bağlı kullanıcının SteamID64'ü (kendi profil satırından).
    pub async fn own_steam_id(&self) -> Result<u64, ApiError> {
        #[derive(Deserialize)]
        struct Row {
            steam_id: String,
        }
        let uid = self.user_id().await;
        let url = self.rest(&format!("profiles?id=eq.{}&select=steam_id", Self::enc(&uid)));
        let rows: Vec<Row> = self.send(self.http.get(url)).await?.json().await.map_err(|_| ApiError::Server(200))?;
        rows.first().and_then(|r| r.steam_id.parse().ok()).ok_or(ApiError::Server(404))
    }

    pub async fn game_name(&self, game_id: &str) -> Result<String, ApiError> {
        #[derive(Deserialize)]
        struct Row {
            name: String,
        }
        let url = self.rest(&format!("games?id=eq.{}&select=name", Self::enc(game_id)));
        let rows: Vec<Row> = self.send(self.http.get(url)).await?.json().await.map_err(|_| ApiError::Server(200))?;
        Ok(rows.into_iter().next().map(|r| r.name).unwrap_or_default())
    }

    pub async fn game_achievements(&self, game_id: &str) -> Result<Vec<AchInfo>, ApiError> {
        // 1000'den fazla başarımı olan oyunlar için sayfa sayfa (sunucu yanıtı 1000 satırla sınırlı).
        let own = crate::queries::own_texts(true);
        let mut rows: Vec<AchInfo> = self.get_all(&format!("achievements?game_id=eq.{}&select=api_name,name,description,icon_url,global_percent{own}&order=api_name", Self::enc(game_id))).await?;
        for a in &mut rows {
            crate::views::localize(&mut a.name, &mut a.description, a.local_name.clone(), a.local_description.take());
        }
        Ok(rows)
    }

    pub async fn set_now_playing(&self, game_id: Option<&str>) -> Result<(), ApiError> {
        let uid = self.user_id().await;
        let now = chrono::Utc::now().to_rfc3339();
        let since = game_id.map(|_| now.clone());
        let body = serde_json::json!({ "now_playing_game_id": game_id, "now_playing_since": since, "now_playing_seen_at": now });
        self.send(self.http.patch(self.rest(&format!("profiles?id=eq.{}", Self::enc(&uid)))).json(&body)).await?;
        Ok(())
    }

    /// Oyun sürüyor sinyali: okuyanlar 3 dk'dan eski `now_playing_seen_at`'i "oyunda değil" sayar.
    pub async fn heartbeat(&self) -> Result<(), ApiError> {
        let uid = self.user_id().await;
        let body = serde_json::json!({ "now_playing_seen_at": chrono::Utc::now().to_rfc3339() });
        self.send(self.http.patch(self.rest(&format!("profiles?id=eq.{}", Self::enc(&uid)))).json(&body)).await?;
        Ok(())
    }

    pub async fn open_session(&self, game_id: &str) -> Result<i64, ApiError> {
        #[derive(Deserialize)]
        struct Row {
            id: i64,
        }
        let body = serde_json::json!({ "game_id": game_id, "started_at": chrono::Utc::now().to_rfc3339() });
        let req = self.http.post(self.rest("play_sessions?select=id")).header("Prefer", "return=representation").json(&body);
        let rows: Vec<Row> = self.send(req).await?.json().await.map_err(|_| ApiError::Server(200))?;
        rows.first().map(|r| r.id).ok_or(ApiError::Server(201))
    }

    pub async fn close_session(&self, id: i64) -> Result<(), ApiError> {
        let body = serde_json::json!({ "ended_at": chrono::Utc::now().to_rfc3339() });
        self.send(self.http.patch(self.rest(&format!("play_sessions?id=eq.{id}"))).json(&body)).await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::fake_jwt;

    fn session() -> Session {
        Session { access_token: fake_jwt("u1"), refresh_token: "rt".into(), expires_at: chrono::Utc::now().timestamp() + 3600, user_id: "u1".into() }
    }

    #[tokio::test]
    async fn a_retired_api_neither_calls_the_server_nor_refreshes() {
        let mut srv = mockito::Server::new_async().await;
        let call = srv.mock("POST", "/functions/v1/sync-games").expect(0).create_async().await;
        let refresh = srv.mock("POST", mockito::Matcher::Regex("^/auth/v1/token".into())).expect(0).create_async().await;
        let api = Api::new(&srv.url(), session());
        api.retire();
        assert_eq!(api.sync_games().await, Err(ApiError::Unauthorized));
        call.assert_async().await;
        refresh.assert_async().await;
    }

    #[tokio::test]
    async fn api_maps_409_game_details_private() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", "/functions/v1/sync-library").with_status(409).with_body(r#"{"error":"GAME_DETAILS_PRIVATE"}"#).create_async().await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.sync_library().await, Err(ApiError::GameDetailsPrivate));
    }

    #[tokio::test]
    async fn api_maps_409_not_verified() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", "/functions/v1/record-unlock").with_status(409).with_body(r#"{"error":"NOT_VERIFIED"}"#).create_async().await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.record_unlock(10, &["A".into()]).await, Err(ApiError::NotVerified));
    }

    #[tokio::test]
    async fn api_maps_network_error_to_offline() {
        let api = Api::new("http://127.0.0.1:1", session());
        assert_eq!(api.sync_games().await, Err(ApiError::Offline));
    }

    #[tokio::test]
    async fn api_maps_401_and_429() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", "/functions/v1/sync-games").with_status(401).create_async().await;
        srv.mock("POST", "/functions/v1/sync-library").with_status(429).create_async().await;
        srv.mock("POST", mockito::Matcher::Regex("^/auth/v1/token".into())).with_status(401).create_async().await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.sync_games().await, Err(ApiError::Unauthorized));
        assert_eq!(api.sync_library().await, Err(ApiError::RateLimited));
    }

    #[tokio::test]
    async fn a_401_forces_one_refresh_and_retries_with_the_new_token() {
        let mut srv = mockito::Server::new_async().await;
        let old = fake_jwt("u1");
        let new = fake_jwt("u1-new");
        srv.mock("POST", "/functions/v1/sync-games").match_header("authorization", format!("Bearer {old}").as_str()).with_status(401).create_async().await;
        srv.mock("POST", "/functions/v1/sync-games").match_header("authorization", format!("Bearer {new}").as_str())
            .with_status(200).with_body(r#"{"processed":1,"remaining":0,"rateLimited":false}"#).create_async().await;
        let refresh = srv.mock("POST", mockito::Matcher::Regex("^/auth/v1/token".into()))
            .with_status(200).with_body(format!(r#"{{"access_token":"{new}","refresh_token":"rt2","expires_in":3600}}"#)).create_async().await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.sync_games().await, Ok(SyncBatch { processed: 1, remaining: 0, rate_limited: false }));
        refresh.assert_async().await;
    }

    #[tokio::test]
    async fn a_401_after_refresh_is_unauthorized() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", "/functions/v1/sync-games").with_status(401).create_async().await;
        srv.mock("POST", mockito::Matcher::Regex("^/auth/v1/token".into())).with_status(400).create_async().await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.sync_games().await, Err(ApiError::Unauthorized));
    }

    #[tokio::test]
    async fn record_unlock_sends_token_and_parses_camel_case() {
        let mut srv = mockito::Server::new_async().await;
        let m = srv
            .mock("POST", "/functions/v1/record-unlock")
            .match_header("authorization", format!("Bearer {}", fake_jwt("u1")).as_str())
            .match_header("apikey", SUPABASE_ANON_KEY)
            .with_status(200)
            .with_body(r#"{"recorded":[{"apiName":"A","tier":"gold","points":150,"rarity":1}],"missing":["B"],"isPlatinum":false,"becamePlatinum":false,"platinumPoints":null,"totals":{"totalPoints":10,"achievementCount":2,"platinumCount":0}}"#)
            .create_async()
            .await;
        let api = Api::new(&srv.url(), session());
        let r = api.record_unlock(10, &["A".into(), "B".into()]).await.unwrap();
        m.assert_async().await;
        assert_eq!(r.recorded, vec![Recorded { api_name: "A".into(), tier: Tier::Gold, points: 150, rarity: Some(1.0) }]);
        assert_eq!(r.missing, vec!["B".to_string()]);
        assert_eq!(r.totals.achievement_count, 2);
    }

    #[tokio::test]
    async fn game_achievements_reads_past_the_1000_row_page() {
        let mut srv = mockito::Server::new_async().await;
        let row = |i: usize| format!(r#"{{"api_name":"A{i}","name":"N","description":"","icon_url":null,"global_percent":1.0}}"#);
        let first: Vec<String> = (0..1000).map(row).collect();
        srv.mock("GET", mockito::Matcher::Regex(r"^/rest/v1/achievements".into()))
            .match_header("range", "0-999")
            .with_body(format!("[{}]", first.join(",")))
            .create_async()
            .await;
        srv.mock("GET", mockito::Matcher::Regex(r"^/rest/v1/achievements".into()))
            .match_header("range", "1000-1999")
            .with_body(format!("[{}]", row(1000)))
            .create_async()
            .await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.game_achievements("steam:10").await.unwrap().len(), 1001);
    }

    #[tokio::test]
    async fn game_achievements_reads_rest_rows() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("GET", mockito::Matcher::Regex(r"^/rest/v1/achievements\?game_id=eq\.steam%3A10&select=.*".into()))
            .with_status(200)
            .with_body(r#"[{"api_name":"A","name":"Saf Rüya","description":"","icon_url":null,"global_percent":9.7}]"#)
            .create_async()
            .await;
        let api = Api::new(&srv.url(), session());
        let rows = api.game_achievements("steam:10").await.unwrap();
        assert_eq!(rows[0].name, "Saf Rüya");
        assert_eq!(rows[0].global_percent, Some(9.7));
    }

    #[tokio::test]
    async fn own_steam_id_reads_the_profile_row() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("GET", mockito::Matcher::Regex(r"^/rest/v1/profiles\?id=eq\.u1&select=steam_id".into()))
            .with_status(200)
            .with_body(r#"[{"steam_id":"76561198000000001"}]"#)
            .create_async()
            .await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.own_steam_id().await, Ok(76_561_198_000_000_001));
    }

    #[tokio::test]
    async fn open_session_returns_the_new_id() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", mockito::Matcher::Regex(r"^/rest/v1/play_sessions".into())).with_status(201).with_body(r#"[{"id":42}]"#).create_async().await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.open_session("steam:10").await, Ok(42));
    }
}
