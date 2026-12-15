//! Sistem tepsisi simgesi ve menüsü.

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Kupalık'ı aç", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;
    #[cfg(debug_assertions)]
    let demo = MenuItem::with_id(app, "demo", "Deneme bildirimleri (geliştirici)", true, None::<&str>)?;
    #[cfg(debug_assertions)]
    let menu = Menu::with_items(app, &[&open, &demo, &quit])?;
    #[cfg(not(debug_assertions))]
    let menu = Menu::with_items(app, &[&open, &quit])?;

    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("app icon"))
        .tooltip("Kupalık")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => crate::open_main(app),
            "quit" => app.exit(0),
            #[cfg(debug_assertions)]
            "demo" => crate::demo_toasts(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                crate::open_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}
