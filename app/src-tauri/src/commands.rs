//! Ana pencerenin Tauri komutları. Hata metinleri Türkçe; ağ işi `Api` üzerinden Rust'ta yapılır.

use crate::api::{Api, ApiError};
use crate::engine::Engine;
use crate::settings::{Settings, SettingsStore};
use crate::stats::Progress;
use crate::toast::ToastController;
use crate::toast_queue::ToastTier;
use crate::updater::UpdateState;
use crate::views::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;

pub const SIGNED_OUT: &str = "Önce Steam ile giriş yap.";

pub fn err_text(e: &ApiError) -> String {
    match e {
        ApiError::Offline => "İnternet bağlantısı yok. Bağlantı gelince yeniden dene.".into(),
        ApiError::Unauthorized => "Oturumun sona erdi. Steam ile yeniden giriş yap.".into(),
        ApiError::RateLimited => "Çok sık istek gönderildi. Biraz sonra yeniden dene.".into(),
        ApiError::TooLarge => "Görsel en fazla 5 MB olabilir.".into(),
        ApiError::Rejected(m) => m.clone(),
        ApiError::Invalid(_) => "İstek kabul edilmedi. Biraz sonra yeniden dene.".into(),
        ApiError::GameDetailsPrivate => "Steam'de «Oyun ayrıntıları» gizli. Herkese açık yapınca yeniden dene.".into(),
        _ => "Sunucuya ulaşılamadı. Biraz sonra yeniden dene.".into(),
    }
}

type Res<T> = Result<T, String>;

async fn api(engine: &Arc<Engine>) -> Res<Arc<Api>> {
    engine.api().await.ok_or_else(|| SIGNED_OUT.to_string())
}

/// Hata metni; bu isteğin oturumu kalıcı olarak geçersizse motor da "giriş yapılmamış" durumuna geçer.
async fn fail(engine: &Arc<Engine>, api: &Api, e: ApiError) -> String {
    if e == ApiError::Unauthorized {
        engine.session_lost_for(api).await;
    }
    err_text(&e)
}

macro_rules! call {
    ($engine:expr, |$api:ident| $body:expr) => {{
        let engine: Arc<Engine> = $engine.inner().clone();
        let $api = api(&engine).await?;
        match $body.await {
            Ok(v) => Ok(v),
            Err(e) => Err(fail(&engine, &$api, e).await),
        }
    }};
}

#[tauri::command]
pub async fn get_profile(engine: State<'_, Arc<Engine>>) -> Res<ProfileView> {
    call!(engine, |a| a.profile_view())
}

#[tauri::command]
pub async fn get_timeline(engine: State<'_, Arc<Engine>>, tz: String) -> Res<Vec<MonthCount>> {
    call!(engine, |a| a.timeline(&tz))
}

#[tauri::command]
pub async fn get_extras(engine: State<'_, Arc<Engine>>, tz: String) -> Res<Extras> {
    call!(engine, |a| a.extras(&tz))
}

#[tauri::command]
pub async fn get_games(engine: State<'_, Arc<Engine>>) -> Res<Vec<GameRow>> {
    call!(engine, |a| a.games_list())
}

#[tauri::command]
pub async fn get_game(engine: State<'_, Arc<Engine>>, game_id: String) -> Res<GameDetail> {
    call!(engine, |a| a.game_detail(&game_id))
}

#[tauri::command]
pub async fn get_progress(engine: State<'_, Arc<Engine>>, game_id: String) -> Res<Option<HashMap<String, Progress>>> {
    Ok(engine.progress(&game_id))
}

#[tauri::command]
pub async fn set_game_hidden(engine: State<'_, Arc<Engine>>, game_id: String, hidden: bool) -> Res<()> {
    let me = engine.inner().clone();
    call!(engine, |a| me.set_game_hidden(&a, &game_id, hidden))
}

#[tauri::command]
pub async fn search_unlocked(engine: State<'_, Arc<Engine>>, query: String) -> Res<Vec<AchCard>> {
    call!(engine, |a| a.search_unlocked(&query, 30))
}

