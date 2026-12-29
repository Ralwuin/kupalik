//! Sistem tepsisi simgesi ve menüsü.

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;

use crate::i18n::pick;

fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let open = MenuItem::with_id(app, "open", pick("Kupalık'ı aç", "Open Kupalık", "Abrir Kupalık"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", pick("Çıkış", "Quit", "Salir"), true, None::<&str>)?;
    #[cfg(debug_assertions)]
    let demo = MenuItem::with_id(app, "demo", "Deneme bildirimleri (geliştirici)", true, None::<&str>)?;
    #[cfg(debug_assertions)]
    return Menu::with_items(app, &[&open, &demo, &quit]);
    #[cfg(not(debug_assertions))]
    Menu::with_items(app, &[&open, &quit])
}

/// Dil değişince menü yeni dilde kurulur.
pub fn relabel(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id("main"), menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}

pub fn install(app: &AppHandle) -> tauri::Result<()> {
    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("app icon"))
        .tooltip("Kupalık")
        .menu(&menu(app)?)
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
