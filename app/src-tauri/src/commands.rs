//! Ana pencerenin Tauri komutları. Hata metinleri Türkçe; ağ işi `Api` üzerinden Rust'ta yapılır.

use crate::api::{Api, ApiError};
use crate::engine::Engine;
use crate::i18n::{self, Lang};
use crate::settings::{Settings, SettingsStore};
use crate::stats::Progress;
use crate::toast::ToastController;
use crate::toast_queue::ToastTier;
use crate::updater::UpdateState;
use crate::views::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};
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

/// `note`: karttaki not (boş olabilir); null kartı vitrinden kaldırır.
#[tauri::command]
pub async fn set_platinum_card(engine: State<'_, Arc<Engine>>, game_id: String, note: Option<String>) -> Res<()> {
    call!(engine, |a| a.set_platinum_card(&game_id, note.as_deref()))
}

#[tauri::command]
pub async fn set_achievement_note(engine: State<'_, Arc<Engine>>, game_id: String, api_name: String, note: String) -> Res<()> {
    call!(engine, |a| a.set_achievement_note(&game_id, &api_name, &note))
}

#[tauri::command]
pub async fn set_game_review(engine: State<'_, Arc<Engine>>, game_id: String, rating: Option<u8>, review: String) -> Res<()> {
    call!(engine, |a| a.set_game_review(&game_id, rating, &review))
}

#[tauri::command]
pub async fn get_room(engine: State<'_, Arc<Engine>>) -> Res<RoomData> {
    call!(engine, |a| a.room())
}

#[tauri::command]
pub async fn set_room_note(engine: State<'_, Arc<Engine>>, game_id: String, note: String) -> Res<()> {
    call!(engine, |a| a.set_room_note(&game_id, &note))
}

/// null: baş köşede en yeni platin durur.
#[tauri::command]
pub async fn set_room_hero(engine: State<'_, Arc<Engine>>, game_id: Option<String>) -> Res<()> {
    call!(engine, |a| a.set_room_hero(game_id.as_deref()))
}

#[tauri::command]
pub async fn upload_media(engine: State<'_, Arc<Engine>>, kind: MediaKind, bytes: Vec<u8>) -> Res<String> {
    call!(engine, |a| a.upload_media(kind, bytes))
}

#[tauri::command]
pub async fn remove_media(engine: State<'_, Arc<Engine>>, kind: MediaKind) -> Res<()> {
    call!(engine, |a| a.remove_media(kind))
}

/// Arama adresi burada kurulur; pencere yalnızca iki ad verir, dilediği adresi açtıramaz.
fn guide_url(game: &str, achievement: &str) -> String {
    let short = |s: &str| s.chars().take(120).collect::<String>();
    let q = format!("{} {} achievement guide", short(game), short(achievement));
    url::Url::parse_with_params("https://www.google.com/search", [("q", q)]).expect("sabit adres").into()
}

#[tauri::command]
pub fn open_guide(game: String, achievement: String) -> Res<()> {
    tauri_plugin_opener::open_url(guide_url(&game, &achievement), None::<&str>).map_err(|_| "Tarayıcı açılamadı.".into())
}

/// Windows'un dosya adında kabul etmediği işaretler çıkar; "Platin" başta olduğu için "CON." gibi ayrılmış adlar oluşmaz.
fn card_file_name(game: &str) -> String {
    let clean: String = game.chars().filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c)).take(80).collect();
    format!("{}.png", format!("{} {}", i18n::pick("Platin", "Platinum", "Platino"), clean.trim()).trim())
}

fn write_card(dir: &std::path::Path, game: &str, bytes: &[u8]) -> Res<std::path::PathBuf> {
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") || bytes.len() > 10 * 1024 * 1024 {
        return Err("Kart hazırlanamadı. Yeniden dene.".into());
    }
    let path = dir.join(card_file_name(game));
    std::fs::create_dir_all(dir).and_then(|_| std::fs::write(&path, bytes)).map_err(|_| "Kart kaydedilemedi.".to_string())?;
    Ok(path)
}

/// Platin kartını Resimler\Kupalık klasörüne yazar ve Gezgin'de gösterir. Aynı oyunun kartı yenisiyle değişir.
#[tauri::command]
pub async fn save_card(app: AppHandle, game: String, bytes: Vec<u8>) -> Res<()> {
    let dir = app.path().picture_dir().map_err(|_| "Resimler klasörü bulunamadı.".to_string())?.join("Kupalık");
    let path = write_card(&dir, &game, &bytes)?;
    let _ = tauri_plugin_opener::reveal_item_in_dir(path);
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    pub notifications: bool,
    pub sound: bool,
    pub volume: f32,
    pub autostart: bool,
    pub language: Lang,
}

#[tauri::command]
pub fn get_settings(app: AppHandle, store: State<'_, Arc<SettingsStore>>) -> SettingsView {
    let s = store.get();
    SettingsView {
        notifications: s.notifications,
        sound: s.sound,
        volume: s.volume,
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        language: s.language,
    }
}

/// Yerel ayarlar, dil ve "Windows ile başlat".
#[tauri::command]
pub async fn set_settings(app: AppHandle, engine: State<'_, Arc<Engine>>, store: State<'_, Arc<SettingsStore>>, toasts: State<'_, Arc<ToastController>>, view: SettingsView) -> Res<()> {
    // Önce olmayabilecek olan: hata dönerse hiçbir ayar değişmemiş olur.
    let al = app.autolaunch();
    let now = al.is_enabled().unwrap_or(false);
    if view.autostart != now {
        let r = if view.autostart { al.enable() } else { al.disable() };
        r.map_err(|_| "Windows ile başlatma ayarı değiştirilemedi.".to_string())?;
    }
    let s = store.set(Settings { notifications: view.notifications, sound: view.sound, volume: view.volume, language: view.language, ..store.get() }).map_err(|_| "Ayar kaydedilemedi.".to_string())?;
    toasts.apply(&s);
    if s.language != i18n::lang() {
        i18n::set_lang(s.language);
        crate::tray::relabel(&app);
        engine.language_changed().await;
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
    fn the_guide_search_carries_both_names_safely() {
        let u = url::Url::parse(&guide_url("Ratchet & Clank", "100% #1 mi?")).unwrap();
        assert_eq!(u.host_str(), Some("www.google.com"));
        assert_eq!(u.query_pairs().collect::<Vec<_>>(), [("q".into(), "Ratchet & Clank 100% #1 mi? achievement guide".into())]);
        assert!(guide_url(&"a".repeat(9000), "b").len() < 400);
    }

    #[test]
    fn a_card_is_saved_inside_its_folder_whatever_the_game_is_called() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("Kupalık");
        let png = b"\x89PNG\r\n\x1a\nveri";
        for (game, file) in [("Half-Life: Alyx", "Platin Half-Life Alyx.png"), ("..\\..\\x/y", "Platin ....xy.png"), ("???", "Platin.png"), ("CON.Game", "Platin CON.Game.png")] {
            let p = write_card(&dir, game, png).unwrap();
            assert_eq!(p.parent().unwrap(), dir);
            assert_eq!(p.file_name().unwrap().to_str().unwrap(), file);
            assert_eq!(std::fs::read(&p).unwrap(), png);
        }
        assert!(write_card(&dir, "Oyun", b"MZ").is_err(), "yalnızca PNG yazılır");
    }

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
