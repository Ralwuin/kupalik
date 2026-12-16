//! "Şu an oyunda" ve oyun oturumları: 5 sn'de bir `RunningAppID` okunur, değişince yapılacaklar üretilir.

use std::collections::HashSet;

pub const POLL_SECS: u64 = 5;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PresenceAction {
    /// Önceki oyunun oturumunu kapat (sunucudaki oturum kimliği).
    CloseSession(i64),
    /// Yeni oyunun oturumunu aç; açılınca `session_opened` çağrılır.
    OpenSession(u32),
    SetNowPlaying(Option<u32>),
    /// Bu oyun bu oturumda ilk kez görüldü: kütüphaneye kaydettir (aile paylaşımı olabilir) ve şemasını çektir.
    RegisterGame(u32),
}

#[derive(Default)]
pub struct PresenceTracker {
    current: u32,
    session_id: Option<i64>,
    registered: HashSet<u32>,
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
            return vec![];
        }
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
        out.push(PresenceAction::OpenSession(running));
        if self.registered.insert(running) {
            out.push(PresenceAction::RegisterGame(running));
        }
        out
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
    fn nothing_happens_while_the_same_game_runs() {
        let mut t = PresenceTracker::new();
        t.on_tick(10);
        assert!(t.on_tick(10).is_empty());
    }

    #[test]
    fn presence_change_closes_previous_session_and_opens_new() {
        let mut t = PresenceTracker::new();
        assert_eq!(t.on_tick(10), vec![SetNowPlaying(Some(10)), OpenSession(10), RegisterGame(10)]);
        t.session_opened(7);
        assert_eq!(t.on_tick(20), vec![CloseSession(7), SetNowPlaying(Some(20)), OpenSession(20), RegisterGame(20)]);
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
    fn unknown_running_game_triggers_registration_once() {
        let mut t = PresenceTracker::new();
        t.on_tick(10);
        t.on_tick(0);
        let again = t.on_tick(10);
        assert!(!again.contains(&RegisterGame(10)));
    }
}
