//! Ana pencerenin okumaları: profil, başarım geçmişi, oyunlar, oyun ayrıntısı ve vitrin araması.
//! PostgREST tek yanıtta en fazla 1000 satır verir; 1000'i aşabilecek okumalar sayfalanır.

use crate::api::{Api, ApiError, Totals};
use crate::views::*;
use serde::de::DeserializeOwned;

pub const PAGE: usize = 1000;
/// Profil görseli en fazla 5 MB (kova sınırıyla aynı).
pub const MAX_MEDIA_BYTES: usize = 5 * 1024 * 1024;
pub const BIO_MAX: usize = 160;
pub const SHOWCASE_MAX: usize = 4;
/// Başarım okumaları `shown_achievements` görünümünden: profilden gizlenen oyunlarınkiler gelmez.
fn unlock_select() -> String {
    format!("game_id,api_name,unlocked_at,tier,points,rarity_at_unlock,note,achievements(name{},icon_url,global_percent,games(name))", own_texts(false))
}

/// Seçilen dilin Steam metinleri; Türkçesi zaten `name` ve `description`. `select` listesine eklenir.
pub(crate) fn own_texts(description: bool) -> &'static str {
    use crate::i18n::pick;
    if description {
        pick("", ",local_name:name_en,local_description:description_en", ",local_name:name_es,local_description:description_es")
    } else {
        pick("", ",local_name:name_en", ",local_name:name_es")
    }
}

/// Başarım adında arama: Türkçe dışında, seçilen dilin sütununda da aranır (o dilde metni henüz gelmemiş olabilir).
fn search_filter(q: &str) -> String {
    let like = format!("*{}*", like_literal(q));
    let Some(col) = crate::i18n::pick(None, Some("name_en"), Some("name_es")) else {
        return format!("achievements.name={}", Api::enc(&format!("ilike.{like}")));
    };
    // `or=(…)` içindeki değer tırnaklıdır: virgül ve parantez metnin parçası kalır.
    let quoted = like.replace('\\', "\\\\").replace('"', "\\\"");
    format!("achievements.or={}", Api::enc(&format!("(name.ilike.\"{quoted}\",{col}.ilike.\"{quoted}\")")))
}

const USER_GAME_SELECT: &str = "game_id,unlocked_count,is_platinum,platinum_at,last_played,playtime_minutes,hidden,shelf_pos,rating,review,games(name,external_id,achievement_count,adult,header_url)";

/// PostgREST `in.(…)` listesi: her değer çift tırnakla, içindeki `"` ve `\` kaçışlı.
pub fn in_list(values: &[&str]) -> String {
    let quoted: Vec<String> = values.iter().map(|v| format!("\"{}\"", v.replace('\\', "\\\\").replace('"', "\\\""))).collect();
    format!("in.({})", quoted.join(","))
}

/// Arama metnindeki joker karakterler düz karakter sayılır.
pub fn like_literal(q: &str) -> String {
    // PostgREST `*`'ı `%`'e çevirir ve kaçışı yoktur: tek karakter jokeriyle (`_`) karşılanır.
    q.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_").replace('*', "_")
}

impl Api {
    async fn get_json<T: DeserializeOwned>(&self, path: &str) -> Result<T, ApiError> {
        self.send(self.http.get(self.rest(path))).await?.json().await.map_err(|_| ApiError::Server(200))
    }

    /// Bütün sayfaları sırayla okur (`Range: a-b`), bir sayfa 1000'den az dönünce durur.
    pub(crate) async fn get_all<T: DeserializeOwned>(&self, path: &str) -> Result<Vec<T>, ApiError> {
        let mut out = Vec::new();
        loop {
            let from = out.len();
            let req = self.http.get(self.rest(path)).header("Range-Unit", "items").header("Range", format!("{}-{}", from, from + PAGE - 1));
            let page: Vec<T> = self.send(req).await?.json().await.map_err(|_| ApiError::Server(200))?;
            let n = page.len();
            out.extend(page);
            if n < PAGE {
                return Ok(out);
            }
        }
    }

    async fn rpc<T: DeserializeOwned>(&self, name: &str, body: serde_json::Value) -> Result<T, ApiError> {
        let url = self.rest(&format!("rpc/{name}"));
        self.send(self.http.post(url).json(&body)).await?.json().await.map_err(|_| ApiError::Server(200))
    }

    async fn patch_profile(&self, body: serde_json::Value) -> Result<(), ApiError> {
        let uid = self.user_id().await;
        let url = self.rest(&format!("profiles?id=eq.{}", Self::enc(&uid)));
        match self.send(self.http.patch(url).json(&body)).await {
            Ok(_) => Ok(()),
            Err(ApiError::Invalid(m)) if m.contains("SHOWCASE_INVALID") => {
                Err(ApiError::Rejected("Vitrine yalnızca açtığın başarımları ekleyebilirsin.".into()))
            }
            Err(ApiError::Invalid(_)) => Err(ApiError::Rejected("Profil kaydedilemedi: tanıtım en fazla 160 karakter, vitrin en fazla 4 başarım olabilir.".into())),
            Err(e) => Err(e),
        }
    }

