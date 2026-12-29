// Steam Web API istemcisi. fetch dışarıdan verilir (test edilebilirlik, Deno/Node uyumu).

export interface PlayerSummary { steamId: string; personaName: string; avatarUrl: string }
export interface OwnedGame { appId: number; name: string; playtimeMinutes: number; lastPlayed: Date | null; iconUrl: string | null }
export interface SchemaAchievement { apiName: string; name: string; description: string; hidden: boolean; iconUrl: string; iconGrayUrl: string }
/** Başarım metinlerinin istendiği diller. Çevirisi olmayan oyunda Steam kendisi İngilizcesini verir. */
export type SteamLang = 'turkish' | 'english' | 'spanish';
export interface PlayerAchievement { apiName: string; unlockedAt: Date }
/** Steam mağazası bilgisi: oyunun mağazadaki adı, içerik etiketleri, başlık görseli. */
export interface AppDetails { name: string; descriptors: number[]; headerUrl: string | null }

export type SteamErrorCode = 'GAME_DETAILS_PRIVATE' | 'NO_STATS' | 'RATE_LIMITED' | 'UPSTREAM';

export class SteamApiError extends Error {
  code: SteamErrorCode;
  constructor(code: SteamErrorCode, message: string) {
    super(message);
    this.name = 'SteamApiError';
    this.code = code;
  }
}

export interface SteamApi {
  getPlayerSummary(steamId: string): Promise<PlayerSummary>;
  getOwnedGames(steamId: string): Promise<OwnedGame[]>;
  getSchema(appId: number, lang?: SteamLang): Promise<SchemaAchievement[]>;
  getGlobalPercentages(appId: number): Promise<Map<string, number>>;
  getPlayerAchievements(steamId: string, appId: number): Promise<PlayerAchievement[]>;
  getGameName(appId: number): Promise<string>;
  /** Mağaza bilgisi; uygulama mağazada yoksa null. */
  getAppDetails(appId: number): Promise<AppDetails | null>;
}

const BASE = 'https://api.steampowered.com';
const fromUnix = (s: number): Date | null => (s ? new Date(s * 1000) : null);

// deno-lint-ignore no-explicit-any
type Json = any;

