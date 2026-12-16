// Tauri köprüsünün sahtesi: komutlara örnek veriyle yanıt verir.
import type { AchCard, AchRow, GameDetail, GameRow, MonthCount, ProfileView } from "../main/api";

const icon = (app: number, hash: string) => `https://shared.akamai.steamstatic.com/community_assets/images/apps/${app}/${hash}.jpg`;
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

const cards: AchCard[] = [
  { gameId: "steam:2694490", appId: 2694490, gameName: "Path of Exile 2", apiName: "a1", name: "Faridun Kralı", iconUrl: icon(2694490, "64871c8bbd86a47a945b55e6d891d3c45c3d4596"), percent: 12.9, tier: "silver", points: 42, unlockedAt: ago(1) },
  { gameId: "steam:2694490", appId: 2694490, gameName: "Path of Exile 2", apiName: "a2", name: "Hazine Avcısı", iconUrl: icon(2694490, "3262dc7b924e408c631d5da2613cf0f1279902fd"), percent: 10.9, tier: "silver", points: 45, unlockedAt: ago(1.2) },
  { gameId: "steam:221040", appId: 221040, gameName: "Resident Evil 6", apiName: "a3", name: "Easy Pickings", iconUrl: icon(221040, "c70c2b441c1d63c92b720a33debc8d7590fb6fd6"), percent: 2.2, tier: "gold", points: 101, unlockedAt: ago(4) },
  { gameId: "steam:3527290", appId: 3527290, gameName: "PEAK", apiName: "a4", name: "Rekabetçi Oburluk Rozeti", iconUrl: icon(3527290, "7f147afe83d692cb9199f654945b0b631b48190d"), percent: 4.9, tier: "gold", points: 68, unlockedAt: ago(9) },
];
const showcase: AchCard[] = [
  { ...cards[2], apiName: "s1", name: "Chain-smoker", gameId: "steam:3949040", appId: 3949040, gameName: "Örnek", iconUrl: icon(3949040, "0b1fe9c007672d9fc8abf954e6882469756b5345"), percent: 0.3, tier: "gold" },
  { ...cards[2], apiName: "s2", name: "Saksı Değilim Ben", gameId: "steam:2073850", appId: 2073850, gameName: "THE FINALS", iconUrl: icon(2073850, "2a061aee264f7e12833b27c47284ec8c5ec33c0b"), percent: 0.5, tier: "gold" },
  { ...cards[2], apiName: "s3", name: "Anadolu'ya Gelmeyecektin", gameId: "steam:214950", appId: 214950, gameName: "Total War: ROME II", iconUrl: icon(214950, "50ebc8488f7cee0e615e371f1143e32c46c9d77b"), percent: 0.6, tier: "gold" },
  cards[2],
];
const plat = (appId: number, name: string, adult = false) => ({ gameId: `steam:${appId}`, appId, name, adult, headerUrl: null });

const profile: ProfileView = {
  personaName: "Örnek Oyuncu", avatarUrl: null, coverUrl: "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/1245620/library_hero.jpg",
  bio: "Nadir başarım avcısı. Platinleri sırayla topluyorum.",
  level: 143, levelInto: 1362, levelNext: 5780, totalPoints: 416002, achievementCount: 11826, platinumCount: 40,
  tiers: { bronze: 5607, silver: 5412, gold: 807 }, showcase, recent: cards,
  platinums: [plat(1, "How to Fish"), plat(288160, "The Room"), plat(2, "Gizli", true), plat(1091500, "Cyberpunk 2077"), plat(730, "Counter-Strike 2"),
    plat(1245620, "ELDEN RING"), plat(1172470, "Apex Legends"), plat(40800, "Super Meat Boy"), ...Array.from({ length: 32 }, (_, i) => plat(1000 + i, `Oyun ${i}`))],
  showInLeaderboard: true, sections: ["featured", "recent", "platinums"], rarest: [showcase[0], showcase[1], showcase[2], cards[2]],
};
const emptyProfile: ProfileView = { ...profile, coverUrl: null, bio: null, level: 1, levelInto: 0, levelNext: 100, totalPoints: 0, achievementCount: 0, platinumCount: 0,
  tiers: { bronze: 0, silver: 0, gold: 0 }, showcase: [], recent: [], platinums: [], sections: [], rarest: [] };

const Y: Record<number, number[]> = { 2013: [0,0,6,11,1,0,0,0,0,0,8,15], 2014: [0,1,0,1,12,2,2,5,0,0,12,188], 2015: [412,407,2,0,0,15,8,9,1,1,0,0], 2016: [6,5,0,0,8,9,57,369,31,24,82,39], 2017: [10,17,64,33,21,0,0,2,0,19,7,8], 2018: [69,5,3,8,0,5,1,0,0,2,3,0], 2019: [7,0,0,0,0,0,0,0,0,0,0,0], 2021: [0,0,0,0,0,9,1857,386,73,81,61,107], 2022: [82,58,52,59,81,47,94,55,54,42,73,106], 2023: [145,39,33,75,48,143,105,24,47,103,51,93], 2024: [53,120,58,25,55,326,58,43,20,29,20,100], 2025: [44,84,115,60,42,83,126,97,3494,81,6,6], 2026: [98,13,3,28,40,24,20,54,26,26,21,12] };
const timeline: MonthCount[] = Object.entries(Y).flatMap(([y, ms]) => ms.map((n, i) => ({ year: +y, month: i + 1, unlocks: n, platinums: (+y === 2026 && (i === 4 || i === 9)) || (+y === 2025 && i === 8) ? 1 : 0 })).filter((m) => m.unlocks > 0 || m.platinums > 0));