    pub async fn profile_view(&self) -> Result<ProfileView, ApiError> {
        let uid = self.user_id().await;
        let u = Self::enc(&uid);
        let rows: Vec<ProfileDb> = self
            .get_json(&format!(
                "profiles?id=eq.{u}&select=persona_name,avatar_url,avatar_custom_url,cover_url,bio,total_points,achievement_count,platinum_count,showcase,show_in_leaderboard,sections,cards_pos"
            ))
            .await?;
        let p = rows.into_iter().next().ok_or(ApiError::Server(404))?;
        let tiers: Vec<Tiers> = self.rpc("profile_tiers", serde_json::json!({ "p_user": uid })).await?;
        let select = unlock_select();
        let showcase = if p.showcase.is_empty() {
            vec![]
        } else {
            let games: Vec<&str> = p.showcase.iter().map(|s| s.game_id.as_str()).collect();
            let names: Vec<&str> = p.showcase.iter().map(|s| s.api_name.as_str()).collect();
            let found: Vec<UnlockRowDb> = self
                .get_json(&format!(
                    "shown_achievements?user_id=eq.{u}&game_id={}&api_name={}&select={select}",
                    Self::enc(&in_list(&games)),
                    Self::enc(&in_list(&names))
                ))
                .await?;
            p.showcase
                .iter()
                .filter_map(|s| found.iter().find(|r| r.game_id == s.game_id && r.api_name == s.api_name).map(card_from))
                .collect()
        };
        let recent: Vec<UnlockRowDb> = self.get_json(&format!("shown_achievements?user_id=eq.{u}&select={select}&order=unlocked_at.desc&limit=8")).await?;
        let plats: Vec<UserGameDb> = self
            .get_all(&format!("user_games?user_id=eq.{u}&is_platinum=is.true&hidden=is.false&select={USER_GAME_SELECT}&order=platinum_at.desc.nullslast,game_id"))
            .await?;
        let mut chosen: Vec<&UserGameDb> = plats.iter().filter(|r| r.shelf_pos.is_some()).collect();
        chosen.sort_by_key(|r| r.shelf_pos);
        let shelf = chosen.iter().map(|r| r.game_id.clone()).collect();
        let platinums = plats
            .iter()
            .map(|r| {
                let g = game_row_from(r);
                GameCard { game_id: g.game_id, app_id: g.app_id, name: g.name, adult: g.adult, header_url: g.header_url }
            })
            .collect();
        let rarest: Vec<UnlockRowDb> = self
            .get_json(&format!("shown_achievements?user_id=eq.{u}&rarity_at_unlock=not.is.null&select={select}&order=rarity_at_unlock.asc&limit=50"))
            .await?;
        let cards: Vec<PlatinumCardDb> = self.rpc("profile_cards", serde_json::json!({ "p_user": uid })).await?;
        let view = build_profile(
            p,
            tiers.into_iter().next().unwrap_or_default(),
            showcase,
            recent.iter().map(card_from).collect(),
            platinums,
            rarest_cards(&rarest, 4),
            cards,
        );
        Ok(ProfileView { shelf, ..view })
    }

    /// Platin kartını vitrine koyar ya da notunu yeniler; `None` vitrinden kaldırır.
    pub async fn set_platinum_card(&self, game_id: &str, note: Option<&str>) -> Result<(), ApiError> {
        match self.rpc::<bool>("set_platinum_card", serde_json::json!({ "p_game": game_id, "p_note": note })).await {
            Ok(_) => Ok(()),
            Err(ApiError::Invalid(m)) if m.contains("CARD_LIMIT") => Err(ApiError::Rejected("Vitrinde en çok 6 kart durur. Önce birini çıkar.".into())),
            Err(ApiError::Invalid(m)) if m.contains("CARD_INVALID") => Err(ApiError::Rejected("Yalnızca platin aldığın ve profilinden gizlemediğin oyunun kartı vitrine konur.".into())),
            Err(e) => Err(e),
        }
    }

    /// Açılmış başarımın notu; boş metin siler.
    pub async fn set_achievement_note(&self, game_id: &str, api_name: &str, note: &str) -> Result<(), ApiError> {
        match self.rpc::<bool>("set_achievement_note", serde_json::json!({ "p_game": game_id, "p_api": api_name, "p_note": note })).await {
            Ok(_) => Ok(()),
            Err(ApiError::Invalid(m)) if m.contains("NOTE_INVALID") => Err(ApiError::Rejected("Not kaydedilemedi: yalnızca açtığın başarıma, en fazla 140 karakter yazabilirsin.".into())),
            Err(e) => Err(e),
        }
    }

    /// Oyunun yıldızı (yarım yıldızlar: 1-10) ve yorumu; ikisi de boşsa değerlendirme silinir.
    pub async fn set_game_review(&self, game_id: &str, rating: Option<u8>, review: &str) -> Result<(), ApiError> {
        match self.rpc::<bool>("set_game_review", serde_json::json!({ "p_game": game_id, "p_rating": rating, "p_review": review })).await {
            Ok(_) => Ok(()),
            Err(ApiError::Invalid(m)) if m.contains("REVIEW_INVALID") => Err(ApiError::Rejected("Yorum kaydedilemedi: en fazla 500 karakter olabilir.".into())),
            Err(e) => Err(e),
        }
    }

