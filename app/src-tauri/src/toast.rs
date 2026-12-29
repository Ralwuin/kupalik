//! Bildirim penceresi: kuyruktan sıradaki kutucuğu alır, oyunun ekranının sağ üst köşesine yerleştirir, yaklaşık 5 sn gösterir.
//! Ses, ışık kupanın üstünden geçerken çalar. Tam ekranda kutucuk gösterilemez: sesler sırayla hemen çalar,
//! kutucuklar tam ekrandan çıkılınca sessizce gösterilir.

use crate::fullscreen::is_exclusive_fullscreen;
use crate::game_window::{self, Area};
use crate::sound;
use crate::toast_queue::{ToastPayload, ToastQueue, ToastTier};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

/// Çıkış hareketi (toast.css, 450 ms) bitene kadar pencerenin açık kaldığı süre; fazlası, geç çizilirse hareket kesilmesin diye.
const ANIM: Duration = Duration::from_millis(600);
/// Pencerenin boyutu (tauri.conf.json ile aynı); kutunun kenarlara uzaklığı toast.css'te.
const SIZE: (f64, f64) = (400.0, 156.0);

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
/// Bronz, gümüş ve altının sesinde asıl vuruş başlangıçtan 90 ms sonra gelir: ses o kadar erken başlar.
fn strike_after(tier: ToastTier) -> Duration {
    Duration::from_millis(match tier {
        ToastTier::Bronze => 280,
        ToastTier::Silver => 390,
        ToastTier::Gold => 530,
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
}

/// Bildirim penceresinin `screen` ekranındaki yeri: sağ üst köşe, o ekranın ölçeğiyle.
fn top_right(screen: Area, scale: f64) -> Area {
    let (w, h) = ((SIZE.0 * scale).round() as i32, (SIZE.1 * scale).round() as i32);
    Area { x: screen.x + screen.w - w, y: screen.y, w, h }
}

/// `win` penceresinin en çok yer kapladığı ekran; hiçbirinde görünmüyorsa `None`.
fn covered(screens: &[Area], win: Area) -> Option<usize> {
    let shared = |s: &Area| {
        let w = (s.x + s.w).min(win.x + win.w) - s.x.max(win.x);
        let h = (s.y + s.h).min(win.y + win.h) - s.y.max(win.y);
        w.max(0) as i64 * h.max(0) as i64
    };
    screens.iter().map(shared).enumerate().filter(|(_, a)| *a > 0).max_by_key(|(_, a)| *a).map(|(i, _)| i)
}

/// Pencereyi oyunun ekranına koyar; hangisi olduğu bilinmiyorsa ana ekrana.
fn place(w: &WebviewWindow) {
    let area = |p: &PhysicalPosition<i32>, s: &PhysicalSize<u32>| Area { x: p.x, y: p.y, w: s.width as i32, h: s.height as i32 };
    let mut screens = w.available_monitors().unwrap_or_default();
    let bounds: Vec<Area> = screens.iter().map(|m| area(m.position(), m.size())).collect();
    let mon = match game_window::find().and_then(|f| covered(&bounds, f)) {
        Some(i) => screens.swap_remove(i),
        None => match w.primary_monitor() {
            Ok(Some(m)) => m,
            _ => return,
        },
    };
    let work = mon.work_area();
    let to = top_right(area(&work.position, &work.size), mon.scale_factor());
    // Ölçeği farklı bir ekrana geçerken Windows pencereyi kendi boyutlandırır: boyut ve yer geçişten sonra yeniden verilir.
    let _ = w.set_position(PhysicalPosition::new(to.x, to.y));
    let _ = w.set_size(PhysicalSize::new(to.w as u32, to.h as u32));
    let _ = w.set_position(PhysicalPosition::new(to.x, to.y));
}

/// Bildirim penceresine giden kutucuk; pencere her seferinde o anki dilde yazar.
#[derive(Clone, serde::Serialize)]
struct Shown {
    #[serde(flatten)]
    toast: ToastPayload,
    lang: crate::i18n::Lang,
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
        let Some(w) = app.get_webview_window("toast") else { continue };
        place(&w);
        let _ = w.show();
        let _ = app.emit_to("toast", "toast:show", Shown { toast: p.clone(), lang: crate::i18n::lang() });
        let mut rest = show_for(p.tier);
        if let Some(t) = p.sound().filter(|_| !p.rung) {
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

    const LEFT: Area = Area { x: -1920, y: 0, w: 1920, h: 1040 };
    const MAIN: Area = Area { x: 0, y: 0, w: 2560, h: 1400 };

    #[test]
    fn the_box_sits_in_the_top_right_corner_of_the_screen() {
        assert_eq!(top_right(MAIN, 1.0), Area { x: 2160, y: 0, w: 400, h: 156 });
        assert_eq!(top_right(LEFT, 1.25), Area { x: -500, y: 0, w: 500, h: 195 }, "boyut o ekranın ölçeğiyle");
    }

    #[test]
    fn the_screen_is_the_one_the_front_window_covers_most() {
        let all = [MAIN, LEFT];
        assert_eq!(covered(&all, Area { x: -1920, y: 0, w: 1920, h: 1080 }), Some(1));
        assert_eq!(covered(&all, Area { x: -300, y: 100, w: 1300, h: 800 }), Some(0), "iki ekrana taşan pencere");
        assert_eq!(covered(&all, Area { x: -32000, y: -32000, w: 160, h: 28 }), None, "simge durumunda");
    }

    #[test]
    fn notifications_off_queues_nothing_and_plays_no_sound() {
        let ctl = ToastController::new();
        *ctl.sound_on.lock().unwrap() = false;
        ctl.push(unlock());
        assert_eq!(ctl.queue_len(), 1);
        *ctl.notifications_on.lock().unwrap() = false;
        ctl.push(unlock());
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
