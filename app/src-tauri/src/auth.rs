//! Steam ile giriş (Faz 1 `scripts/dev-login.ts` akışının aynısı), oturum yenileme ve
//! yenileme tokenının Windows Kimlik Bilgisi Yöneticisi'nde saklanması. Diskte düz metin token yok.

use crate::i18n::pick;
use crate::config::{SUPABASE_ANON_KEY, SUPABASE_URL};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::time::Duration;

/// Testler ayrı bir kasa girdisi kullanır: gerçek oturumun üzerine asla yazmazlar.
const KEYRING_SERVICE: &str = if cfg!(test) { "kupalik-test" } else { "kupalik" };
const KEYRING_USER: &str = "session";
pub const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);
pub const REFRESH_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Session {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
    pub user_id: String,
}

#[derive(Debug, PartialEq)]
pub enum AuthError {
    /// Steam/sunucunun döndürdüğü hata kodu ve Türkçe açıklaması.
    Login { code: String, message: String },
    Malformed,
    Timeout,
    Network(String),
    Keyring(String),
}

/// Sunucu hata kodlarının kullanıcıya gösterilecek Türkçe karşılığı.
pub fn error_message(code: &str) -> String {
    match code {
        "NOT_STEAM" | "INVALID" | "UNSIGNED" | "BAD_CLAIMED_ID" => "Steam girişi doğrulanamadı. Lütfen yeniden dene.",
        "STALE" => "Giriş bağlantısının süresi doldu. Lütfen yeniden giriş yap.",
        "REPLAY" => "Bu giriş bağlantısı zaten kullanılmış. Lütfen yeniden giriş yap.",
        "BAD_RETURN_TO" => "Giriş geri dönüş adresi geçersiz. Lütfen yeniden dene.",
        "REFRESH" => "Oturumun süresi doldu. Lütfen yeniden giriş yap.",
        _ => "Sunucuda bir sorun oluştu. Biraz sonra yeniden dene.",
    }
    .to_string()
}

/// JWT'nin `sub` alanı (kullanıcı kimliği).
pub fn jwt_subject(token: &str) -> Option<String> {
    let payload = token.split('.').nth(1)?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?;
    let v: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    v.get("sub")?.as_str().map(str::to_string)
}

/// Geri dönüş adresinin `#` kısmı: `access_token=..&refresh_token=..&expires_at=..` ya da `error=KOD`.
pub fn parse_fragment(f: &str) -> Result<Session, AuthError> {
    let params: std::collections::HashMap<String, String> = url::form_urlencoded::parse(f.trim_start_matches('#').as_bytes()).into_owned().collect();
    if let Some(code) = params.get("error") {
        return Err(AuthError::Login { code: code.clone(), message: error_message(code) });
    }
    let (Some(at), Some(rt), Some(exp)) = (params.get("access_token"), params.get("refresh_token"), params.get("expires_at")) else {
        return Err(AuthError::Malformed);
    };
    let expires_at = exp.parse().map_err(|_| AuthError::Malformed)?;
    let user_id = jwt_subject(at).ok_or(AuthError::Malformed)?;
    Ok(Session { access_token: at.clone(), refresh_token: rt.clone(), expires_at, user_id })
}

/// Kasaya yazma ve silme sırayla yapılır.
static VAULT: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Yenilenen tokenı yalnızca oturum hâlâ geçerliyse saklar; kontrol ile yazma arasına yeni bir giriş giremez.
pub fn store_refresh_token_if(token: &str, active: impl Fn() -> bool) -> bool {
    let _v = VAULT.lock().unwrap_or_else(|e| e.into_inner());
    if !active() {
        return false;
    }
    let _ = write_token(token);
    true
}

pub fn store_refresh_token(token: &str) -> Result<(), AuthError> {
    let _v = VAULT.lock().unwrap_or_else(|e| e.into_inner());
    write_token(token)
}

fn write_token(token: &str) -> Result<(), AuthError> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .and_then(|e| e.set_password(token))
        .map_err(|e| AuthError::Keyring(e.to_string()))
}

