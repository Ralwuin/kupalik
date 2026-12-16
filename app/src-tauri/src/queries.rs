//! Ana pencerenin okumaları: profil, başarım geçmişi, oyunlar, oyun ayrıntısı ve vitrin araması.
//! PostgREST tek yanıtta en fazla 1000 satır verir; 1000'i aşabilecek okumalar sayfalanır.

use crate::api::{Api, ApiError};
use crate::views::*;
use serde::de::DeserializeOwned;

pub const PAGE: usize = 1000;
const UNLOCK_SELECT: &str = "game_id,api_name,unlocked_at,tier,points,rarity_at_unlock,achievements(name,icon_url,global_percent,games(name))";
const USER_GAME_SELECT: &str = "game_id,unlocked_count,is_platinum,last_played,playtime_minutes,games(name,external_id,achievement_count,adult)";

/// PostgREST `in.(…)` listesi: her değer çift tırnakla, içindeki `"` ve `\` kaçışlı.
pub fn in_list(values: &[&str]) -> String {
    let quoted: Vec<String> = values.iter().map(|v| format!("\"{}\"", v.replace('\\', "\\\\").replace('"', "\\\""))).collect();
    format!("in.({})", quoted.join(","))
}

impl Api {
    async fn get_json<T: DeserializeOwned>(&self, path: &str) -> Result<T, ApiError> {
        self.send(self.http.get(self.rest(path))).await?.json().await.map_err(|_| ApiError::Server(200))
    }

