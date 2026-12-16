//! Bildirim kuyruğu kuralları (Faz 2 tasarımı bölüm 6 + plan kararı):
//! - Kuyrukta aynı anda en fazla 3 başarım kutucuğu; fazlası tek "+N başarım daha" kutucuğunda toplanır.
//! - Platin, kendi oyununun kuyruktaki son başarımından hemen sonra gelir.
//! - Seviye atlama yeni kutucuk açmaz; kuyruktaki son başarım kutucuğuna "Seviye N" satırı eklenir.
//! - Gerçek tam ekranda görsel kutucuk verilmez (ses ayrı çalar).

use serde::Serialize;
use std::collections::VecDeque;

pub const MAX_VISIBLE_UNLOCKS: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ToastKind {
    Unlock,
    Platinum,
    Summary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, serde::Deserialize)]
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
}

impl ToastPayload {
    pub fn summary(extra: u32) -> Self {
        ToastPayload {
            kind: ToastKind::Summary,
            app_id: 0,
            tier: None,
            title: format!("+{extra} başarım daha"),
            description: String::new(),
            icon_url: None,
            game_name: String::new(),
            percent: None,
            points: None,
            level_up: None,
            extra_count: Some(extra),
        }
    }
}

#[derive(Default)]
pub struct ToastQueue {
    q: VecDeque<ToastPayload>,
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

    /// Kutucuğu kuyruğa koyar. Döner: kendi kutucuğuyla gösterilecekse true (özete katıldıysa false) —
    /// ses yalnızca kendi kutucuğu olanlar için çalar.
    pub fn push(&mut self, p: ToastPayload) -> bool {
        match p.kind {
            ToastKind::Unlock => {
                let visible = self.q.iter().filter(|t| t.kind == ToastKind::Unlock).count();
                if visible < MAX_VISIBLE_UNLOCKS {
                    // Özet kutucuğu varsa yeni başarım onun önüne değil, sona eklenir: sıra korunur.
                    self.q.push_back(p);
                    return true;
                }
                if let Some(sum) = self.q.iter_mut().find(|t| t.kind == ToastKind::Summary) {
                    let n = sum.extra_count.unwrap_or(0) + 1;
                    *sum = ToastPayload { level_up: sum.level_up, ..ToastPayload::summary(n) };
                } else {
                    self.q.push_back(ToastPayload::summary(1));
                }
                false
            }
            ToastKind::Platinum => {
                match self.q.iter().rposition(|t| t.kind == ToastKind::Unlock && t.app_id == p.app_id) {
                    Some(i) => self.q.insert(i + 1, p),
                    None => self.q.push_back(p),
                }
                true
            }
            ToastKind::Summary => {
                self.q.push_back(p);
                true
            }
        }
    }

    pub fn next(&mut self, fullscreen: bool) -> Option<ToastPayload> {
        if fullscreen {
            return None;
        }
        self.q.pop_front()
    }

    pub fn attach_level_up(&mut self, level: u32) {
        if let Some(t) = self.q.iter_mut().rev().find(|t| t.kind == ToastKind::Unlock) {
            t.level_up = Some(level);
        }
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
    fn level_up_attaches_to_last_unlock_without_new_toast() {
        let mut q = ToastQueue::new();
        q.push(unlock(1, "A"));
        q.push(unlock(1, "B"));
        q.attach_level_up(144);
        assert_eq!(q.len(), 2);
        let all: Vec<ToastPayload> = std::iter::from_fn(|| q.next(false)).collect();
        assert_eq!(all[0].level_up, None);
        assert_eq!(all[1].level_up, Some(144));
    }

    #[test]
    fn push_reports_whether_the_toast_is_shown_on_its_own() {
        let mut q = ToastQueue::new();
        let shown: Vec<bool> = (0..5).map(|i| q.push(unlock(1, &format!("U{i}")))).collect();
        assert_eq!(shown, vec![true, true, true, false, false]);
        assert!(q.push(ToastPayload { kind: ToastKind::Platinum, ..unlock(1, "P") }));
    }

    #[test]
    fn level_up_with_empty_queue_adds_nothing() {
        let mut q = ToastQueue::new();
        q.attach_level_up(144);
        assert!(q.is_empty());
    }
}