    pub async fn room(&self) -> Result<RoomData, ApiError> {
        let uid = self.user_id().await;
        self.rpc("profile_room", serde_json::json!({ "p_user": uid })).await
    }

    /// Platin kitabının içindeki not; boş not siler.
    pub async fn set_room_note(&self, game_id: &str, note: &str) -> Result<(), ApiError> {
        self.room_write("set_room_note", serde_json::json!({ "p_game": game_id, "p_note": note }), "Not kaydedilemedi: yalnızca platin aldığın oyuna, en fazla 240 karakter yazabilirsin.").await
    }

    /// Şöminenin üstündeki oyun; `None`: en yeni platin.
    pub async fn set_room_hero(&self, game_id: Option<&str>) -> Result<(), ApiError> {
        self.room_write("set_room_hero", serde_json::json!({ "p_game": game_id }), "Baş köşeye yalnızca platin aldığın ve profilinden gizlemediğin bir oyun konur.").await
    }

    async fn room_write(&self, name: &str, body: serde_json::Value, refusal: &str) -> Result<(), ApiError> {
        match self.rpc::<bool>(name, body).await {
            Ok(_) => Ok(()),
            Err(ApiError::Invalid(m)) if m.contains("ROOM_INVALID") => Err(ApiError::Rejected(refusal.into())),
            Err(e) => Err(e),
        }
    }

    pub async fn timeline(&self, tz: &str) -> Result<Vec<MonthCount>, ApiError> {
        let uid = self.user_id().await;
        self.rpc("profile_timeline", serde_json::json!({ "p_user": uid, "p_tz": tz })).await
    }

    pub async fn extras(&self, tz: &str) -> Result<Extras, ApiError> {
        let uid = self.user_id().await;
        self.rpc("profile_extras", serde_json::json!({ "p_user": uid, "p_tz": tz })).await
    }

    pub async fn games_list(&self) -> Result<Vec<GameRow>, ApiError> {
        let u = Self::enc(&self.user_id().await);
        let rows: Vec<UserGameDb> = self.get_all(&format!("user_games?user_id=eq.{u}&select={USER_GAME_SELECT}&order=game_id")).await?;
        Ok(rows.iter().map(game_row_from).collect())
    }

    /// Oyunu profilden gizler ya da yeniden gösterir. Döner: profilin yeni toplamları.
    pub async fn set_game_hidden(&self, game_id: &str, hidden: bool) -> Result<Totals, ApiError> {
        #[derive(serde::Deserialize)]
        struct Row {
            total_points: u64,
            achievement_count: u64,
            platinum_count: u64,
        }
        let r: Row = self.rpc("set_game_hidden", serde_json::json!({ "p_game": game_id, "p_hidden": hidden })).await?;
        Ok(Totals { total_points: r.total_points, achievement_count: r.achievement_count, platinum_count: r.platinum_count })
    }

    /// Kullanıcının bütün başarımlarının sayısı, gizli oyunlar dahil (yalnızca sahibi böyle sayabilir).
    pub async fn unlock_count(&self) -> Result<u64, ApiError> {
        let uid = self.user_id().await;
        let url = self.rest(&format!("user_achievements?user_id=eq.{}&select=api_name&limit=1", Self::enc(&uid)));
        let res = self.send(self.http.get(url).header("Prefer", "count=exact")).await?;
        let total = res.headers().get("content-range").and_then(|v| v.to_str().ok()).and_then(|v| v.rsplit('/').next()?.parse().ok());
        total.ok_or(ApiError::Server(200))
    }

    /// Kullanıcının profilinden gizlediği oyunlar.
    pub async fn hidden_apps(&self) -> Result<Vec<u32>, ApiError> {
        #[derive(serde::Deserialize)]
        struct Row {
            game_id: String,
        }
        let uid = self.user_id().await;
        let rows: Vec<Row> = self.get_all(&format!("user_games?user_id=eq.{}&hidden=is.true&select=game_id&order=game_id", Self::enc(&uid))).await?;
        Ok(rows.iter().map(|r| app_id_of(&r.game_id)).collect())
    }

    pub async fn game_detail(&self, game_id: &str) -> Result<GameDetail, ApiError> {
        let u = Self::enc(&self.user_id().await);
        let g = Self::enc(game_id);
        let rows: Vec<UserGameDb> = self.get_json(&format!("user_games?user_id=eq.{u}&game_id=eq.{g}&select={USER_GAME_SELECT}")).await?;
        let game = rows.first().map(game_row_from).ok_or(ApiError::Server(404))?;
        let achs: Vec<AchievementDb> = self
            .get_all(&format!("achievements?game_id=eq.{g}&select=api_name,name,description,hidden,icon_url,icon_gray_url,global_percent{}&order=api_name", own_texts(true)))
            .await?;
        let own: Vec<OwnUnlockDb> = self
            .get_all(&format!("user_achievements?user_id=eq.{u}&game_id=eq.{g}&select=api_name,unlocked_at,tier,points,note&order=api_name"))
            .await?;
        Ok(build_detail(game, achs, own))
    }