export function createSteamApi(opts: { apiKey: string; fetch: typeof fetch; storeTimeoutMs?: number }): SteamApi {
  async function call(path: string, params: Record<string, string | number>): Promise<{ status: number; body: Json }> {
    const url = new URL(`${BASE}/${path}`);
    url.searchParams.set('key', opts.apiKey);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    let res: Response;
    try {
      res = await opts.fetch(url.toString());
    } catch {
      // Ağ hatasının mesajı tam adresi (API anahtarı dahil) içerebilir: günlüklere sızmasın diye yutulur.
      throw new SteamApiError('UPSTREAM', `Network error on ${path}`);
    }
    if (res.status === 429) throw new SteamApiError('RATE_LIMITED', `Steam rate limit on ${path}`);
    if (res.status >= 500) throw new SteamApiError('UPSTREAM', `Steam ${res.status} on ${path}`);
    let body: Json = null;
    try {
      body = await res.json();
    } catch {
      if (res.ok) throw new SteamApiError('UPSTREAM', `Steam returned non-JSON on ${path}`);
    }
    return { status: res.status, body };
  }

  function okOrUpstream(r: { status: number }, path: string) {
    if (r.status >= 400) throw new SteamApiError('UPSTREAM', `Steam ${r.status} on ${path}`);
  }

  return {
    async getPlayerSummary(steamId) {
      const path = 'ISteamUser/GetPlayerSummaries/v2/';
      const r = await call(path, { steamids: steamId });
      okOrUpstream(r, path);
      const p = r.body?.response?.players?.[0];
      if (!p) throw new SteamApiError('UPSTREAM', `No Steam player ${steamId}`);
      return { steamId: String(p.steamid), personaName: String(p.personaname ?? ''), avatarUrl: String(p.avatarfull ?? '') };
    },

    async getOwnedGames(steamId) {
      const path = 'IPlayerService/GetOwnedGames/v1/';
      const r = await call(path, { steamid: steamId, include_appinfo: 1, include_played_free_games: 1 });
      okOrUpstream(r, path);
      const resp = r.body?.response;
      // Gizli "Oyun ayrıntıları": Steam boş bir response döner (game_count yok).
      if (!resp || resp.game_count === undefined) {
        throw new SteamApiError('GAME_DETAILS_PRIVATE', 'Steam game details are private');
      }
      return (resp.games ?? []).map((g: Json): OwnedGame => ({
        appId: Number(g.appid),
        name: String(g.name ?? ''),
        playtimeMinutes: Number(g.playtime_forever ?? 0),
        lastPlayed: fromUnix(Number(g.rtime_last_played ?? 0)),
        iconUrl: g.img_icon_url
          ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.img_icon_url}.jpg`
          : null,
      }));
    },

    async getSchema(appId, lang = 'turkish') {
      const path = 'ISteamUserStats/GetSchemaForGame/v2/';
      const r = await call(path, { appid: appId, l: lang });
      okOrUpstream(r, path);
      const list = r.body?.game?.availableGameStats?.achievements ?? [];
      return list.map((a: Json): SchemaAchievement => ({
        apiName: String(a.name),
        name: String(a.displayName ?? a.name),
        description: String(a.description ?? ''),
        hidden: Number(a.hidden) === 1,
        iconUrl: String(a.icon ?? ''),
        iconGrayUrl: String(a.icongray ?? ''),
      }));
    },

    async getGlobalPercentages(appId) {
      const path = 'ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/';
      const r = await call(path, { gameid: appId });
      okOrUpstream(r, path);
      const list = r.body?.achievementpercentages?.achievements ?? [];
      const out = new Map<string, number>();
      for (const a of list) {
        const p = Number(a.percent);
        if (Number.isFinite(p)) out.set(String(a.name), p);
      }
      return out;
    },

    async getPlayerAchievements(steamId, appId) {
      const path = 'ISteamUserStats/GetPlayerAchievements/v1/';
      const r = await call(path, { steamid: steamId, appid: appId });
      if (r.status === 403 || /not public/i.test(String(r.body?.playerstats?.error ?? ''))) {
        throw new SteamApiError('GAME_DETAILS_PRIVATE', 'Steam profile or game details are private');
      }
      if (r.status === 400 || r.body?.playerstats?.success === false) {
        throw new SteamApiError('NO_STATS', `App ${appId} has no stats`);
      }
      okOrUpstream(r, path);
      const list = r.body?.playerstats?.achievements ?? [];
      return list
        .filter((a: Json) => Number(a.achieved) === 1)
        .map((a: Json): PlayerAchievement => ({ apiName: String(a.apiname), unlockedAt: new Date(Number(a.unlocktime) * 1000) }));
    },
    async getAppDetails(appId) {
      // Mağaza API'si anahtar istemez; anahtar bu adrese hiç gönderilmez.
      const url = `https://store.steampowered.com/api/appdetails?appids=${appId}&l=turkish`;
      let res: Response;
      try {
        res = await opts.fetch(url, { signal: AbortSignal.timeout(opts.storeTimeoutMs ?? 3000) });
      } catch {
        throw new SteamApiError('UPSTREAM', 'Network error or timeout on appdetails');
      }
      if (res.status === 429) throw new SteamApiError('RATE_LIMITED', 'Steam store rate limit');
      if (!res.ok) throw new SteamApiError('UPSTREAM', `Steam store ${res.status}`);
      let body: Json = null;
      try {
        body = await res.json();
      } catch {
        throw new SteamApiError('UPSTREAM', 'Steam store returned non-JSON');
      }
      const entry = body?.[String(appId)];
      if (!entry?.success) return null;
      const data = entry.data ?? {};
      const ids = data.content_descriptors?.ids;
      return {
        name: typeof data.name === 'string' ? data.name.trim() : '',
        descriptors: Array.isArray(ids) ? ids.map(Number) : [],
        headerUrl: typeof data.header_image === 'string' && data.header_image.startsWith('https://') ? data.header_image : null,
      };
    },

    async getGameName(appId) {
      const path = 'ISteamUserStats/GetSchemaForGame/v2/';
      const r = await call(path, { appid: appId });
      okOrUpstream(r, path);
      return String(r.body?.game?.gameName ?? '');
    },
  };
}