pub fn load_refresh_token() -> Option<String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()?.get_password().ok()
}

pub fn clear() {
    let _v = VAULT.lock().unwrap_or_else(|e| e.into_inner());
    if let Ok(e) = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER) {
        let _ = e.delete_credential();
    }
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: String,
    expires_at: Option<i64>,
    expires_in: Option<i64>,
}

/// Yenileme tokenıyla yeni oturum (`base` testte değiştirilebilir).
pub async fn refresh_at(base: &str, refresh_token: &str) -> Result<Session, AuthError> {
    let http = reqwest::Client::builder().timeout(REFRESH_TIMEOUT).build().map_err(|e| AuthError::Network(e.to_string()))?;
    let res = http
        .post(format!("{base}/auth/v1/token?grant_type=refresh_token"))
        .header("apikey", SUPABASE_ANON_KEY)
        .json(&serde_json::json!({ "refresh_token": refresh_token }))
        .send()
        .await
        .map_err(|e| AuthError::Network(e.to_string()))?;
    // Yalnızca 400/401 (geçersiz/iptal edilmiş token) oturumu bitirir; sunucu hatası ya da ara sayfa (captive portal)
    // geçici sayılır ve kullanıcının oturumu silinmez.
    match res.status().as_u16() {
        200..=299 => {}
        400 | 401 => return Err(AuthError::Login { code: "REFRESH".into(), message: error_message("REFRESH") }),
        s => return Err(AuthError::Network(format!("HTTP {s}"))),
    }
    let t: TokenResponse = res.json().await.map_err(|e| AuthError::Network(e.to_string()))?;
    let user_id = jwt_subject(&t.access_token).ok_or(AuthError::Malformed)?;
    let expires_at = t.expires_at.unwrap_or_else(|| chrono::Utc::now().timestamp() + t.expires_in.unwrap_or(3600));
    Ok(Session { access_token: t.access_token, refresh_token: t.refresh_token, expires_at, user_id })
}

/// Sunucudaki yalnızca bu oturumu kapatır (`scope=local`: başka bilgisayarlardaki oturumlar açık kalır). Hata sessizce yutulur: çıkış yerelde her durumda tamamlanır.
pub async fn logout_at(base: &str, access_token: &str) {
    let Ok(http) = reqwest::Client::builder().timeout(REFRESH_TIMEOUT).build() else { return };
    let _ = http
        .post(format!("{base}/auth/v1/logout?scope=local"))
        .header("apikey", SUPABASE_ANON_KEY)
        .bearer_auth(access_token)
        .send()
        .await;
}

pub async fn logout(access_token: &str) {
    logout_at(SUPABASE_URL, access_token).await
}

pub async fn refresh(refresh_token: &str) -> Result<Session, AuthError> {
    refresh_at(SUPABASE_URL, refresh_token).await
}

const CALLBACK_PAGE: &str = r#"<!doctype html><meta charset="utf-8"><title>Kupalık</title>
<body style="font-family:system-ui;background:#0b0d10;color:#eceef1;display:grid;place-items:center;height:100vh;margin:0">
<p id="m">@WAIT</p>
<script>
  const f = location.hash.slice(1);
  const s = new URLSearchParams(location.search).get('s') || '';
  history.replaceState(null, '', location.pathname);
  fetch('/token', { method: 'POST', body: f + '&state=' + encodeURIComponent(s) }).then(() => {
    document.getElementById('m').textContent = f.startsWith('error=') ? '@FAIL' : '@DONE';
  });
</script></body>"#;

fn callback_page() -> String {
    CALLBACK_PAGE
        .replace("@WAIT", pick("Giriş tamamlanıyor…", "Signing you in…", "Iniciando sesión…"))
        .replace("@FAIL", pick("Giriş başarısız. Kupalık penceresine dönebilirsin.", "Sign-in failed. You can go back to the Kupalık window.", "No se pudo iniciar sesión. Puedes volver a la ventana de Kupalık."))
        .replace("@DONE", pick("Giriş tamam, bu sekmeyi kapatabilirsin.", "You are signed in. You can close this tab.", "Sesión iniciada. Ya puedes cerrar esta pestaña."))
}