#[tauri::command]
pub async fn save_profile(engine: State<'_, Arc<Engine>>, edit: ProfileEdit) -> Res<()> {
    call!(engine, |a| a.update_profile(&edit))
}

#[tauri::command]
pub async fn upload_media(engine: State<'_, Arc<Engine>>, kind: MediaKind, bytes: Vec<u8>) -> Res<String> {
    call!(engine, |a| a.upload_media(kind, bytes))
}

#[tauri::command]
pub async fn remove_media(engine: State<'_, Arc<Engine>>, kind: MediaKind) -> Res<()> {
    call!(engine, |a| a.remove_media(kind))
}

#[tauri::command]
pub async fn set_leaderboard_visible(engine: State<'_, Arc<Engine>>, visible: bool) -> Res<()> {
    call!(engine, |a| a.set_leaderboard_visible(visible))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    pub notifications: bool,
    pub sound: bool,
    pub volume: f32,
    pub autostart: bool,
    /// Giriş yapılmamışsa ya da okunamadıysa null.
    pub show_in_leaderboard: Option<bool>,
}

#[tauri::command]
pub async fn get_settings(app: AppHandle, engine: State<'_, Arc<Engine>>, store: State<'_, Arc<SettingsStore>>) -> Res<SettingsView> {
    let s = store.get();
    let show_in_leaderboard = match engine.api().await {
        Some(a) => a.leaderboard_visible().await.ok(),
        None => None,
    };
    Ok(SettingsView {
        notifications: s.notifications,
        sound: s.sound,
        volume: s.volume,
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        show_in_leaderboard,
    })
}

/// Yerel ayarlar ve "Windows ile başlat". Sıralama görünürlüğü ayrı komutla (`set_leaderboard_visible`).
#[tauri::command]
pub fn set_settings(app: AppHandle, store: State<'_, Arc<SettingsStore>>, toasts: State<'_, Arc<ToastController>>, view: SettingsView) -> Res<()> {
    let s = store.set(Settings { notifications: view.notifications, sound: view.sound, volume: view.volume, ..store.get() }).map_err(|_| "Ayar kaydedilemedi.".to_string())?;
    toasts.apply(&s);
    let al = app.autolaunch();
    let now = al.is_enabled().unwrap_or(false);
    if view.autostart != now {
        let r = if view.autostart { al.enable() } else { al.disable() };
        r.map_err(|_| "Windows ile başlatma ayarı değiştirilemedi.".to_string())?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub update: UpdateState,
}

#[tauri::command]
pub fn get_app_info(app: AppHandle) -> AppInfo {
    AppInfo { version: app.package_info().version.to_string(), update: crate::updater::state() }
}

#[tauri::command]
pub async fn sign_out(engine: State<'_, Arc<Engine>>) -> Res<()> {
    engine.inner().clone().sign_out().await;
    Ok(())
}

#[tauri::command]
pub async fn unsent_count(engine: State<'_, Arc<Engine>>) -> Res<usize> {
    Ok(engine.unsent_count().await)
}

#[tauri::command]
pub fn preview_sound(toasts: State<'_, Arc<ToastController>>, tier: ToastTier) {
    crate::sound::play(tier, *toasts.volume.lock().expect("ses"));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_text_for_signed_out_is_turkish() {
        assert_eq!(SIGNED_OUT, "Önce Steam ile giriş yap.");
        assert!(err_text(&ApiError::Offline).contains("İnternet"));
        assert!(err_text(&ApiError::Unauthorized).contains("yeniden giriş"));
        assert!(err_text(&ApiError::TooLarge).contains("5 MB"));
        assert_eq!(err_text(&ApiError::Rejected("Vitrine yalnızca açtığın başarımları ekleyebilirsin.".into())), "Vitrine yalnızca açtığın başarımları ekleyebilirsin.");
        assert!(!err_text(&ApiError::Invalid("invalid input syntax for type uuid".into())).contains("invalid"), "ham İngilizce sunucu mesajı gösterilmez");
        assert!(err_text(&ApiError::Server(500)).contains("Sunucu"));
    }
}
