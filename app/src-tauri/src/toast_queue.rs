//! Bildirim kuyruğu kuralları (Faz 2 tasarımı bölüm 6 + plan kararı):
//! - Kuyrukta aynı anda en fazla 3 başarım kutucuğu; fazlası tek "+N başarım daha" kutucuğunda toplanır.
//! - Platin, kendi oyununun kuyruktaki son başarımından hemen sonra gelir.
//! - Seviye atlama yeni kutucuk açmaz; "Seviye N" satırı son başarımın gösterileceği kutucuğa (özete katıldıysa özete) eklenir.
//! - Ses, kutucuk ekrana gelirken çalar. Gerçek tam ekranda görsel kutucuk verilmez; sesler o an sırayla çalar
//!   ve kutucuk sonradan görününce yeniden çalmaz.

use crate::i18n::pick;
use serde::Serialize;
use std::collections::VecDeque;

pub const MAX_VISIBLE_UNLOCKS: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ToastKind {
    Unlock,
    Platinum,
    Summary,
    /// Oyun kapanınca oturumun özeti (sessiz).
    Session,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToastTier {
    Bronze,
    Silver,
    Gold,
    Platinum,
}

impl From<crate::scoring::Tier> for ToastTier {
    fn from(t: crate::scoring::Tier) -> Self {
        match t {
            crate::scoring::Tier::Bronze => ToastTier::Bronze,
            crate::scoring::Tier::Silver => ToastTier::Silver,
            crate::scoring::Tier::Gold => ToastTier::Gold,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToastPayload {
    pub kind: ToastKind,
    pub app_id: u32,
    /// Yoksa nadirlik henüz bilinmiyor: nötr çerçeve, puan satırı yok.
    pub tier: Option<ToastTier>,
    pub title: String,
    pub description: String,
    pub icon_url: Option<String>,
    pub game_name: String,
    pub percent: Option<f64>,
    pub points: Option<u32>,
    pub level_up: Option<u32>,
    pub extra_count: Option<u32>,
    /// Özete katılan başarımların kupaları (en değerlisi önce).
    pub tiers: Vec<ToastTier>,
    /// Sesi zaten çaldı (tam ekrandayken).
    #[serde(skip)]
    pub rung: bool,
}

impl ToastPayload {
    pub fn summary(extra: u32) -> Self {
        ToastPayload {
            kind: ToastKind::Summary,
            app_id: 0,
            tier: None,
            title: pick(
                format!("+{extra} başarım daha"),
                if extra == 1 { "+1 more achievement".into() } else { format!("+{extra} more achievements") },
                if extra == 1 { "+1 logro más".into() } else { format!("+{extra} logros más") },
            ),
            description: String::new(),
            icon_url: None,
            game_name: String::new(),
            percent: None,
            points: None,
            level_up: None,
            extra_count: Some(extra),
            tiers: Vec::new(),
            rung: false,
        }
    }
}

impl ToastPayload {
    /// "Sen yokken N başarım kazandın" özeti (taşan bildirimlerin özetinden ayrıdır).
    pub fn away(n: u32) -> Self {
        let title = pick(
            format!("Sen yokken {n} başarım kazandın"),
            if n == 1 { "1 achievement unlocked while away".into() } else { format!("{n} achievements unlocked while away") },
            if n == 1 { "1 logro en tu ausencia".into() } else { format!("{n} logros en tu ausencia") },
        );
        ToastPayload { title, extra_count: None, ..ToastPayload::summary(n) }
    }
}

/// "2 saat 40 dk", "45 dk".
fn play_time(minutes: u32) -> String {
    let (h, m) = (minutes / 60, minutes % 60);
    let hours = if h > 0 { format!("{h} {}", pick("saat", "h", "h")) } else { String::new() };
    let mins = if m > 0 || h == 0 { format!("{m} {}", pick("dk", "min", "min")) } else { String::new() };
    format!("{hours} {mins}").trim().to_string()
}

impl ToastPayload {
    /// Oturum özeti. `minutes`: oynama süresi (baştan izlenmediyse `None`), `won`: bu oturumda açılanlar, `left`: platine kalan.
    /// Anlatacak bir şey yoksa `None`.
    pub fn session(app_id: u32, game_name: &str, minutes: Option<u32>, won: u32, left: Option<u32>) -> Option<Self> {
        let played = minutes.map(|m| {
            let t = play_time(m);
            pick(format!("{t} oynadın"), format!("You played {t}"), format!("Has jugado {t}"))
        });
        let won = (won > 0).then(|| {
            pick(
                format!("{won} başarım açtın"),
                if won == 1 { "1 achievement".into() } else { format!("{won} achievements") },
                if won == 1 { "1 logro".into() } else { format!("{won} logros") },
            )
        });
        let left = left.filter(|n| *n > 0).map(|n| pick(format!("platine {n} kaldı"), format!("{n} to platinum"), format!("{n} para el platino")));
        let mut lines = played.into_iter().chain(won);
        let title = lines.next()?;
        let rest: Vec<String> = lines.chain(left).collect();
        let description = if rest.is_empty() { game_name.to_string() } else { rest.join(" · ") };
        Some(ToastPayload { kind: ToastKind::Session, app_id, title, description, game_name: game_name.into(), extra_count: None, ..ToastPayload::summary(0) })
    }
}

impl ToastPayload {
    /// Kutucukla çalan ses: nadirliği henüz bilinmeyen başarım bronz gibi çalar, özetler sessizdir.
    pub fn sound(&self) -> Option<ToastTier> {
        self.tier.or((self.kind == ToastKind::Unlock).then_some(ToastTier::Bronze))
    }
}

/// "+N başarım daha" kutucuğu mu ("Sen yokken" özetinde sayı yoktur)?
fn is_overflow(t: &ToastPayload) -> bool {
    t.kind == ToastKind::Summary && t.extra_count.is_some()
}

#[derive(Default)]
pub struct ToastQueue {
    q: VecDeque<ToastPayload>,
    /// Özete katılanların tam ekranda henüz çalmamış sesi (birden çoksa en değerlisi).
    folded_sound: Option<ToastTier>,
}

impl ToastQueue {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn len(&self) -> usize {
        self.q.len()
    }

    pub fn is_empty(&self) -> bool {
        self.q.is_empty()
    }

    pub fn push(&mut self, p: ToastPayload) {
        match p.kind {
            ToastKind::Unlock => {
                let visible = self.q.iter().filter(|t| t.kind == ToastKind::Unlock).count();
                if visible < MAX_VISIBLE_UNLOCKS {
                    // Özet kutucuğu varsa yeni başarım onun önüne değil, sona eklenir: sıra korunur.
                    self.q.push_back(p);
                    return;
                }
                self.folded_sound = self.folded_sound.max(p.sound());
                let old = self.q.iter().position(is_overflow);
                let (n, level_up, mut tiers) = match old {
                    Some(i) => (self.q[i].extra_count.unwrap_or(0) + 1, self.q[i].level_up, std::mem::take(&mut self.q[i].tiers)),
                    None => (1, None, Vec::new()),
                };
                tiers.extend(p.tier);
                tiers.sort_by(|a, b| b.cmp(a));
                let sum = ToastPayload { level_up: p.level_up.or(level_up), tiers, ..ToastPayload::summary(n) };
                match old {
                    Some(i) => self.q[i] = sum,
                    None => self.q.push_back(sum),
                }
            }
            ToastKind::Platinum => {
                match self.q.iter().rposition(|t| t.kind == ToastKind::Unlock && t.app_id == p.app_id) {
                    Some(i) => self.q.insert(i + 1, p),
                    None => self.q.push_back(p),
                }
            }
            ToastKind::Summary | ToastKind::Session => self.q.push_back(p),
        }
    }

    pub fn next(&mut self, fullscreen: bool) -> Option<ToastPayload> {
        if fullscreen {
            return None;
        }
        let p = self.q.pop_front();
        if p.as_ref().is_some_and(is_overflow) {
            self.folded_sound = None; // özet kutucuğu sessizdir
        }
        p
    }

    /// Tam ekranda çalınacak sıradaki ses; kutucuk beklemeye devam eder ama sesi bir daha çalmaz.
    pub fn take_sound(&mut self) -> Option<ToastTier> {
        match self.q.iter_mut().find(|t| !t.rung && t.sound().is_some()) {
            Some(t) => {
                t.rung = true;
                t.sound()
            }
            None => self.folded_sound.take(),
        }
    }

    pub fn clear(&mut self) {
        self.q.clear();
        self.folded_sound = None;
    }

}

#[cfg(test)]
pub(crate) fn unlock(app_id: u32, title: &str) -> ToastPayload {
    ToastPayload {
        kind: ToastKind::Unlock,
        app_id,
        tier: Some(ToastTier::Silver),
        title: title.into(),
        description: String::new(),
        icon_url: None,
        game_name: "Oyun".into(),
        percent: Some(12.0),
        points: Some(43),
        level_up: None,
        extra_count: None,
        tiers: Vec::new(),
        rung: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn platinum(app_id: u32) -> ToastPayload {
        ToastPayload { kind: ToastKind::Platinum, tier: Some(ToastTier::Platinum), ..unlock(app_id, "Platin") }
    }

    fn titles(q: &mut ToastQueue) -> Vec<String> {
        std::iter::from_fn(|| q.next(false)).map(|p| p.title).collect()
    }

    #[test]
    fn shows_unlocks_in_order() {
        let mut q = ToastQueue::new();
        q.push(unlock(1, "A"));
        q.push(unlock(1, "B"));
        assert_eq!(titles(&mut q), vec!["A", "B"]);
    }

    #[test]
    fn a_session_summary_says_how_long_how_many_and_how_far() {
        let say = |m, won, left| ToastPayload::session(1, "Oyun", m, won, left).map(|p| (p.title, p.description));
        let two = |a: &str, b: &str| Some((a.to_string(), b.to_string()));
        assert_eq!(say(Some(160), 3, Some(5)), two("2 saat 40 dk oynadın", "3 başarım açtın · platine 5 kaldı"));
        assert_eq!(say(Some(120), 0, None), two("2 saat oynadın", "Oyun"));
        assert_eq!(say(Some(45), 2, Some(0)), two("45 dk oynadın", "2 başarım açtın"));
        assert_eq!(say(None, 1, Some(4)), two("1 başarım açtın", "platine 4 kaldı"));
        assert_eq!(say(None, 0, Some(4)), None);
        assert_eq!(ToastPayload::session(1, "Oyun", Some(9), 1, None).unwrap().sound(), None);
    }

    #[test]
    fn collapses_more_than_three_into_a_summary() {
        let mut q = ToastQueue::new();
        for i in 0..50 {
            q.push(unlock(1, &format!("U{i}")));
        }
        let all: Vec<ToastPayload> = std::iter::from_fn(|| q.next(false)).collect();
        assert_eq!(all.len(), 4);
        assert!(all[..3].iter().all(|p| p.kind == ToastKind::Unlock));
        assert_eq!(all[3].kind, ToastKind::Summary);
        assert_eq!(all[3].extra_count, Some(47));
        assert_eq!(all[3].title, "+47 başarım daha");
    }

    #[test]
    fn platinum_follows_its_last_unlock() {
        let mut q = ToastQueue::new();
        q.push(unlock(1, "A"));
        q.push(unlock(2, "X"));
        q.push(platinum(1));
        assert_eq!(titles(&mut q), vec!["A", "Platin", "X"]);
    }

    #[test]
    fn platinum_is_never_folded_into_the_summary() {
        let mut q = ToastQueue::new();
        for i in 0..5 {
            q.push(unlock(1, &format!("U{i}")));
        }
        q.push(platinum(1));
        let kinds: Vec<ToastKind> = std::iter::from_fn(|| q.next(false)).map(|p| p.kind).collect();
        assert_eq!(kinds.iter().filter(|k| **k == ToastKind::Platinum).count(), 1);
    }

    #[test]
    fn fullscreen_holds_visual_toasts() {
        let mut q = ToastQueue::new();
        q.push(unlock(1, "A"));
        assert_eq!(q.next(true), None);
        assert_eq!(q.next(false).map(|p| p.title), Some("A".into()));
    }

    #[test]
    fn each_waiting_toast_sounds_once_in_fullscreen_and_stays_silent_when_shown() {
        let mut q = ToastQueue::new();
        q.push(unlock(1, "A"));
        q.push(platinum(1));
        assert_eq!(q.take_sound(), Some(ToastTier::Silver));
        assert_eq!(q.take_sound(), Some(ToastTier::Platinum));
        assert_eq!(q.take_sound(), None);
        assert!(q.next(false).unwrap().rung && q.next(false).unwrap().rung);
    }

    #[test]
    fn an_unlock_of_unknown_rarity_sounds_like_bronze_but_a_summary_is_silent() {
        let mut q = ToastQueue::new();
        q.push(ToastPayload { tier: None, ..unlock(1, "A") });
        q.push(ToastPayload::away(5));
        assert_eq!(q.take_sound(), Some(ToastTier::Bronze));
        assert_eq!(q.take_sound(), None);
        assert_eq!(ToastPayload::away(5).sound(), None);
    }

    #[test]
    fn unlocks_folded_during_a_long_fullscreen_session_still_sound() {
        let mut q = ToastQueue::new();
        for i in 0..3 {
            q.push(unlock(1, &format!("U{i}")));
            assert!(q.take_sound().is_some());
        }
        q.push(unlock(1, "dördüncü"));
        assert_eq!(q.take_sound(), Some(ToastTier::Silver));
        assert_eq!(q.take_sound(), None);
    }

    #[test]
    fn the_overflow_summary_lists_every_tier_and_is_silent() {
        let mut q = ToastQueue::new();
        for i in 0..3 {
            q.push(unlock(1, &format!("U{i}")));
        }
        for t in [ToastTier::Bronze, ToastTier::Gold, ToastTier::Bronze, ToastTier::Silver, ToastTier::Bronze] {
            q.push(ToastPayload { tier: Some(t), ..unlock(1, "x") });
        }
        let sum = std::iter::from_fn(|| q.next(false)).last().unwrap();
        assert_eq!(sum.tiers, vec![ToastTier::Gold, ToastTier::Silver, ToastTier::Bronze, ToastTier::Bronze, ToastTier::Bronze]);
        assert_eq!((sum.extra_count, sum.tier), (Some(5), None));
        assert_eq!(q.take_sound(), None);
    }

    #[test]
    fn level_up_goes_to_the_overflow_summary_when_the_unlock_was_folded() {
        let mut q = ToastQueue::new();
        for level_up in [None, None, None, Some(9), None] {
            q.push(ToastPayload { level_up, ..unlock(1, "U") });
        }
        let all: Vec<ToastPayload> = std::iter::from_fn(|| q.next(false)).collect();
        assert_eq!(all[2].level_up, None);
        assert_eq!(all[3].level_up, Some(9));
    }

    #[test]
    fn overflow_does_not_overwrite_the_away_summary() {
        let mut q = ToastQueue::new();
        q.push(ToastPayload::away(7));
        for i in 0..5 {
            q.push(unlock(1, &format!("U{i}")));
        }
        let t = titles(&mut q);
        assert_eq!(t, vec!["Sen yokken 7 başarım kazandın", "U0", "U1", "U2", "+2 başarım daha"]);
    }

    #[test]
    fn clearing_drops_everything_that_waits() {
        let mut q = ToastQueue::new();
        q.push(unlock(1, "A"));
        q.clear();
        assert!(q.is_empty());
    }
}