    /// Görseli kullanıcının klasörüne yükler (`<uid>/cover.webp` ya da `avatar.webp`), adresi profile yazar ve döner.
    pub async fn upload_media(&self, kind: MediaKind, bytes: Vec<u8>) -> Result<String, ApiError> {
        if bytes.len() > MAX_MEDIA_BYTES {
            return Err(ApiError::TooLarge);
        }
        let uid = self.user_id().await;
        let path = format!("profile-media/{uid}/{}", kind.file());
        let req = self
            .http
            .post(format!("{}/storage/v1/object/{path}", self.base_url()))
            .header("x-upsert", "true")
            .header("content-type", "image/webp")
            .header("cache-control", "max-age=3600")
            .body(bytes);
        self.send(req).await.map_err(|e| match e {
            ApiError::Invalid(_) => ApiError::Rejected("Görsel yüklenemedi: yalnızca JPEG, PNG ya da WebP, en fazla 5 MB.".into()),
            e => e,
        })?;
        // Sürüm eki: aynı dosya adı yeniden yüklenince önbellekteki eski görsel gösterilmesin.
        let url = format!("{}/storage/v1/object/public/{path}?v={}", self.base_url(), chrono::Utc::now().timestamp());
        self.patch_profile(serde_json::json!({ kind.column(): url })).await?;
        Ok(url)
    }

    pub async fn remove_media(&self, kind: MediaKind) -> Result<(), ApiError> {
        let uid = self.user_id().await;
        self.patch_profile(serde_json::json!({ kind.column(): null })).await?;
        let url = format!("{}/storage/v1/object/profile-media/{uid}/{}", self.base_url(), kind.file());
        match self.send(self.http.delete(url)).await {
            // Dosya zaten yoksa (404, eski sürümlerde 400) sorun değil. Başka bir hata gizlenmez: görsel, adresini
            // bilenlere açık kalmasın diye kullanıcı yeniden deneyebilmeli.
            Ok(_) | Err(ApiError::Server(404)) | Err(ApiError::Invalid(_)) => Ok(()),
            Err(e) => Err(e),
        }
    }

    /// Tanıtım 160 karaktere, vitrin 4 öğeye kırpılır; boş tanıtım silinir.
    pub async fn update_profile(&self, edit: &ProfileEdit) -> Result<(), ApiError> {
        let mut body = serde_json::Map::new();
        if let Some(bio) = &edit.bio {
            let bio: String = bio.trim().chars().take(BIO_MAX).collect();
            body.insert("bio".into(), if bio.is_empty() { serde_json::Value::Null } else { bio.into() });
        }
        let showcase: Vec<serde_json::Value> = edit
            .showcase
            .iter()
            .take(SHOWCASE_MAX)
            .map(|s| serde_json::json!({ "game_id": s.game_id, "api_name": s.api_name }))
            .collect();
        body.insert("showcase".into(), showcase.into());
        if let Some(v) = edit.show_in_leaderboard {
            body.insert("show_in_leaderboard".into(), v.into());
        }
        if let Some(s) = &edit.sections {
            let rest: Vec<&String> = s.iter().filter(|t| *t != "cards").collect();
            body.insert("sections".into(), serde_json::json!(rest));
            body.insert("cards_pos".into(), serde_json::json!(s.iter().position(|t| t == "cards")));
        }
        // Raf önce: reddedilirse profilin geri kalanı da değişmemiş olur.
        if let Some(shelf) = &edit.shelf {
            if let Err(e) = self.rpc::<bool>("set_platinum_shelf", serde_json::json!({ "p_games": shelf })).await {
                return Err(match e {
                    ApiError::Invalid(m) if m.contains("SHELF_INVALID") => ApiError::Rejected("Platin rafına yalnızca platin aldığın ve profilinden gizlemediğin oyunlar konur, en fazla 5.".into()),
                    e => e,
                });
            }
        }
        self.patch_profile(body.into()).await
    }

