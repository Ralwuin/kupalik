//! Kupalık: arka planda çalışan Steam başarım uygulaması.

pub mod api;
pub mod commands;
pub mod auth;
pub mod config;
pub mod debounce;
pub mod detect;
pub mod engine;
pub mod engine_logic;
pub mod fullscreen;
pub mod game_window;
pub mod i18n;
pub mod kv;
pub mod pending;
pub mod presence;
pub mod queries;
pub mod scoring;
pub mod settings;
pub mod sound;
pub mod stats;
pub mod steam_locator;
pub mod toast;
pub mod toast_queue;
mod tray;
pub mod updater;
pub mod util;
pub mod views;
pub mod watcher;

use std::sync::Arc;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use toast::ToastController;
use toast_queue::{ToastKind, ToastPayload, ToastTier};

/// Ana pencereyi açar ya da öne getirir. Pencere yapılandırmada yoktur: istek üzerine oluşturulur,
/// kapanınca yok edilir (web görünümü süreçleri de kapanır; bellek hedefi için).
pub fn open_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html#main".into()))
        .title("Kupalık")
        // Arayüz ilk çizimde doğru dilde açılsın.
        .initialization_script(format!("window.__KUPALIK_LANG__='{}'", i18n::lang().code()))
        .decorations(false)
        .inner_size(1100.0, 720.0)
        .min_inner_size(900.0, 640.0)
        .center()
        .build();
    if let Err(e) = built {
        eprintln!("ana pencere açılamadı: {e}");
    }
}

/// Geliştirici menüsü: dört kupa seviyesi, seviye atlama ve özete katılan başarımlar.
#[cfg(debug_assertions)]
pub fn demo_toasts(app: &AppHandle) {
    let ctl = app.state::<Arc<ToastController>>();
    let icon = |app: u32, hash: &str| Some(format!("https://shared.akamai.steamstatic.com/community_assets/images/apps/{app}/{hash}.jpg"));
    let mk = |tier: Option<ToastTier>, title: &str, desc: &str, game: &str, pct: Option<f64>, pts: Option<u32>, ic: Option<String>| ToastPayload {
        kind: ToastKind::Unlock, app_id: 1, tier, title: title.into(), description: desc.into(), icon_url: ic,
        game_name: game.into(), percent: pct, points: pts, level_up: None, extra_count: None, tiers: Vec::new(), rung: false,
    };
    ctl.push(mk(Some(ToastTier::Bronze), "Deli Kurt", "1. Bölüm'ü tamamla.", "Path of Exile 2", Some(20.5), Some(33), icon(2694490, "f4869303d8dadc2425844b54ed9609da35df18cf")));
    ctl.push(mk(Some(ToastTier::Silver), "Hazine Avcısı", "50 nadir sandık aç.", "Path of Exile 2", Some(10.9), Some(45), icon(2694490, "3262dc7b924e408c631d5da2613cf0f1279902fd")));
    let mut gold = mk(Some(ToastTier::Gold), "Saksı Değilim Ben", "Saksıyla bir rakibi alt et", "THE FINALS", Some(0.5), Some(212), icon(2073850, "2a061aee264f7e12833b27c47284ec8c5ec33c0b"));
    gold.level_up = Some(144);
    ctl.push(gold);
    let mut plat = mk(Some(ToastTier::Platinum), "ELDEN RING", "42/42 başarım", "ELDEN RING", Some(4.1), Some(374), None);
    plat.kind = ToastKind::Platinum;
    plat.app_id = 1245620;
    ctl.push(plat);
    ctl.push(ToastPayload::session(1245620, "ELDEN RING", Some(160), 3, Some(5)).expect("özet"));
    for t in [ToastTier::Gold, ToastTier::Silver, ToastTier::Bronze, ToastTier::Bronze] {
        ctl.push(mk(Some(t), "Özete katılan", "", "", None, None, None));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| open_main(app)))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            engine::start_login,
            engine::get_status,
            engine::retry_setup,
            commands::get_profile,
            commands::get_timeline,
            commands::get_extras,
            commands::get_games,
            commands::set_game_hidden,
            commands::get_game,
            commands::get_progress,
            commands::search_unlocked,
            commands::save_profile,
            commands::upload_media,
            commands::remove_media,
            commands::open_guide,
            commands::save_card,
            commands::set_platinum_card,
            commands::set_achievement_note,
            commands::set_game_review,
            commands::get_room,
            commands::set_room_note,
            commands::set_room_hero,
            commands::get_settings,
            commands::set_settings,
            commands::get_app_info,
            commands::sign_out,
            commands::unsent_count,
            commands::preview_sound
        ])
        .setup(|app| {
            let ctl = toast::spawn(app.handle().clone());
            let data_dir = app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("kupalik"));
            let store = std::sync::Arc::new(settings::SettingsStore::open(data_dir.join("settings.json")));
            ctl.apply(&store.get());
            i18n::set_lang(store.get().language);
            // "Windows ile başlat" ilk açılışta bir kez açılır; kullanıcı kapatırsa öyle kalır. Açıksa kayıt bu exe'nin
            // yoluyla yenilenir. Geliştirme derlemesi kayıt defterine hiç yazmaz.
            {
                use tauri_plugin_autostart::ManagerExt;
                let al = app.autolaunch();
                let enabled = al.is_enabled().unwrap_or(false);
                match settings::autostart_action(cfg!(debug_assertions), store.get().autostart_initialized, enabled) {
                    settings::AutostartAction::EnableFirstTime => {
                        if al.enable().is_ok() {
                            let _ = store.set(settings::Settings { autostart_initialized: true, ..store.get() });
                        }
                    }
                    settings::AutostartAction::Refresh => {
                        let _ = al.enable();
                    }
                    settings::AutostartAction::Nothing => {}
                }
            }
            app.manage(store);
            app.manage(ctl);
            let engine = engine::Engine::new(app.handle().clone());
            app.manage(engine.clone());
            tauri::async_runtime::spawn(engine.boot());
            #[cfg(not(debug_assertions))]
            updater::spawn(app.handle().clone());
            tray::install(app.handle())?;
            #[cfg(debug_assertions)]
            if std::env::var("KUPALIK_DEMO").is_ok() {
                let h = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(4));
                    demo_toasts(&h);
                });
            }
            let hidden = std::env::args().any(|a| a == "--hidden");
            if !hidden {
                open_main(app.handle());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Kupalık başlatılamadı")
        .run(|app, event| match event {
            // Son pencere kapansa da uygulama tepside çalışmaya devam eder; yalnızca "Çıkış" kapatır.
            tauri::RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            // Gerçek çıkış: "şu an oyunda" ve açık oyun oturumu sunucuda temizlenir (en fazla 3 sn beklenir).
            tauri::RunEvent::Exit => {
                let engine = app.state::<std::sync::Arc<engine::Engine>>().inner().clone();
                tauri::async_runtime::block_on(async move {
                    let _ = tokio::time::timeout(std::time::Duration::from_secs(3), engine.shutdown()).await;
                });
            }
            _ => {}
        });
}
