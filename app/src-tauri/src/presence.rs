//! "Şu an oyunda" ve oyun oturumları: 5 sn'de bir `RunningAppID` okunur, değişince yapılacaklar üretilir.

use std::collections::HashSet;
use std::time::{Duration, Instant};

pub const POLL_SECS: u64 = 5;
/// Oyun sürerken kaç yoklamada bir "hâlâ oyunda" sinyali (12 × 5 sn = 1 dk).
pub const HEARTBEAT_TICKS: u32 = 12;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PresenceAction {
    /// Önceki oyunun oturumunu kapat (sunucudaki oturum kimliği).
    CloseSession(i64),
    /// Yeni oyunun oturumunu aç; açılınca `session_opened` çağrılır.
    OpenSession(u32),
    SetNowPlaying(Option<u32>),
    /// Bu oyun bu oturumda ilk kez görüldü: kütüphaneye kaydettir (aile paylaşımı olabilir) ve şemasını çektir.
    RegisterGame(u32),
    /// Oyun sürüyor: `now_playing_seen_at` güncellenir (okuyanlar eskimiş değeri "oyunda değil" sayar).
    Heartbeat,
}

/// Bundan uzun ara, bilgisayarın uyuduğu zamandır; oynanmış sayılmaz.
const MAX_GAP: Duration = Duration::from_secs(120);

/// Kapanan oyunun oturumu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Played {
    pub app_id: u32,
    /// Oyun, uygulama açılmadan önce başlamışsa bilinmez.
    pub minutes: Option<u32>,
    /// Oturumun başladığı an (unix).
    pub since: u32,
    /// Kapandığı an: hemen yeniden açılırsa yeni oturumun başarımları buna sayılmaz.
    pub until: u32,
}

/// Oyunun ne kadar açık kaldığını sayar.
#[derive(Default)]
pub struct PlayClock {
    app_id: u32,
    since: u32,
    played: Duration,
    whole: bool,
    last: Option<Instant>,
}

impl PlayClock {
    /// Her yoklamada çağrılır; oyun kapandıysa (ya da başkasına geçildiyse) biten oturumu verir.
    pub fn on_tick(&mut self, running: u32, now: Instant, unix: u32) -> Option<Played> {
        let first = self.last.is_none();
        let gap = self.last.map_or(Duration::ZERO, |l| now.saturating_duration_since(l));
        self.last = Some(now);
        if self.app_id != 0 && gap <= MAX_GAP {
            self.played += gap;
        }
        if running == self.app_id {
            return None;
        }
        let done = (self.app_id != 0).then(|| Played { app_id: self.app_id, minutes: self.whole.then_some((self.played.as_secs() / 60) as u32), since: self.since, until: unix });
        (self.app_id, self.since, self.played, self.whole) = (running, unix, Duration::ZERO, !first);
        done
    }
}

#[derive(Default)]
pub struct PresenceTracker {
    current: u32,
    session_id: Option<i64>,
    registered: HashSet<u32>,
    ticks: u32,
    /// Son "şu an oyunda" güncellemesi sunucuya ulaşmadı: dakikada bir yeniden denenir.
    unsaved: bool,
}

