//! Bildirim penceresi: kuyruktan sıradaki kutucuğu alır, ekranın alt ortasına yerleştirir, yaklaşık 5 sn gösterir.
//! Ses, ışık kupanın üstünden geçerken çalar. Tam ekranda kutucuk gösterilemez: sesler sırayla hemen çalar,
//! kutucuklar tam ekrandan çıkılınca sessizce gösterilir.

use crate::fullscreen::is_exclusive_fullscreen;
use crate::sound;
use crate::toast_queue::{ToastPayload, ToastQueue, ToastTier};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};

/// Kutucuğun giriş/çıkış animasyonu için pencerenin açık kaldığı ek süre.
const ANIM: Duration = Duration::from_millis(450);
const BOTTOM_MARGIN: f64 = 56.0;

/// Kutucuğun ekranda kalma süresi; hareketi uzun olan daha çok kalır.
fn show_for(tier: Option<ToastTier>) -> Duration {
    Duration::from_millis(match tier {
        Some(ToastTier::Platinum) => 5350,
        Some(ToastTier::Gold) => 4750,
        Some(ToastTier::Bronze) => 4350,
        _ => 4550,
    })
}

/// Kutucuğun belirmesiyle sesin başlaması arasındaki süre: ışık o anda kupaya varır, platinde son vuruşla (toast.css'teki hareketle eşli; ses aygıtının açılış payı düşülmüş).
fn strike_after(tier: ToastTier) -> Duration {
    Duration::from_millis(match tier {
        ToastTier::Bronze => 370,
        ToastTier::Silver => 480,
        ToastTier::Gold => 620,
        ToastTier::Platinum => 280,
    })
}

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
        self.queue.lock().expect("kuyruk").push(p);
    }

    fn ring(&self, tier: ToastTier) {
        if *self.sound_on.lock().expect("ses") {
            sound::play(tier, *self.volume.lock().expect("ses"));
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
        let fullscreen = is_exclusive_fullscreen();
        if fullscreen {
            let waiting = c.queue.lock().expect("kuyruk").take_sound();
            if let Some(t) = waiting {
                c.ring(t);
                std::thread::sleep(sound::length(t));
                continue;
            }
        }
        let next = c.queue.lock().expect("kuyruk").next(fullscreen);
        let Some(p) = next else {
            std::thread::sleep(Duration::from_millis(200));
            continue;
        };
        place_bottom_center(&app);
        let Some(w) = app.get_webview_window("toast") else { continue };
        let _ = w.show();
        let _ = app.emit_to("toast", "toast:show", &p);
        let mut rest = show_for(p.tier);
        if let Some(t) = p.tier.filter(|_| !p.rung) {
            std::thread::sleep(strike_after(t));
            rest -= strike_after(t);
            c.ring(t);
        }
        std::thread::sleep(rest);
        let _ = app.emit_to("toast", "toast:hide", ());
        std::thread::sleep(ANIM);
        let _ = w.hide();
    });
    ctl
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::toast_queue::ToastKind;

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
            tiers: Vec::new(),
            rung: false,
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
