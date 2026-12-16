//! Bildirim penceresi: kuyruktan sıradaki kutucuğu alır, ekranın alt ortasına yerleştirir, 5 sn gösterir.
//! Ses `push` anında çalar (tam ekranda da); görsel kutucuk tam ekrandan çıkılınca gösterilir.

use crate::fullscreen::is_exclusive_fullscreen;
use crate::sound;
use crate::toast_queue::{ToastPayload, ToastQueue};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};

pub const SHOW_FOR: Duration = Duration::from_secs(5);
/// Kutucuğun giriş/çıkış animasyonu için pencerenin açık kaldığı ek süre.
const ANIM: Duration = Duration::from_millis(450);
const BOTTOM_MARGIN: f64 = 72.0;

pub struct ToastController {
    queue: Mutex<ToastQueue>,
    pub volume: Mutex<f32>,
    pub sound_on: Mutex<bool>,
}

impl ToastController {
    pub fn push(&self, p: ToastPayload) {
        let tier = p.tier;
        let own_toast = self.queue.lock().expect("kuyruk").push(p);
        // Ses yalnızca kendi kutucuğu olan bildirimler için (özete katılanlar sessiz).
        if own_toast && *self.sound_on.lock().expect("ses") {
            if let Some(t) = tier {
                sound::play(t, *self.volume.lock().expect("ses"));
            }
        }
    }

    pub fn attach_level_up(&self, level: u32) {
        self.queue.lock().expect("kuyruk").attach_level_up(level);
    }
}

fn place_bottom_center(app: &AppHandle) {
    let Some(w) = app.get_webview_window("toast") else { return };
    let Ok(Some(mon)) = w.primary_monitor() else { return };
    let area = mon.work_area();
    let Ok(size) = w.outer_size() else { return };
    let margin = (BOTTOM_MARGIN * mon.scale_factor()) as i32;
    let x = area.position.x + (area.size.width as i32 - size.width as i32) / 2;
    let y = area.position.y + area.size.height as i32 - size.height as i32 - margin;
    let _ = w.set_position(PhysicalPosition::new(x, y));
}

/// Bildirim döngüsünü başlatır; denetleyiciyi uygulama durumuna da koyar.
pub fn spawn(app: AppHandle) -> Arc<ToastController> {
    let ctl = Arc::new(ToastController { queue: Mutex::new(ToastQueue::new()), volume: Mutex::new(0.8), sound_on: Mutex::new(true) });
    if let Some(w) = app.get_webview_window("toast") {
        let _ = w.set_ignore_cursor_events(true);
    }
    let c = ctl.clone();
    std::thread::spawn(move || loop {
        let next = c.queue.lock().expect("kuyruk").next(is_exclusive_fullscreen());
        let Some(p) = next else {
            std::thread::sleep(Duration::from_millis(200));
            continue;
        };
        place_bottom_center(&app);
        let Some(w) = app.get_webview_window("toast") else { continue };
        let _ = w.show();
        let _ = app.emit_to("toast", "toast:show", &p);
        std::thread::sleep(SHOW_FOR);
        let _ = app.emit_to("toast", "toast:hide", ());
        std::thread::sleep(ANIM);
        let _ = w.hide();
    });
    ctl
}