    /// Bütün sayfaları sırayla okur (`Range: a-b`), bir sayfa 1000'den az dönünce durur.
    async fn get_all<T: DeserializeOwned>(&self, path: &str) -> Result<Vec<T>, ApiError> {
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

    pub async fn profile_view(&self) -> Result<ProfileView, ApiError> {
        let uid = self.user_id().await;
        let u = Self::enc(&uid);
        let rows: Vec<ProfileDb> = self
            .get_json(&format!(
                "profiles?id=eq.{u}&select=persona_name,avatar_url,avatar_custom_url,cover_url,bio,total_points,achievement_count,platinum_count,showcase,show_in_leaderboard"
            ))
            .await?;
        let p = rows.into_iter().next().ok_or(ApiError::Server(404))?;
        let tiers: Vec<Tiers> = self.rpc("profile_tiers", serde_json::json!({ "p_user": uid })).await?;
        let showcase = if p.showcase.is_empty() {
            vec![]
        } else {
            let games: Vec<&str> = p.showcase.iter().map(|s| s.game_id.as_str()).collect();
            let names: Vec<&str> = p.showcase.iter().map(|s| s.api_name.as_str()).collect();
            let found: Vec<UnlockRowDb> = self
                .get_json(&format!(
                    "user_achievements?user_id=eq.{u}&game_id={}&api_name={}&select={UNLOCK_SELECT}",
                    Self::enc(&in_list(&games)),
                    Self::enc(&in_list(&names))
                ))
                .await?;
            p.showcase
                .iter()
                .filter_map(|s| found.iter().find(|r| r.game_id == s.game_id && r.api_name == s.api_name).map(card_from))
                .collect()
        };
        let recent: Vec<UnlockRowDb> = self.get_json(&format!("user_achievements?user_id=eq.{u}&select={UNLOCK_SELECT}&order=unlocked_at.desc&limit=8")).await?;
        let plats: Vec<UserGameDb> = self
            .get_all(&format!("user_games?user_id=eq.{u}&is_platinum=is.true&select={USER_GAME_SELECT}&order=platinum_at.desc.nullslast,game_id"))
            .await?;
        let platinums = plats
            .iter()
            .map(|r| {
                let g = game_row_from(r);
                GameCard { game_id: g.game_id, app_id: g.app_id, name: g.name, adult: g.adult }
            })
            .collect();
        Ok(build_profile(p, tiers.into_iter().next().unwrap_or_default(), showcase, recent.iter().map(card_from).collect(), platinums))
    }

    pub async fn timeline(&self, tz: &str) -> Result<Vec<MonthCount>, ApiError> {
        let uid = self.user_id().await;
        self.rpc("profile_timeline", serde_json::json!({ "p_user": uid, "p_tz": tz })).await
    }

    pub async fn games_list(&self) -> Result<Vec<GameRow>, ApiError> {
        let u = Self::enc(&self.user_id().await);
        let rows: Vec<UserGameDb> = self.get_all(&format!("user_games?user_id=eq.{u}&select={USER_GAME_SELECT}&order=game_id")).await?;
        Ok(rows.iter().map(game_row_from).collect())
    }

    pub async fn game_detail(&self, game_id: &str) -> Result<GameDetail, ApiError> {
        let u = Self::enc(&self.user_id().await);
        let g = Self::enc(game_id);
        let rows: Vec<UserGameDb> = self.get_json(&format!("user_games?user_id=eq.{u}&game_id=eq.{g}&select={USER_GAME_SELECT}")).await?;
        let game = rows.first().map(game_row_from).ok_or(ApiError::Server(404))?;
        let achs: Vec<AchievementDb> = self
            .get_all(&format!("achievements?game_id=eq.{g}&select=api_name,name,description,hidden,icon_url,icon_gray_url,global_percent&order=api_name"))
            .await?;
        let own: Vec<OwnUnlockDb> = self
            .get_all(&format!("user_achievements?user_id=eq.{u}&game_id=eq.{g}&select=api_name,unlocked_at,tier,points&order=api_name"))
            .await?;
        Ok(build_detail(game, achs, own))
    }

    /// Kullanıcının açtığı başarımlar arasında adla arama (vitrin seçimi); boş sorgu → en son açılanlar.
    pub async fn search_unlocked(&self, query: &str, limit: u32) -> Result<Vec<AchCard>, ApiError> {
        let u = Self::enc(&self.user_id().await);
        let limit = limit.clamp(1, 30);
        let q = query.trim();
        let path = if q.is_empty() {
            format!("user_achievements?user_id=eq.{u}&select={UNLOCK_SELECT}&order=unlocked_at.desc&limit={limit}")
        } else {
            let select = UNLOCK_SELECT.replace("achievements(", "achievements!inner(");
            format!(
                "user_achievements?user_id=eq.{u}&select={select}&achievements.name={}&order=unlocked_at.desc&limit={limit}",
                Self::enc(&format!("ilike.*{q}*"))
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
    async fn search_unlocked_encodes_query() {
        let mut srv = mockito::Server::new_async().await;
        let m = srv
            .mock("GET", Matcher::Regex("^/rest/v1/user_achievements".into()))
            .match_query(Matcher::AllOf(vec![
                Matcher::UrlEncoded("achievements.name".into(), "ilike.*şeker %*".into()),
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
            .with_body(r#"[{"persona_name":"P","avatar_url":null,"avatar_custom_url":null,"cover_url":null,"bio":"b","total_points":0,"achievement_count":2,"platinum_count":0,"showcase":[{"game_id":"steam:2","api_name":"B"},{"game_id":"steam:1","api_name":"A"}],"show_in_leaderboard":true}]"#)
            .create_async()
            .await;
        srv.mock("POST", "/rest/v1/rpc/profile_tiers").with_body(r#"[{"bronze":1,"silver":1,"gold":0}]"#).create_async().await;
        let row = |g: &str, a: &str| format!(r#"{{"game_id":"{g}","api_name":"{a}","unlocked_at":"2026-01-01T00:00:00+00:00","tier":"bronze","points":15,"rarity_at_unlock":null,"achievements":{{"name":"{a}","icon_url":null,"global_percent":50,"games":{{"name":"G"}}}}}}"#);
        // Vitrin sorgusu (game_id=in…) ve son açılanlar (order=unlocked_at.desc) aynı tabloya gider.
        srv.mock("GET", Matcher::Regex("^/rest/v1/user_achievements.*game_id=in".into()))
            .with_body(format!("[{},{}]", row("steam:1", "A"), row("steam:2", "B")))
            .create_async()
            .await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/user_achievements.*order=unlocked_at".into())).with_body(format!("[{}]", row("steam:1", "A"))).create_async().await;
        srv.mock("GET", Matcher::Regex("^/rest/v1/user_games".into())).with_body("[]").create_async().await;
        let api = Api::new(&srv.url(), session());
        let v = api.profile_view().await.unwrap();
        assert_eq!(v.showcase.iter().map(|c| c.api_name.as_str()).collect::<Vec<_>>(), vec!["B", "A"]);
        assert_eq!(v.tiers, Tiers { bronze: 1, silver: 1, gold: 0 });
        assert_eq!(v.recent.len(), 1);
        assert_eq!(v.bio.as_deref(), Some("b"));
    }
}
