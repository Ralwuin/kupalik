//! Kupalık: arka planda çalışan Steam başarım uygulaması.

pub mod api;
pub mod auth;
pub mod config;
pub mod debounce;
pub mod detect;
pub mod kv;
pub mod pending;
pub mod scoring;
pub mod stats;
pub mod steam_locator;
mod tray;
pub mod util;
pub mod watcher;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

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
        .inner_size(1100.0, 720.0)
        .min_inner_size(900.0, 640.0)
        .center()
        .build();
    if let Err(e) = built {
        eprintln!("ana pencere açılamadı: {e}");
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
        .setup(|app| {
            tray::install(app.handle())?;
            let hidden = std::env::args().any(|a| a == "--hidden");
            if !hidden {
                open_main(app.handle());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Kupalık başlatılamadı")
        .run(|_app, event| {
            // Son pencere kapansa da uygulama tepside çalışmaya devam eder; yalnızca "Çıkış" kapatır.
            if let tauri::RunEvent::ExitRequested { code: None, api, .. } = event {
                api.prevent_exit();
            }
        });
}