    /// Kullanıcının açtığı başarımlar arasında adla arama (vitrin seçimi); boş sorgu → en son açılanlar.
    pub async fn search_unlocked(&self, query: &str, limit: u32) -> Result<Vec<AchCard>, ApiError> {
        let u = Self::enc(&self.user_id().await);
        let limit = limit.clamp(1, 30);
        let q = query.trim();
        let select = unlock_select();
        let path = if q.is_empty() {
            format!("shown_achievements?user_id=eq.{u}&select={select}&order=unlocked_at.desc&limit={limit}")
        } else {
            let select = select.replace("achievements(", "achievements!inner(");
            format!(
                "shown_achievements?user_id=eq.{u}&select={select}&{}&order=unlocked_at.desc&limit={limit}",
                search_filter(q)
            )
        };
        let rows: Vec<UnlockRowDb> = self.get_json(&path).await?;
        Ok(rows.iter().map(card_from).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::Session;
    use mockito::Matcher;

    fn session() -> Session {
        // Testte token yenilenmesin diye süre uzun; kullanıcı kimliği u1.
        Session { access_token: "a.eyJzdWIiOiJ1MSJ9.s".into(), refresh_token: "rt".into(), expires_at: chrono::Utc::now().timestamp() + 3600, user_id: "u1".into() }
    }

    fn game_json(i: usize) -> String {
        format!(r#"{{"game_id":"steam:{i}","unlocked_count":1,"is_platinum":false,"last_played":null,"playtime_minutes":5,"games":{{"name":"G{i}","external_id":"{i}","achievement_count":2,"adult":null}}}}"#)
    }

    #[tokio::test]
    async fn upload_media_puts_to_own_folder_and_saves_url() {
        let mut srv = mockito::Server::new_async().await;
        let put = srv
            .mock("POST", "/storage/v1/object/profile-media/u1/cover.webp")
            .match_header("x-upsert", "true")
            .match_header("content-type", "image/webp")
            .with_status(200)
            .with_body("{}")
            .create_async()
            .await;
        let prefix = format!("{}/storage/v1/object/public/profile-media/u1/cover.webp?v=", srv.url());
        let patch = srv
            .mock("PATCH", "/rest/v1/profiles?id=eq.u1")
            .match_body(Matcher::Regex(format!(r#""cover_url":"{}\d+""#, regex_escape(&prefix))))
            .with_status(204)
            .create_async()
            .await;
        let api = Api::new(&srv.url(), session());
        let url = api.upload_media(MediaKind::Cover, vec![1, 2, 3]).await.unwrap();
        assert!(url.starts_with(&prefix), "{url}");
        put.assert_async().await;
        patch.assert_async().await;
    }

    fn regex_escape(s: &str) -> String {
        s.chars().map(|c| if r"\.+*?()|[]{}^$".contains(c) { format!(r"\{c}") } else { c.to_string() }).collect()
    }

    #[tokio::test]
    async fn upload_over_5mb_is_rejected_without_request() {
        let mut srv = mockito::Server::new_async().await;
        let none = srv.mock("POST", Matcher::Any).expect(0).create_async().await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.upload_media(MediaKind::Avatar, vec![0; MAX_MEDIA_BYTES + 1]).await, Err(ApiError::TooLarge));
        none.assert_async().await;
    }

    #[tokio::test]
    async fn update_profile_trims_to_limits() {
        let mut srv = mockito::Server::new_async().await;
        let five: Vec<ShowcaseItem> = (0..5).map(|i| ShowcaseItem { game_id: format!("steam:{i}"), api_name: "A".into() }).collect();
        let expected_showcase: Vec<serde_json::Value> = (0..4).map(|i| serde_json::json!({ "game_id": format!("steam:{i}"), "api_name": "A" })).collect();
        let m = srv
            .mock("PATCH", "/rest/v1/profiles?id=eq.u1")
            .match_body(Matcher::Json(serde_json::json!({ "bio": "ğ".repeat(160), "showcase": expected_showcase, "show_in_leaderboard": false })))
            .with_status(204)
            .create_async()
            .await;
        let api = Api::new(&srv.url(), session());
        let edit = ProfileEdit { bio: Some("ğ".repeat(161)), showcase: five, show_in_leaderboard: Some(false), sections: None, shelf: None };
        api.update_profile(&edit).await.unwrap();
        m.assert_async().await;
    }

    #[tokio::test]
    async fn update_profile_writes_the_chosen_sections() {
        let mut srv = mockito::Server::new_async().await;
        let m = srv
            .mock("PATCH", "/rest/v1/profiles?id=eq.u1")
            .match_body(Matcher::PartialJson(serde_json::json!({ "sections": ["recent", "featured"], "cards_pos": 1 })))
            .with_status(204)
            .create_async()
            .await;
        let shelf = srv.mock("POST", "/rest/v1/rpc/set_platinum_shelf").match_body(Matcher::Json(serde_json::json!({ "p_games": ["steam:2", "steam:1"] }))).with_body("true").create_async().await;
        let api = Api::new(&srv.url(), session());
        let edit = ProfileEdit { bio: None, showcase: vec![], show_in_leaderboard: None, sections: Some(vec!["recent".into(), "cards".into(), "featured".into()]), shelf: Some(vec!["steam:2".into(), "steam:1".into()]) };
        api.update_profile(&edit).await.unwrap();
        shelf.assert_async().await;
        m.assert_async().await;
    }

    #[tokio::test]
    async fn showcase_invalid_maps_to_turkish_error() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("PATCH", "/rest/v1/profiles?id=eq.u1").with_status(400).with_body(r#"{"code":"P0001","message":"SHOWCASE_INVALID"}"#).create_async().await;
        let api = Api::new(&srv.url(), session());
        let edit = ProfileEdit { bio: None, showcase: vec![], show_in_leaderboard: None, sections: None, shelf: None };
        match api.update_profile(&edit).await {
            Err(ApiError::Rejected(msg)) => assert!(msg.contains("Vitrin"), "{msg}"),
            other => panic!("{other:?}"),
        }
    }

    #[tokio::test]
    async fn a_refused_platinum_card_says_why_in_turkish() {
        let mut srv = mockito::Server::new_async().await;
        let api = Api::new(&srv.url(), session());
        let ok = srv.mock("POST", "/rest/v1/rpc/set_platinum_card").match_body(Matcher::Json(serde_json::json!({ "p_game": "steam:1", "p_note": null }))).with_body("true").create_async().await;
        api.set_platinum_card("steam:1", None).await.unwrap();
        ok.assert_async().await;
        for (code, word) in [("CARD_LIMIT", "en çok 6"), ("CARD_INVALID", "platin")] {
            srv.mock("POST", "/rest/v1/rpc/set_platinum_card").with_status(400).with_body(format!(r#"{{"code":"P0001","message":"{code}"}}"#)).create_async().await;
            match api.set_platinum_card("steam:1", Some("not")).await {
                Err(ApiError::Rejected(m)) => assert!(m.contains(word), "{m}"),
                other => panic!("{other:?}"),
            }
        }
    }

    #[tokio::test]
    async fn notes_and_reviews_are_sent_and_refusals_are_explained() {
        let mut srv = mockito::Server::new_async().await;
        let api = Api::new(&srv.url(), session());
        let note = srv.mock("POST", "/rest/v1/rpc/set_achievement_note").match_body(Matcher::Json(serde_json::json!({ "p_game": "steam:1", "p_api": "A", "p_note": "Zordu" }))).with_body("true").create_async().await;
        api.set_achievement_note("steam:1", "A", "Zordu").await.unwrap();
        note.assert_async().await;
        let review = srv.mock("POST", "/rest/v1/rpc/set_game_review").match_body(Matcher::Json(serde_json::json!({ "p_game": "steam:1", "p_rating": 9, "p_review": "" }))).with_body("true").create_async().await;
        api.set_game_review("steam:1", Some(9), "").await.unwrap();
        review.assert_async().await;
        srv.mock("POST", "/rest/v1/rpc/set_achievement_note").with_status(400).with_body(r#"{"message":"NOTE_INVALID"}"#).create_async().await;
        srv.mock("POST", "/rest/v1/rpc/set_game_review").with_status(400).with_body(r#"{"message":"REVIEW_INVALID"}"#).create_async().await;
        assert!(matches!(api.set_achievement_note("steam:1", "A", "x").await, Err(ApiError::Rejected(m)) if m.contains("140")));
        assert!(matches!(api.set_game_review("steam:1", None, "x").await, Err(ApiError::Rejected(m)) if m.contains("500")));
    }

    #[tokio::test]
    async fn the_room_is_read_and_written_and_refusals_are_explained() {
        let mut srv = mockito::Server::new_async().await;
        let api = Api::new(&srv.url(), session());
        srv.mock("POST", "/rest/v1/rpc/profile_room").with_body(r#"{"hero":"steam:1","notes":{"steam:2":"Uzun gece"}}"#).create_async().await;
        let r = api.room().await.unwrap();
        assert_eq!((r.hero.as_deref(), r.notes["steam:2"].as_str()), (Some("steam:1"), "Uzun gece"));
        let note = srv.mock("POST", "/rest/v1/rpc/set_room_note").match_body(Matcher::Json(serde_json::json!({ "p_game": "steam:1", "p_note": "Selam" }))).with_body("true").create_async().await;
        api.set_room_note("steam:1", "Selam").await.unwrap();
        note.assert_async().await;
        let hero = srv.mock("POST", "/rest/v1/rpc/set_room_hero").match_body(Matcher::Json(serde_json::json!({ "p_game": null }))).with_body("true").create_async().await;
        api.set_room_hero(None).await.unwrap();
        hero.assert_async().await;
        srv.mock("POST", Matcher::Regex("set_room_".into())).with_status(400).with_body(r#"{"message":"ROOM_INVALID"}"#).create_async().await;
        assert!(matches!(api.set_room_note("steam:1", "x").await, Err(ApiError::Rejected(m)) if m.contains("240")));
        assert!(matches!(api.set_room_hero(Some("steam:9")).await, Err(ApiError::Rejected(m)) if m.starts_with("Baş köşeye")));
    }

    #[tokio::test]
    async fn a_refused_shelf_leaves_the_rest_of_the_profile_alone() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", "/rest/v1/rpc/set_platinum_shelf").with_status(400).with_body(r#"{"message":"SHELF_INVALID"}"#).create_async().await;
        let patch = srv.mock("PATCH", Matcher::Any).expect(0).create_async().await;
        let edit = ProfileEdit { bio: Some("Yeni".into()), showcase: vec![], show_in_leaderboard: None, sections: None, shelf: Some(vec!["steam:9".into()]) };
        let e = Api::new(&srv.url(), session()).update_profile(&edit).await.unwrap_err();
        assert!(matches!(e, ApiError::Rejected(ref m) if m.starts_with("Platin rafına")), "{e:?}");
        patch.assert_async().await;
    }

    #[tokio::test]
    async fn the_texts_come_in_the_chosen_language_and_fall_back_to_turkish() {
        crate::i18n::set_lang(crate::i18n::Lang::Es);
        let mut srv = mockito::Server::new_async().await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/user_games".into())).with_body(format!("[{}]", game_json(1))).create_async().await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/user_achievements".into())).with_body("[]").create_async().await;
        let row = |n: &str, own: &str| format!(r#"{{"api_name":"{n}","name":"Ad","description":"Açıklama","hidden":false,"icon_url":null,"icon_gray_url":null,"global_percent":null,{own}}}"#);
        srv.mock("GET", Matcher::Regex("^/rest/v1/achievements.*local_name:name_es,local_description:description_es".into()))
            .with_body(format!("[{},{}]", row("A", r#""local_name":"Nombre","local_description":"""#), row("B", r#""local_name":null,"local_description":null"#)))
            .create_async()
            .await;
        let d = Api::new(&srv.url(), session()).game_detail("steam:1").await.unwrap();
        let texts: Vec<(&str, &str)> = d.achievements.iter().map(|a| (a.name.as_str(), a.description.as_str())).collect();
        assert_eq!(texts, [("Nombre", ""), ("Ad", "Açıklama")]);
        assert!(unlock_select().contains("achievements(name,local_name:name_es,"));
    }

    #[test]
    fn a_search_looks_in_the_chosen_language_too() {
        crate::i18n::set_lang(crate::i18n::Lang::En);
        let f = url::form_urlencoded::parse(search_filter(r#"a,"b" 5%"#).as_bytes()).into_owned().collect::<Vec<_>>();
        // tests/db/hidden.test.ts aynı biçimi gerçek sunucuda dener.
        assert_eq!(f, [("achievements.or".to_string(), r#"(name.ilike."*a,\"b\" 5\\%*",name_en.ilike."*a,\"b\" 5\\%*")"#.to_string())]);
    }

    #[test]
    fn in_list_quotes_values() {
        assert_eq!(in_list(&["steam:1", r#"a"b"#]), r#"in.("steam:1","a\"b")"#);
    }

    #[tokio::test]
    async fn games_list_pages_past_1000() {
        let mut srv = mockito::Server::new_async().await;
        let page1 = format!("[{}]", (0..1000).map(game_json).collect::<Vec<_>>().join(","));
        let page2 = format!("[{}]", (1000..1250).map(game_json).collect::<Vec<_>>().join(","));
        srv.mock("GET", Matcher::Regex("^/rest/v1/user_games".into())).match_header("range", "0-999").with_body(page1).create_async().await;
        let second = srv.mock("GET", Matcher::Regex("^/rest/v1/user_games".into())).match_header("range", "1000-1999").with_body(page2).create_async().await;
        let api = Api::new(&srv.url(), session());
        let rows = api.games_list().await.unwrap();
        assert_eq!(rows.len(), 1250);
        assert_eq!(rows[1249].name, "G1249");
        second.assert_async().await;
    }

    #[tokio::test]
    async fn timeline_parses_rpc_rows() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", "/rest/v1/rpc/profile_timeline")
            .match_body(Matcher::Json(serde_json::json!({ "p_user": "u1", "p_tz": "Europe/Istanbul" })))
            .with_body(r#"[{"year":2026,"month":12,"unlocks":12,"platinums":1}]"#)
            .create_async()
            .await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.timeline("Europe/Istanbul").await.unwrap(), vec![MonthCount { year: 2026, month: 12, unlocks: 12, platinums: 1 }]);
    }

    #[tokio::test]
    async fn hiding_a_game_reports_the_new_totals() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", "/rest/v1/rpc/set_game_hidden")
            .match_body(Matcher::Json(serde_json::json!({ "p_game": "steam:5", "p_hidden": true })))
            .with_body(r#"{"total_points":20,"achievement_count":1,"platinum_count":0}"#)
            .create_async()
            .await;
        let t = Api::new(&srv.url(), session()).set_game_hidden("steam:5", true).await.unwrap();
        assert_eq!((t.total_points, t.achievement_count, t.platinum_count), (20, 1, 0));
    }

    #[tokio::test]
    async fn the_own_count_covers_hidden_games_and_comes_from_the_range_header() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/user_achievements".into()))
            .match_header("prefer", "count=exact")
            .with_status(206)
            .with_header("content-range", "0-0/12345")
            .with_body(r#"[{"api_name":"A"}]"#)
            .create_async()
            .await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/user_games.*hidden=is.true".into())).with_body(r#"[{"game_id":"steam:5"}]"#).create_async().await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.unlock_count().await.unwrap(), 12345);
        assert_eq!(api.hidden_apps().await.unwrap(), vec![5]);
    }

    #[tokio::test]
    async fn extras_reach_the_window_in_camel_case() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("POST", "/rest/v1/rpc/profile_extras")
            .match_body(Matcher::Json(serde_json::json!({ "p_user": "u1", "p_tz": "UTC" })))
            .with_body(r#"{"stats":{"games":3,"completion":41.2,"remaining":9,"per_day":1.5},"hours":[1],"weekdays":[2]}"#)
            .create_async()
            .await;
        let v = serde_json::to_value(Api::new(&srv.url(), session()).extras("UTC").await.unwrap()).unwrap();
        assert_eq!(v["stats"]["perDay"], 1.5);
    }

    #[tokio::test]
    async fn search_unlocked_encodes_query() {
        let mut srv = mockito::Server::new_async().await;
        let m = srv
            .mock("GET", Matcher::Regex("^/rest/v1/shown_achievements".into()))
            .match_query(Matcher::AllOf(vec![
                Matcher::UrlEncoded("achievements.name".into(), "ilike.*şeker \\%*".into()),
                Matcher::UrlEncoded("user_id".into(), "eq.u1".into()),
                Matcher::UrlEncoded("limit".into(), "30".into()),
            ]))
            .with_body("[]")
            .create_async()
            .await;
        let api = Api::new(&srv.url(), session());
        assert_eq!(api.search_unlocked("şeker %", 99).await.unwrap(), vec![]);
        m.assert_async().await;
    }

    #[tokio::test]
    async fn profile_view_keeps_showcase_order() {
        let mut srv = mockito::Server::new_async().await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/profiles".into()))
            .with_body(r#"[{"persona_name":"P","avatar_url":null,"avatar_custom_url":null,"cover_url":null,"bio":"b","total_points":0,"achievement_count":2,"platinum_count":0,"showcase":[{"game_id":"steam:2","api_name":"B"},{"game_id":"steam:1","api_name":"A"}],"show_in_leaderboard":true,"sections":["rarest","featured"],"cards_pos":1}]"#)
            .create_async()
            .await;
        srv.mock("POST", "/rest/v1/rpc/profile_cards")
            .match_body(Matcher::Json(serde_json::json!({ "p_user": "u1" })))
            .with_body(r#"[{"game_id":"steam:9","name":"Oyun","header_url":null,"platinum_at":"2026-05-01T10:00:00+00:00","started_at":null,"playtime_minutes":5,"no":null,"note":"Bir daha asla"}]"#)
            .create_async()
            .await;
        srv.mock("POST", "/rest/v1/rpc/profile_tiers").with_body(r#"[{"bronze":1,"silver":1,"gold":0}]"#).create_async().await;
        let row = |g: &str, a: &str| format!(r#"{{"game_id":"{g}","api_name":"{a}","unlocked_at":"2026-01-01T00:00:00+00:00","tier":"bronze","points":15,"rarity_at_unlock":null,"achievements":{{"name":"{a}","icon_url":null,"global_percent":50,"games":{{"name":"G"}}}}}}"#);
        // Vitrin sorgusu (game_id=in…) ve son açılanlar (order=unlocked_at.desc) aynı tabloya gider.
        srv.mock("GET", Matcher::Regex("^/rest/v1/shown_achievements.*game_id=in".into()))
            .with_body(format!("[{},{}]", row("steam:1", "A"), row("steam:2", "B")))
            .create_async()
            .await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/shown_achievements.*order=unlocked_at".into())).with_body(format!("[{}]", row("steam:1", "A"))).create_async().await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/shown_achievements.*order=rarity_at_unlock.asc".into()))
            .with_body(format!("[{},{}]", row("steam:2", "B"), row("steam:1", "A")))
            .create_async()
            .await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/user_games".into()))
            .with_body(r#"[{"game_id":"steam:1","last_played":null,"games":null},{"game_id":"steam:2","last_played":null,"shelf_pos":1,"games":null},{"game_id":"steam:3","last_played":null,"shelf_pos":0,"games":null}]"#)
            .create_async()
            .await;
        let api = Api::new(&srv.url(), session());
        let v = api.profile_view().await.unwrap();
        assert_eq!(v.showcase.iter().map(|c| c.api_name.as_str()).collect::<Vec<_>>(), vec!["B", "A"]);
        assert_eq!(v.tiers, Tiers { bronze: 1, silver: 1, gold: 0 });
        assert_eq!(v.shelf, vec!["steam:3".to_string(), "steam:2".to_string()]);
        assert_eq!(v.recent.len(), 1);
        assert_eq!(v.bio.as_deref(), Some("b"));
        let c = serde_json::to_value(&v.cards).unwrap();
        assert_eq!(c[0]["appId"], 9);
        assert_eq!(c[0]["platinumAt"], "2026-05-01T10:00:00+00:00");
        assert_eq!(c[0]["note"], "Bir daha asla");
        assert_eq!(v.sections, vec!["rarest".to_string(), "cards".to_string(), "featured".to_string()]);
        assert_eq!(v.rarest.iter().map(|c| c.api_name.as_str()).collect::<Vec<_>>(), vec!["B", "A"]);
    }

    #[test]
    fn search_text_is_matched_literally() {
        assert_eq!(like_literal("100%"), "100\\%");
        assert_eq!(like_literal("a_b"), "a\\_b");
        assert_eq!(like_literal("c\\d"), "c\\\\d");
        assert_eq!(like_literal("5*"), "5_");
    }

    #[tokio::test]
    async fn a_photo_that_could_not_be_deleted_is_reported() {
        for (status, ok) in [(200, true), (404, true), (400, true), (500, false)] {
            let mut srv = mockito::Server::new_async().await;
            srv.mock("PATCH", Matcher::Regex("^/rest/v1/profiles".into())).with_status(204).create_async().await;
            srv.mock("DELETE", "/storage/v1/object/profile-media/u1/avatar.webp").with_status(status).with_body("{}").create_async().await;
            let a = Api::new(&srv.url(), session());
            assert_eq!(a.remove_media(MediaKind::Avatar).await.is_ok(), ok, "{status}");
        }
    }
}