pub const MAX_TOKEN_BODY: usize = 8 * 1024;

/// Yerel geri dönüş sunucusuna gelen POST'u denetler: yalnızca kendi sayfamızdan (Origin) ve bu girişe özel
/// rastgele `state` ile gelen gövde kabul edilir; döner: `#` parçası (state hariç).
pub fn check_token_post(origin: Option<&str>, port: u16, expected_state: &str, body: &str) -> Option<String> {
    if body.len() > MAX_TOKEN_BODY || origin? != format!("http://127.0.0.1:{port}") {
        return None;
    }
    let mut state_ok = false;
    let rest: Vec<(String, String)> = url::form_urlencoded::parse(body.as_bytes())
        .into_owned()
        .filter(|(k, v)| {
            if k == "state" {
                state_ok = !expected_state.is_empty() && v == expected_state;
                false
            } else {
                true
            }
        })
        .collect();
    if !state_ok {
        return None;
    }
    Some(url::form_urlencoded::Serializer::new(String::new()).extend_pairs(rest).finish())
}

/// Tarayıcıda Steam girişini açar, yerel geri dönüşü bekler (en fazla 5 dk) ve oturumu döner.
pub fn login_via_browser(open_url: impl FnOnce(&str)) -> Result<Session, AuthError> {
    let server = tiny_http::Server::http("127.0.0.1:0").map_err(|e| AuthError::Network(e.to_string()))?;
    let port = server.server_addr().to_ip().map(|a| a.port()).ok_or(AuthError::Malformed)?;
    // Bu girişe özel rastgele değer: başka bir sitenin yerel sunucuya sahte oturum göndermesine karşı.
    let state = uuid::Uuid::new_v4().simple().to_string();
    let next = format!("http://127.0.0.1:{port}/callback?s={state}");
    let login = format!("{SUPABASE_URL}/functions/v1/steam-login?next={}", url::form_urlencoded::byte_serialize(next.as_bytes()).collect::<String>());
    open_url(&login);

    let deadline = std::time::Instant::now() + LOGIN_TIMEOUT;
    loop {
        let left = deadline.saturating_duration_since(std::time::Instant::now());
        if left.is_zero() {
            return Err(AuthError::Timeout);
        }
        let Ok(Some(mut req)) = server.recv_timeout(left) else { return Err(AuthError::Timeout) };
        let path = req.url().split('?').next().unwrap_or("").to_string();
        match (req.method(), path.as_str()) {
            (tiny_http::Method::Get, "/callback") => {
                let header = tiny_http::Header::from_bytes("Content-Type", "text/html; charset=utf-8").expect("başlık");
                let _ = req.respond(tiny_http::Response::from_string(callback_page()).with_header(header));
            }
            (tiny_http::Method::Post, "/token") => {
                let origin = req.headers().iter().find(|h| h.field.equiv("Origin")).map(|h| h.value.as_str().to_string());
                let mut body = String::new();
                let _ = std::io::Read::read_to_string(&mut std::io::Read::take(req.as_reader(), MAX_TOKEN_BODY as u64 + 1), &mut body);
                match check_token_post(origin.as_deref(), port, &state, &body) {
                    Some(fragment) => {
                        let _ = req.respond(tiny_http::Response::empty(204));
                        return parse_fragment(&fragment);
                    }
                    // Sahte ya da bozuk istek: girişi bozmadan beklemeye devam.
                    None => {
                        let _ = req.respond(tiny_http::Response::empty(400));
                    }
                }
            }
            _ => {
                let _ = req.respond(tiny_http::Response::empty(404));
            }
        }
    }
}

