//! Ana pencereye giden görünüm türleri (camelCase JSON) ve sunucu satırlarından saf dönüştürücüler.

use crate::scoring::{level_for, points_for, tier_for, Tier};
use crate::util::fix_icon_url;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Tiers {
    pub bronze: u32,
    pub silver: u32,
    pub gold: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchCard {
    pub game_id: String,
    pub app_id: u32,
    pub game_name: String,
    pub api_name: String,
    pub name: String,
    pub icon_url: Option<String>,
    pub percent: Option<f64>,
    pub tier: Tier,
    pub points: u32,
    pub unlocked_at: Option<String>,
    /// Kullanıcının kendi notu.
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameCard {
    pub game_id: String,
    pub app_id: u32,
    pub name: String,
    pub adult: bool,
    /// Steam mağazasının verdiği başlık görseli (yeni oyunlarda standart adres açılmaz).
    pub header_url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileView {
    pub persona_name: String,
    pub avatar_url: Option<String>,
    pub cover_url: Option<String>,
    pub bio: Option<String>,
    pub level: u32,
    pub level_into: u64,
    pub level_next: u64,
    pub total_points: u64,
    pub achievement_count: u64,
    pub platinum_count: u64,
    pub tiers: Tiers,
    pub showcase: Vec<AchCard>,
    pub recent: Vec<AchCard>,
    pub platinums: Vec<GameCard>,
    pub show_in_leaderboard: bool,
    /// Profilde görünen vitrinler, kullanıcının sırasıyla: "featured" | "rarest" | "platinums" | "recent" | "cards".
    pub sections: Vec<String>,
    /// En nadir 4 başarım (vitrin türü "rarest").
    pub rarest: Vec<AchCard>,
    /// Vitrine konan platin kartları (vitrin türü "cards").
    pub cards: Vec<PlatinumCard>,
    /// Platin rafı için seçilen oyunlar, sırasıyla; boşsa raf en son platinleri gösterir.
    pub shelf: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatinumCard {
    #[serde(flatten)]
    pub row: PlatinumCardDb,
    pub app_id: u32,
}

/// Sunucudaki `profile_cards` satırı.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct PlatinumCardDb {
    pub game_id: String,
    pub name: String,
    pub header_url: Option<String>,
    pub platinum_at: Option<String>,
    /// Oyundaki ilk başarım.
    pub started_at: Option<String>,
    pub playtime_minutes: i64,
    /// Kaçıncı platin; bilinmiyorsa null.
    pub no: Option<u32>,
    pub note: String,
}

/// Kupa odasının kayıtları: baş köşedeki oyun ve platin kitaplarının içindeki notlar (oyun → not).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RoomData {
    pub hero: Option<String>,
    pub notes: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct MonthCount {
    pub year: i32,
    pub month: u32,
    pub unlocks: u32,
    pub platinums: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameRow {
    pub game_id: String,
    pub app_id: u32,
    pub name: String,
    pub unlocked: u32,
    pub total: u32,
    pub is_platinum: bool,
    pub platinum_at: Option<String>,
    pub last_played: Option<String>,
    pub playtime_minutes: u32,
    /// `games.adult` null (bilinmiyor) → false.
    pub adult: bool,
    pub header_url: Option<String>,
    /// Kullanıcı profilinden gizledi: sayılara katılmaz.
    pub hidden: bool,
    /// Kullanıcının verdiği yıldız, yarım yıldızlarla: 1-10.
    pub rating: Option<u8>,
    pub review: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchRow {
    pub api_name: String,
    pub name: String,
    pub description: String,
    pub hidden: bool,
    pub icon_url: Option<String>,
    pub icon_gray_url: Option<String>,
    pub percent: Option<f64>,
    pub tier: Tier,
    pub points: u32,
    pub unlocked_at: Option<String>,
    /// Kullanıcının kendi notu.
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameDetail {
    pub game: GameRow,
    pub tiers: Tiers,
    pub achievements: Vec<AchRow>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct Stats {
    pub games: u32,
    pub completion: f64,
    pub remaining: u32,
    pub per_day: f64,
}

/// Özet sayılar ve başarımların saatlere (0-23), günlere (pazartesiden) dağılımı.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Extras {
    pub stats: Stats,
    pub hours: Vec<u32>,
    pub weekdays: Vec<u32>,
}

// ---- Sunucu satırları (PostgREST, snake_case) ----

#[derive(Debug, Clone, Default, Deserialize)]
pub struct GameEmbed {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub external_id: Option<String>,
    #[serde(default)]
    pub achievement_count: Option<u32>,
    #[serde(default)]
    pub adult: Option<bool>,
    #[serde(default)]
    pub header_url: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct AchEmbed {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub local_name: Option<String>,
    pub icon_url: Option<String>,
    pub global_percent: Option<f64>,
    pub games: Option<GameEmbed>,
}

/// `user_achievements` satırı + `achievements(…, games(name))` gömülü.
#[derive(Debug, Clone, Deserialize)]
pub struct UnlockRowDb {
    pub game_id: String,
    pub api_name: String,
    pub unlocked_at: String,
    pub tier: Tier,
    pub points: u32,
    pub rarity_at_unlock: Option<f64>,
    #[serde(default)]
    pub note: Option<String>,
    pub achievements: Option<AchEmbed>,
}

/// `user_games` satırı + `games(…)` gömülü.
#[derive(Debug, Clone, Deserialize)]
pub struct UserGameDb {
    pub game_id: String,
    #[serde(default)]
    pub unlocked_count: u32,
    #[serde(default)]
    pub is_platinum: bool,
    #[serde(default)]
    pub platinum_at: Option<String>,
    pub last_played: Option<String>,
    #[serde(default)]
    pub playtime_minutes: u32,
    #[serde(default)]
    pub hidden: bool,
    /// Platin rafındaki yeri.
    #[serde(default)]
    pub shelf_pos: Option<u8>,
    #[serde(default)]
    pub rating: Option<u8>,
    #[serde(default)]
    pub review: Option<String>,
    pub games: Option<GameEmbed>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AchievementDb {
    pub api_name: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub hidden: bool,
    pub icon_url: Option<String>,
    pub icon_gray_url: Option<String>,
    pub global_percent: Option<f64>,
    #[serde(default)]
    pub local_name: Option<String>,
    #[serde(default)]
    pub local_description: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OwnUnlockDb {
    pub api_name: String,
    pub unlocked_at: String,
    pub tier: Tier,
    pub points: u32,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ProfileDb {
    pub persona_name: String,
    pub avatar_url: Option<String>,
    pub avatar_custom_url: Option<String>,
    pub cover_url: Option<String>,
    pub bio: Option<String>,
    pub total_points: u64,
    pub achievement_count: u64,
    pub platinum_count: u64,
    #[serde(default)]
    pub showcase: Vec<ShowcaseItem>,
    #[serde(default = "yes")]
    pub show_in_leaderboard: bool,
    #[serde(default)]
    pub sections: Vec<String>,
    /// Kart vitrininin sırası (boş = profilde yok); v0.2.0 tanımadığı türde çöktüğü için `sections` içinde durmaz.
    #[serde(default)]
    pub cards_pos: Option<usize>,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowcaseItem {
    #[serde(alias = "game_id")]
    pub game_id: String,
    #[serde(alias = "api_name")]
    pub api_name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Cover,
    Avatar,
}

impl MediaKind {
    pub fn file(self) -> &'static str {
        match self {
            MediaKind::Cover => "cover.webp",
            MediaKind::Avatar => "avatar.webp",
        }
    }

    pub fn column(self) -> &'static str {
        match self {
            MediaKind::Cover => "cover_url",
            MediaKind::Avatar => "avatar_custom_url",
        }
    }
}

/// Profil düzenleme ekranından gelen değişiklik (`None` = dokunma; vitrin her zaman tamamıyla yazılır).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileEdit {
    pub bio: Option<String>,
    pub showcase: Vec<ShowcaseItem>,
    pub show_in_leaderboard: Option<bool>,
    /// Profilde görünecek vitrinler (None = dokunma).
    #[serde(default)]
    pub sections: Option<Vec<String>>,
    /// Platin rafına seçilen oyunlar (None = dokunma, boş = kendiliğinden son platinler).
    #[serde(default)]
    pub shelf: Option<Vec<String>>,
}

/// Başarımın geçerli dildeki Steam metni yazılmışsa Türkçesinin yerine geçer. Ad ve açıklama birlikte değişir:
/// biri bir dilde, öbürü başka dilde görünmesin.
pub fn localize(name: &mut String, description: &mut String, own_name: Option<String>, own_description: Option<String>) {
    if let Some(n) = own_name.filter(|n| !n.is_empty()) {
        *name = n;
        *description = own_description.unwrap_or_default();
    }
}

/// `steam:123` → 123 (başka biçim → 0).
pub fn app_id_of(game_id: &str) -> u32 {
    game_id.strip_prefix("steam:").and_then(|s| s.parse().ok()).unwrap_or(0)
}

fn icon(url: Option<&str>) -> Option<String> {
    url.filter(|u| !u.is_empty()).map(fix_icon_url)
}

pub fn card_from(row: &UnlockRowDb) -> AchCard {
    let mut a = row.achievements.clone().unwrap_or_default();
    localize(&mut a.name, &mut String::new(), a.local_name.take(), None);
    AchCard {
        game_id: row.game_id.clone(),
        app_id: app_id_of(&row.game_id),
        game_name: a.games.as_ref().map(|g| g.name.clone()).unwrap_or_default(),
        api_name: row.api_name.clone(),
        name: if a.name.is_empty() { row.api_name.clone() } else { a.name.clone() },
        icon_url: icon(a.icon_url.as_deref()),
        percent: a.global_percent.or(row.rarity_at_unlock),
        tier: row.tier,
        points: row.points,
        unlocked_at: Some(row.unlocked_at.clone()),
        note: row.note.clone(),
    }
}

/// "En nadir başarımlarım" vitrini: ekranda görünen (güncel) yüzdeye göre en nadir `n` başarım; yüzdesi
/// bilinmeyenler sona. Sunucu açılış anındaki nadirliğe göre geniş bir aday listesi verir, son sıralama burada.
pub fn rarest_cards(rows: &[UnlockRowDb], n: usize) -> Vec<AchCard> {
    let mut cards: Vec<AchCard> = rows.iter().map(card_from).collect();
    cards.sort_by(|a, b| a.percent.unwrap_or(f64::INFINITY).total_cmp(&b.percent.unwrap_or(f64::INFINITY)));
    cards.truncate(n);
    cards
}

pub fn game_row_from(row: &UserGameDb) -> GameRow {
    let g = row.games.clone().unwrap_or_default();
    GameRow {
        game_id: row.game_id.clone(),
        app_id: app_id_of(&row.game_id),
        name: g.name,
        unlocked: row.unlocked_count,
        total: g.achievement_count.unwrap_or(0),
        is_platinum: row.is_platinum,
        platinum_at: row.platinum_at.clone(),
        last_played: row.last_played.clone(),
        playtime_minutes: row.playtime_minutes,
        adult: g.adult.unwrap_or(false),
        header_url: g.header_url.filter(|u| !u.is_empty()),
        hidden: row.hidden,
        rating: row.rating,
        review: row.review.clone(),
    }
}

/// Açılmamış başarımlar için kupa ve puan Faz 1 formülüyle ("kazanırsan") hesaplanır.
/// Sıra: açılanlar (yeniden eskiye), sonra açılmamışlar (yaygından nadire).
pub fn build_detail(game: GameRow, achs: Vec<AchievementDb>, own: Vec<OwnUnlockDb>) -> GameDetail {
    let own: std::collections::HashMap<String, OwnUnlockDb> = own.into_iter().map(|u| (u.api_name.clone(), u)).collect();
    let mut tiers = Tiers::default();
    let mut rows: Vec<AchRow> = achs
        .into_iter()
        .map(|mut a| {
            localize(&mut a.name, &mut a.description, a.local_name.take(), a.local_description.take());
            let mine = own.get(&a.api_name);
            let (tier, points) = match mine {
                Some(u) => (u.tier, u.points),
                None => (tier_for(a.global_percent), points_for(a.global_percent)),
            };
            if mine.is_some() {
                match tier {
                    Tier::Bronze => tiers.bronze += 1,
                    Tier::Silver => tiers.silver += 1,
                    Tier::Gold => tiers.gold += 1,
                }
            }
            AchRow {
                api_name: a.api_name,
                name: a.name,
                description: a.description,
                hidden: a.hidden,
                icon_url: icon(a.icon_url.as_deref()),
                icon_gray_url: icon(a.icon_gray_url.as_deref()),
                percent: a.global_percent,
                tier,
                points,
                unlocked_at: mine.map(|u| u.unlocked_at.clone()),
                note: mine.and_then(|u| u.note.clone()),
            }
        })
        .collect();
    rows.sort_by(|x, y| match (&x.unlocked_at, &y.unlocked_at) {
        (Some(a), Some(b)) => b.cmp(a),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => y.percent.unwrap_or(-1.0).total_cmp(&x.percent.unwrap_or(-1.0)),
    });
    GameDetail { game, tiers, achievements: rows }
}

/// Vitrin listesine kart vitrinini yerine koyar.
fn with_cards(mut sections: Vec<String>, pos: Option<usize>) -> Vec<String> {
    if let Some(i) = pos {
        sections.insert(i.min(sections.len()), "cards".into());
    }
    sections
}

pub fn build_profile(p: ProfileDb, tiers: Tiers, showcase: Vec<AchCard>, recent: Vec<AchCard>, platinums: Vec<GameCard>, rarest: Vec<AchCard>, cards: Vec<PlatinumCardDb>) -> ProfileView {
    let l = level_for(p.total_points);
    ProfileView {
        persona_name: p.persona_name,
        avatar_url: p.avatar_custom_url.or(p.avatar_url).filter(|u| !u.is_empty()),
        cover_url: p.cover_url,
        bio: p.bio,
        level: l.level,
        level_into: l.into,
        level_next: l.next,
        total_points: p.total_points,
        achievement_count: p.achievement_count,
        platinum_count: p.platinum_count,
        tiers,
        showcase,
        recent,
        platinums,
        show_in_leaderboard: p.show_in_leaderboard,
        sections: with_cards(p.sections, p.cards_pos),
        rarest,
        shelf: Vec::new(),
        cards: cards.into_iter().map(|row| PlatinumCard { app_id: app_id_of(&row.game_id), row }).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unlock(game: &str, api: &str, icon: Option<&str>) -> UnlockRowDb {
        UnlockRowDb {
            game_id: game.into(),
            api_name: api.into(),
            unlocked_at: "2026-12-01T10:00:00+00:00".into(),
            tier: Tier::Gold,
            points: 150,
            rarity_at_unlock: Some(2.0),
            note: Some("Üç gece uğraştım".into()),
            achievements: Some(AchEmbed { local_name: None,
                name: "Ad".into(),
                icon_url: icon.map(Into::into),
                global_percent: Some(1.5),
                games: Some(GameEmbed { name: "Oyun".into(), ..Default::default() }),
            }),
        }
    }

    fn profile_db() -> ProfileDb {
        ProfileDb {
            persona_name: "Örnek".into(),
            avatar_url: Some("https://avatars.steamstatic.com/a.jpg".into()),
            avatar_custom_url: Some("https://x.supabase.co/storage/v1/object/public/profile-media/u/avatar.webp?v=1".into()),
            cover_url: None,
            bio: None,
            total_points: 5780,
            achievement_count: 10,
            platinum_count: 1,
            showcase: vec![],
            show_in_leaderboard: true,
            sections: vec![],
            cards_pos: None,
        }
    }

    #[test]
    fn rarest_cards_follow_the_shown_percent_not_the_rarity_at_unlock() {
        let mut once_rare = unlock("steam:1", "X", None);
        once_rare.rarity_at_unlock = Some(1.0);
        once_rare.achievements.as_mut().unwrap().global_percent = Some(10.0);
        let mut now_rare = unlock("steam:1", "Y", None);
        now_rare.rarity_at_unlock = Some(2.0);
        now_rare.achievements.as_mut().unwrap().global_percent = Some(0.5);
        let mut unknown = unlock("steam:1", "Z", None);
        unknown.rarity_at_unlock = None;
        unknown.achievements.as_mut().unwrap().global_percent = None;
        let names: Vec<String> = rarest_cards(&[once_rare, unknown, now_rare], 2).into_iter().map(|c| c.api_name).collect();
        assert_eq!(names, vec!["Y", "X"]);
    }

    #[test]
    fn app_id_parses_steam_ids() {
        assert_eq!(app_id_of("steam:2694490"), 2694490);
        assert_eq!(app_id_of("epic:x"), 0);
    }

    #[test]
    fn profile_view_prefers_custom_avatar_and_computes_level() {
        let v = build_profile(profile_db(), Tiers::default(), vec![], vec![], vec![], vec![], vec![]);
        assert_eq!(v.avatar_url.as_deref(), Some("https://x.supabase.co/storage/v1/object/public/profile-media/u/avatar.webp?v=1"));
        let l = level_for(5780);
        assert_eq!((v.level, v.level_into, v.level_next), (l.level, l.into, l.next));
        let mut p = profile_db();
        p.avatar_custom_url = None;
        assert_eq!(build_profile(p, Tiers::default(), vec![], vec![], vec![], vec![], vec![]).avatar_url.as_deref(), Some("https://avatars.steamstatic.com/a.jpg"));
    }

    #[test]
    fn icon_urls_are_fixed() {
        let c = card_from(&unlock("steam:10", "A", Some("https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/10/x.jpg")));
        assert_eq!(c.icon_url.as_deref(), Some("https://shared.akamai.steamstatic.com/community_assets/images/apps/10/x.jpg"));
        assert_eq!((c.app_id, c.game_name.as_str(), c.percent), (10, "Oyun", Some(1.5)));
        assert_eq!(card_from(&unlock("steam:10", "A", Some(""))).icon_url, None);
    }

    #[test]
    fn game_row_treats_unknown_adult_as_false() {
        let row = UserGameDb { shelf_pos: None, rating: Some(9), review: Some("Harika".into()),
            game_id: "steam:5".into(),
            unlocked_count: 3,
            is_platinum: false,
            platinum_at: None,
            last_played: None,
            playtime_minutes: 60,
            hidden: true,
            games: Some(GameEmbed { name: "G".into(), external_id: Some("5".into()), achievement_count: Some(9), adult: None, header_url: None }),
        };
        let g = game_row_from(&row);
        assert_eq!((g.app_id, g.unlocked, g.total, g.adult, g.hidden), (5, 3, 9, false, true));
    }

    #[test]
    fn game_row_carries_the_store_header_image_and_ignores_empty_ones() {
        let mk = |h: Option<&str>| UserGameDb { shelf_pos: None, rating: Some(9), review: Some("Harika".into()),
            game_id: "steam:7".into(), unlocked_count: 0, is_platinum: false, platinum_at: None, last_played: None, playtime_minutes: 0, hidden: false,
            games: Some(GameEmbed { name: "G".into(), header_url: h.map(Into::into), ..Default::default() }),
        };
        assert_eq!(game_row_from(&mk(Some("https://x/h.jpg"))).header_url.as_deref(), Some("https://x/h.jpg"));
        assert_eq!(game_row_from(&mk(Some(""))).header_url, None);
        assert_eq!(game_row_from(&mk(None)).header_url, None);
    }

    #[test]
    fn game_detail_computes_tier_for_locked() {
        let game = game_row_from(&UserGameDb { shelf_pos: None, rating: Some(9), review: Some("Harika".into()), game_id: "steam:5".into(), unlocked_count: 1, is_platinum: false, platinum_at: None, last_played: None, playtime_minutes: 0, hidden: false, games: None });
        let ach = |n: &str, p: Option<f64>| AchievementDb { api_name: n.into(), name: n.into(), description: String::new(), hidden: false, icon_url: None, icon_gray_url: None, global_percent: p, local_name: None, local_description: None };
        assert_eq!((game.rating, game.review.as_deref()), (Some(9), Some("Harika")));
        let d = build_detail(game, vec![ach("L1", Some(3.0)), ach("L2", Some(40.0)), ach("U", Some(12.0))], vec![OwnUnlockDb { api_name: "U".into(), unlocked_at: "2026-01-01T00:00:00+00:00".into(), tier: Tier::Silver, points: 44, note: Some("Sonunda".into()) }]);
        let names: Vec<&str> = d.achievements.iter().map(|a| a.api_name.as_str()).collect();
        assert_eq!(names, vec!["U", "L2", "L1"]);
        let l1 = &d.achievements[2];
        assert_eq!((l1.tier, l1.points, l1.unlocked_at.is_none()), (Tier::Gold, points_for(Some(3.0)), true));
        assert_eq!((d.achievements[0].tier, d.achievements[0].points), (Tier::Silver, 44));
        assert_eq!(d.tiers, Tiers { bronze: 0, silver: 1, gold: 0 });
        assert_eq!(tier_for(Some(40.0)), d.achievements[1].tier);
    }
}