impl PresenceTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn current(&self) -> u32 {
        self.current
    }

    /// `running` = `RunningAppID` (oyun yoksa 0).
    pub fn on_tick(&mut self, running: u32) -> Vec<PresenceAction> {
        if running == self.current {
            if running == 0 && !self.unsaved {
                return vec![];
            }
            self.ticks += 1;
            if self.ticks < HEARTBEAT_TICKS {
                return vec![];
            }
            self.ticks = 0;
            let mut out = Vec::new();
            if self.unsaved {
                out.push(PresenceAction::SetNowPlaying((running != 0).then_some(running)));
            } else {
                out.push(PresenceAction::Heartbeat);
            }
            if running != 0 && self.session_id.is_none() {
                out.push(PresenceAction::OpenSession(running));
            }
            return out;
        }
        self.ticks = 0;
        let mut out = Vec::new();
        if let Some(id) = self.session_id.take() {
            out.push(PresenceAction::CloseSession(id));
        }
        self.current = running;
        if running == 0 {
            out.push(PresenceAction::SetNowPlaying(None));
            return out;
        }
        out.push(PresenceAction::SetNowPlaying(Some(running)));
        // Önce kayıt: oyun henüz `games` tablosunda yoksa oturum satırı (yabancı anahtar) eklenemez.
        if self.registered.insert(running) {
            out.push(PresenceAction::RegisterGame(running));
        }
        out.push(PresenceAction::OpenSession(running));
        out
    }

    /// Son `SetNowPlaying` sunucuya ulaştı mı?
    pub fn now_playing_saved(&mut self, ok: bool) {
        self.unsaved = !ok;
    }

    pub fn needs_now_playing(&self) -> bool {
        self.unsaved
    }

    pub fn session_opened(&mut self, id: i64) {
        self.session_id = Some(id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use PresenceAction::*;

    #[test]
    fn the_play_clock_reports_a_closed_game_and_skips_sleep() {
        let t0 = Instant::now();
        let at = |s: u64| t0 + Duration::from_secs(s);
        let mut c = PlayClock::default();
        assert_eq!(c.on_tick(0, at(0), 1000), None);
        assert_eq!(c.on_tick(10, at(5), 1005), None);
        for i in 1..=60 {
            assert_eq!(c.on_tick(10, at(5 + i * 5), 0), None); // 5 dk
        }
        assert_eq!(c.on_tick(10, at(305 + 8 * 3600), 0), None); // gece uyudu
        // Doğrudan başka oyuna geçiş de öncekini bitirir.
        assert_eq!(c.on_tick(20, at(310 + 8 * 3600), 2000), Some(Played { app_id: 10, minutes: Some(5), since: 1005, until: 2000 }));
        assert_eq!(c.on_tick(0, at(370 + 8 * 3600), 2060), Some(Played { app_id: 20, minutes: Some(1), since: 2000, until: 2060 }));
        assert_eq!(c.on_tick(0, at(375 + 8 * 3600), 0), None);
    }

    #[test]
    fn a_game_already_running_when_we_start_has_no_known_length() {
        let t0 = Instant::now();
        let mut c = PlayClock::default();
        c.on_tick(10, t0, 1000);
        assert_eq!(c.on_tick(0, t0 + Duration::from_secs(60), 1060), Some(Played { app_id: 10, minutes: None, since: 1000, until: 1060 }));
    }

    #[test]
    fn nothing_happens_while_the_same_game_runs() {
        let mut t = PresenceTracker::new();
        t.on_tick(10);
        assert!(t.on_tick(10).is_empty());
    }

    #[test]
    fn presence_change_closes_previous_session_and_opens_new() {
        let mut t = PresenceTracker::new();
        assert_eq!(t.on_tick(10), vec![SetNowPlaying(Some(10)), RegisterGame(10), OpenSession(10)]);
        t.session_opened(7);
        assert_eq!(t.on_tick(20), vec![CloseSession(7), SetNowPlaying(Some(20)), RegisterGame(20), OpenSession(20)]);
    }

    #[test]
    fn quitting_closes_the_session_and_clears_now_playing() {
        let mut t = PresenceTracker::new();
        t.on_tick(10);
        t.session_opened(7);
        assert_eq!(t.on_tick(0), vec![CloseSession(7), SetNowPlaying(None)]);
        assert!(t.on_tick(0).is_empty());
    }

    #[test]
    fn a_heartbeat_is_sent_every_minute_while_playing() {
        let mut t = PresenceTracker::new();
        t.on_tick(10);
        t.session_opened(7);
        let beats = (0..HEARTBEAT_TICKS * 2).filter(|_| t.on_tick(10) == vec![Heartbeat]).count();
        assert_eq!(beats, 2);
        assert_eq!(HEARTBEAT_TICKS as u64 * POLL_SECS, 60);
    }

    #[test]
    fn no_heartbeat_when_not_playing() {
        let mut t = PresenceTracker::new();
        assert!((0..HEARTBEAT_TICKS * 2).all(|_| t.on_tick(0).is_empty()));
    }

    #[test]
    fn unknown_running_game_triggers_registration_once() {
        let mut t = PresenceTracker::new();
        t.on_tick(10);
        t.on_tick(0);
        let again = t.on_tick(10);
        assert!(!again.contains(&RegisterGame(10)));
    }

    fn after_a_minute(t: &mut PresenceTracker, running: u32) -> Vec<PresenceAction> {
        (0..HEARTBEAT_TICKS).flat_map(|_| t.on_tick(running)).collect()
    }

    #[test]
    fn a_failed_now_playing_update_is_retried_until_it_is_saved() {
        let mut t = PresenceTracker::new();
        t.on_tick(10);
        t.session_opened(7);
        t.now_playing_saved(false);
        assert!(t.needs_now_playing());
        assert_eq!(after_a_minute(&mut t, 10), vec![SetNowPlaying(Some(10))]);
        t.now_playing_saved(true);
        assert_eq!(after_a_minute(&mut t, 10), vec![Heartbeat]);
        t.on_tick(0);
        t.now_playing_saved(false);
        assert_eq!(after_a_minute(&mut t, 0), vec![SetNowPlaying(None)]);
        t.now_playing_saved(true);
        assert!(after_a_minute(&mut t, 0).is_empty());
    }

    #[test]
    fn a_session_that_could_not_be_opened_is_retried() {
        let mut t = PresenceTracker::new();
        t.on_tick(10);
        assert_eq!(after_a_minute(&mut t, 10), vec![Heartbeat, OpenSession(10)]);
        t.session_opened(7);
        assert_eq!(after_a_minute(&mut t, 10), vec![Heartbeat]);
    }
}
