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
    /// Kapalıysa hiçbir bildirim kutucuğu ve ses yok.
    pub notifications_on: Mutex<bool>,
}

impl ToastController {
    pub fn new() -> Self {
        Self { queue: Mutex::new(ToastQueue::new()), volume: Mutex::new(0.7), sound_on: Mutex::new(true), notifications_on: Mutex::new(true) }
    }

    /// Kuyrukta bekleyen kutucuk sayısı.
    pub fn queue_len(&self) -> usize {
        self.queue.lock().expect("kuyruk").len()
    }

    /// Ayarlardan gelen değerleri uygular.
    pub fn apply(&self, s: &crate::settings::Settings) {
        *self.notifications_on.lock().expect("ayar") = s.notifications;
        *self.sound_on.lock().expect("ayar") = s.sound;
        *self.volume.lock().expect("ayar") = s.volume;
        if !s.notifications {
            self.queue.lock().expect("kuyruk").clear();
        }
    }

    pub fn push(&self, p: ToastPayload) {
        if !*self.notifications_on.lock().expect("ayar") {
            return;
        }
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
        if !*self.notifications_on.lock().expect("ayar") {
            return;
        }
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
    let ctl = Arc::new(ToastController::new());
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::toast_queue::{ToastKind, ToastTier};

    fn unlock() -> ToastPayload {
        ToastPayload {
            kind: ToastKind::Unlock,
            app_id: 1,
            tier: Some(ToastTier::Gold),
            title: "A".into(),
            description: String::new(),
            icon_url: None,
            game_name: String::new(),
            percent: None,
            points: None,
            level_up: None,
            extra_count: None,
        }
    }

    #[test]
    fn notifications_off_queues_nothing_and_plays_no_sound() {
        let ctl = ToastController::new();
        *ctl.sound_on.lock().unwrap() = false;
        ctl.push(unlock());
        assert_eq!(ctl.queue_len(), 1);
        *ctl.notifications_on.lock().unwrap() = false;
        ctl.push(unlock());
        ctl.attach_level_up(5);
        assert_eq!(ctl.queue_len(), 1);
    }

    #[test]
    fn turning_notifications_off_drops_the_waiting_ones() {
        let ctl = ToastController::new();
        *ctl.sound_on.lock().unwrap() = false;
        ctl.push(unlock());
        ctl.apply(&crate::settings::Settings { notifications: false, ..Default::default() });
        assert_eq!(ctl.queue_len(), 0);
    }
}