#[cfg(test)]
pub(crate) fn fake_jwt(sub: &str) -> String {
    let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(format!(r#"{{"sub":"{sub}","role":"authenticated"}}"#));
    format!("eyJhbGciOiJIUzI1NiJ9.{payload}.c2ln")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn logout_revokes_the_session_on_the_server() {
        let mut srv = mockito::Server::new_async().await;
        let m = srv.mock("POST", "/auth/v1/logout?scope=local").match_header("authorization", "Bearer AT").with_status(204).create_async().await;
        logout_at(&srv.url(), "AT").await;
        m.assert_async().await;
    }

    #[test]
    fn parse_fragment_reads_tokens_and_expiry() {
        let at = fake_jwt("user-1");
        let s = parse_fragment(&format!("access_token={at}&refresh_token=rt&expires_at=1800000000")).unwrap();
        assert_eq!(s, Session { access_token: at, refresh_token: "rt".into(), expires_at: 1_800_000_000, user_id: "user-1".into() });
    }

    #[test]
    fn parse_fragment_maps_error_codes_to_turkish_messages() {
        for code in ["NOT_STEAM", "STALE", "REPLAY", "SERVER"] {
            match parse_fragment(&format!("error={code}")) {
                Err(AuthError::Login { code: c, message }) => {
                    assert_eq!(c, code);
                    assert!(!message.is_empty() && message != code, "{code} için Türkçe açıklama yok");
                }
                other => panic!("beklenmeyen: {other:?}"),
            }
        }
    }

    #[test]
    fn parse_fragment_rejects_missing_tokens() {
        assert_eq!(parse_fragment("access_token=x"), Err(AuthError::Malformed));
        assert_eq!(parse_fragment(""), Err(AuthError::Malformed));
    }

    #[test]
    fn token_post_requires_our_origin_and_state() {
        let body = "access_token=a&refresh_token=b&expires_at=1&state=xyz";
        assert_eq!(check_token_post(Some("http://127.0.0.1:5555"), 5555, "xyz", body).as_deref(), Some("access_token=a&refresh_token=b&expires_at=1"));
        assert_eq!(check_token_post(Some("https://evil.example"), 5555, "xyz", body), None);
        assert_eq!(check_token_post(None, 5555, "xyz", body), None);
        assert_eq!(check_token_post(Some("http://127.0.0.1:5556"), 5555, "xyz", body), None);
        assert_eq!(check_token_post(Some("http://127.0.0.1:5555"), 5555, "xyz", "access_token=a&state=nope"), None);
        assert_eq!(check_token_post(Some("http://127.0.0.1:5555"), 5555, "xyz", "access_token=a"), None);
    }

    #[test]
    fn token_post_keeps_error_fragments() {
        assert_eq!(check_token_post(Some("http://127.0.0.1:5555"), 5555, "s1", "error=STALE&state=s1").as_deref(), Some("error=STALE"));
    }

    #[test]
    fn token_post_rejects_huge_bodies() {
        let big = format!("state=s1&x={}", "a".repeat(MAX_TOKEN_BODY));
        assert_eq!(check_token_post(Some("http://127.0.0.1:5555"), 5555, "s1", &big), None);
    }

    #[tokio::test]
    async fn refresh_server_error_is_network_not_logout() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", mockito::Matcher::Regex("^/auth/v1/token".into())).with_status(503).create_async().await;
        assert!(matches!(refresh_at(&srv.url(), "rt").await, Err(AuthError::Network(_))));
    }

    #[tokio::test]
    async fn refresh_invalid_grant_is_logout() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", mockito::Matcher::Regex("^/auth/v1/token".into())).with_status(400).with_body(r#"{"error":"invalid_grant"}"#).create_async().await;
        assert!(matches!(refresh_at(&srv.url(), "rt").await, Err(AuthError::Login { .. })));
    }

    #[test]
    fn tests_never_touch_the_real_saved_session() {
        // Testler (ör. 401 sonrası yenileme) gerçek Windows kimlik kasasındaki oturumun üzerine yazmamalı.
        assert_ne!(KEYRING_SERVICE, "kupalik");
    }

    #[test]
    fn jwt_subject_reads_sub() {
        assert_eq!(jwt_subject(&fake_jwt("abc")), Some("abc".into()));
        assert_eq!(jwt_subject("not-a-jwt"), None);
    }
}