const gameNames: [number, string, number, number][] = [
  [2694490, "Path of Exile 2", 61, 112], [221040, "Resident Evil 6", 51, 51], [3527290, "PEAK", 18, 44], [1245620, "ELDEN RING", 42, 42], [730, "Counter-Strike 2", 1, 1],
  [1091500, "Cyberpunk 2077", 57, 57], [288160, "The Room", 10, 10], [2073850, "THE FINALS", 33, 89], [214950, "Total War: ROME II", 120, 312], [40800, "Super Meat Boy", 49, 49],
  [1172470, "Apex Legends", 0, 12], [570, "Dota 2", 0, 0], [413150, "Stardew Valley", 25, 40], [367520, "Hollow Knight", 40, 63], [1145360, "Hades", 49, 49],
  [892970, "Valheim", 4, 41], [105600, "Terraria", 88, 115], [250900, "The Binding of Isaac: Rebirth", 401, 637], [1794680, "Vampire Survivors", 204, 204], [1, "How to Fish", 12, 12],
];
const games: GameRow[] = gameNames.map(([appId, name, u, t], i) => ({ gameId: `steam:${appId}`, appId, name, unlocked: u, total: t, isPlatinum: t > 0 && u === t,
  lastPlayed: i < 15 ? ago(i * 9) : null, playtimeMinutes: 600 + i * 300, adult: false, headerUrl: null }));
games.push({ gameId: "steam:2", appId: 2, name: "Yetişkin Oyun", unlocked: 3, total: 20, isPlatinum: false, lastPlayed: ago(40), playtimeMinutes: 120, adult: true, headerUrl: null });

function detail(gameId: string): GameDetail {
  const g = games.find((x) => x.gameId === gameId) ?? games[0];
  const achs: AchRow[] = Array.from({ length: Math.min(g.total, 40) || 0 }, (_, i) => {
    const p = [62, 41, 18, 9.4, 3.2, 0.8][i % 6];
    const unlocked = i < g.unlocked;
    return { apiName: `A${i}`, name: i % 7 === 3 ? "Gizli başarım" : `Başarım ${i + 1}`, description: i % 7 === 3 ? "Hikâyede büyük bir sırrı ortaya çıkar." : "Bir görevi zorluk seviyesi en yüksekteyken tamamla.",
      hidden: i % 7 === 3, iconUrl: cards[i % 4].iconUrl, iconGrayUrl: cards[i % 4].iconUrl, percent: p,
      tier: p >= 25 ? "bronze" : p >= 5 ? "silver" : "gold", points: Math.round(15 * Math.sqrt(100 / p)), unlockedAt: unlocked ? ago(i * 3) : null };
  });
  const t = { bronze: 0, silver: 0, gold: 0 };
  achs.filter((a) => a.unlockedAt).forEach((a) => t[a.tier]++);
  return { game: g, tiers: t, achievements: achs };
}

let settings = { notifications: true, sound: true, volume: 0.7, autostart: true, showInLeaderboard: true as boolean | null };
const status = { signedIn: true, steamFound: true, privacyOk: true, importing: null, lastSync: Math.floor(Date.now() / 1000) - 120, nowPlaying: 2694490, error: null };

export function installMock(empty: boolean) {
  const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 250));
  const handlers: Record<string, (a: Record<string, unknown>) => unknown> = {
    get_status: () => status,
    get_profile: () => (empty ? emptyProfile : profile),
    get_timeline: () => (empty ? [] : timeline),
    get_games: () => (empty ? [] : games),
    get_game: (a) => detail(String(a.gameId)),
    search_unlocked: (a) => [...cards, ...showcase].filter((c) => c.name.toLocaleLowerCase("tr").includes(String(a.query).toLocaleLowerCase("tr"))),
    save_profile: () => null,
    upload_media: () => "https://example.invalid/cover.webp",
    remove_media: () => null,
    set_leaderboard_visible: (a) => { settings = { ...settings, showInLeaderboard: Boolean(a.visible) }; return null; },
    get_settings: () => settings,
    set_settings: (a) => { settings = a.view as typeof settings; return null; },
    get_app_info: () => ({ version: "0.2.0", update: "upToDate" }),
    sign_out: () => null,
    preview_sound: () => null,
  };
  (window as unknown as { __TAURI_EVENT_PLUGIN_INTERNALS__: unknown }).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: () => Math.floor(Math.random() * 1e9),
    unregisterCallback: () => {},
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      if (cmd.startsWith("plugin:event|")) return 1;
      if (cmd.startsWith("plugin:window|")) return null;
      const h = handlers[cmd];
      if (!h) throw `Önizlemede yok: ${cmd}`;
      return delay(h(args));
    },
  };
}
