// Tauri köprüsünün sahtesi: komutlara örnek veriyle yanıt verir.
import type { AchCard, AchRow, Extras, GameDetail, GameRow, MonthCount, ProfileView } from "../main/api";

const icon = (app: number, hash: string) => `https://shared.akamai.steamstatic.com/community_assets/images/apps/${app}/${hash}.jpg`;
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

const cards: AchCard[] = [
  { gameId: "steam:2694490", appId: 2694490, gameName: "Path of Exile 2", apiName: "a1", name: "Faridun Kralı", iconUrl: icon(2694490, "64871c8bbd86a47a945b55e6d891d3c45c3d4596"), percent: 12.9, tier: "silver", points: 42, unlockedAt: ago(1), note: "Üç gece uğraştım, sonunda oldu." },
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
  level: 58, levelInto: 410, levelNext: 2380, totalPoints: 69950, achievementCount: 3638, platinumCount: 9,
  tiers: { bronze: 5607, silver: 5412, gold: 807 }, showcase, recent: cards,
  platinums: [plat(1, "How to Fish"), plat(288160, "The Room"), plat(2, "Gizli Oyun"), plat(1091500, "Cyberpunk 2077"), plat(730, "Counter-Strike 2"),
    plat(1245620, "ELDEN RING"), plat(1172470, "Apex Legends"), plat(40800, "Super Meat Boy"), ...Array.from({ length: 32 }, (_, i) => plat(1000 + i, `Oyun ${i}`))],
  showInLeaderboard: true, sections: ["featured", "cards", "platinums", "recent"], shelf: [], cards: [], rarest: [showcase[0], showcase[1], showcase[2], cards[2]],
};
const emptyProfile: ProfileView = { ...profile, coverUrl: null, bio: null, level: 1, levelInto: 0, levelNext: 100, totalPoints: 0, achievementCount: 0, platinumCount: 0,
  tiers: { bronze: 0, silver: 0, gold: 0 }, showcase: [], recent: [], platinums: [], sections: [], rarest: [], cards: [] };

const Y: Record<number, number[]> = { 2015: [19,19,20,31,20,1,26,18,18,23,25,38], 2016: [31,23,11,7,25,40,22,20,29,1,17,28], 2017: [34,18,27,25,32,6,29,0,0,13,9,34], 2018: [31,4,33,7,20,17,23,33,30,26,31,28], 2019: [13,11,15,28,18,180,10,6,32,41,29,33], 2020: [41,20,2,14,35,1,22,25,17,32,30,54], 2021: [30,13,14,10,35,14,21,32,11,17,0,6], 2022: [14,27,38,21,25,24,37,34,25,7,34,27], 2023: [39,21,49,16,44,23,14,6,19,41,240,31], 2024: [0,31,29,14,13,21,46,7,16,41,15,16], 2025: [23,4,25,5,34,22,53,25,41,3,20,26], 2026: [46,0,35,30,43,31,22,14,4,24,19,50] };
const timeline: MonthCount[] = Object.entries(Y).flatMap(([y, ms]) => ms.map((n, i) => ({ year: +y, month: i + 1, unlocks: n, platinums: (+y === 2026 && (i === 4 || i === 9)) || (+y === 2025 && i === 8) ? 1 : 0 })).filter((m) => m.unlocks > 0 || m.platinums > 0));

const gameNames: [number, string, number, number][] = [
  [2694490, "Path of Exile 2", 61, 112], [221040, "Resident Evil 6", 51, 51], [3527290, "PEAK", 18, 44], [1245620, "ELDEN RING", 42, 42], [730, "Counter-Strike 2", 1, 1],
  [1091500, "Cyberpunk 2077", 57, 57], [288160, "The Room", 10, 10], [2073850, "THE FINALS", 33, 89], [214950, "Total War: ROME II", 120, 312], [40800, "Super Meat Boy", 49, 49],
  [1172470, "Apex Legends", 0, 12], [570, "Dota 2", 0, 0], [413150, "Stardew Valley", 25, 40], [367520, "Hollow Knight", 40, 63], [1145360, "Hades", 49, 49],
  [892970, "Valheim", 4, 41], [105600, "Terraria", 88, 115], [250900, "The Binding of Isaac: Rebirth", 401, 637], [1794680, "Vampire Survivors", 204, 204], [1, "How to Fish", 12, 12],
];
const games: GameRow[] = gameNames.map(([appId, name, u, t], i) => ({ gameId: `steam:${appId}`, appId, name, unlocked: u, total: t, isPlatinum: t > 0 && u === t, platinumAt: t > 0 && u === t ? ago(3) : null,
  lastPlayed: i < 15 ? ago(i * 9) : null, playtimeMinutes: 600 + i * 300, adult: false, headerUrl: null }));
games.push(...([[1174180, "Red Dead Redemption 2"], [292030, "The Witcher 3: Wild Hunt"], [620, "Portal 2"], [1086940, "Baldur's Gate 3"], [814380, "Sekiro"], [391540, "Undertale"]] as [number, string][]).map(([appId, name]): GameRow => ({ gameId: `steam:${appId}`, appId, name, unlocked: 0, total: 40, isPlatinum: false, platinumAt: null, lastPlayed: null, playtimeMinutes: 0, adult: false, headerUrl: null })));
games[3].platinumAt = new Date(new Date().setFullYear(new Date().getFullYear() - 3)).toISOString();
games.push(...([[379720, "DOOM"], [504230, "Celeste"], [268910, "Cuphead"], [632470, "Disco Elysium"], [753640, "Outer Wilds"], [264710, "Subnautica"], [374320, "DARK SOULS III"], [1888160, "ARMORED CORE VI"]] as [number, string][]).map(([appId, name], i): GameRow => ({ gameId: `steam:${appId}`, appId, name, unlocked: 30, total: 30, isPlatinum: true, platinumAt: ago(200 + i * 210), lastPlayed: ago(150 + i * 200), playtimeMinutes: 2400 + i * 500, adult: false, headerUrl: null })));
Object.assign(games[1], { rating: 7, review: "Kampanyası uzun ama arkadaşla oynayınca bambaşka bir oyun oluyor." });
games.push({ gameId: "steam:2", appId: 2, name: "The Witcher 3", unlocked: 3, total: 20, isPlatinum: false, lastPlayed: ago(40), playtimeMinutes: 120, adult: true, headerUrl: null });

function detail(gameId: string): GameDetail {
  const g = games.find((x) => x.gameId === gameId) ?? games[0];
  const achs: AchRow[] = Array.from({ length: g.total }, (_, i) => {
    const p = [62, 41, 18, 9.4, 3.2, 0.8][i % 6];
    const unlocked = i < g.unlocked;
    return { apiName: `A${i}`, name: i % 7 === 3 ? "Gizli başarım" : `Başarım ${i + 1}`, description: i % 7 === 3 ? "Hikâyede büyük bir sırrı ortaya çıkar." : "Bir görevi zorluk seviyesi en yüksekteyken tamamla.",
      hidden: i % 7 === 3, iconUrl: cards[i % 4].iconUrl, iconGrayUrl: cards[i % 4].iconUrl, percent: p,
      tier: p >= 25 ? "bronze" : p >= 5 ? "silver" : "gold", points: Math.round(15 * Math.sqrt(100 / p)), unlockedAt: unlocked ? ago(i * 3) : null, note: unlocked && i === 1 ? "Bunu ararken bütün haritayı üç kez dolaştım." : null };
  });
  const t = { bronze: 0, silver: 0, gold: 0 };
  achs.filter((a) => a.unlockedAt).forEach((a) => t[a.tier]++);
  return { game: g, tiers: t, achievements: achs };
}

const extras: Extras = {
  stats: { games: 214, completion: 41.6, remaining: 9120, perDay: 0.84 },
  hours: [180, 96, 60, 31, 12, 4, 4, 6, 18, 55, 90, 120, 140, 162, 171, 190, 205, 214, 260, 301, 344, 392, 351, 232], weekdays: [410, 395, 402, 431, 560, 780, 660],
};
const noExtras: Extras = { stats: { games: 0, completion: 0, remaining: 0, perDay: 0 }, hours: Array(24).fill(0), weekdays: Array(7).fill(0) };
const room = { hero: null as string | null, notes: {} as Record<string, string> };
let settings = { notifications: true, sound: true, volume: 0.7, autostart: true, language: "tr" };
let status = { signedIn: true, steamFound: true, privacyOk: true, importing: null as number | null, lastSync: Math.floor(Date.now() / 1000) - 120, nowPlaying: 2694490, error: null };

const SETUP: Record<string, Partial<typeof status>> = {
  giris: { signedIn: false },
  gizli: { privacyOk: false },
  aktarim: { importing: 128 },
};

export function installMock(empty: boolean, setup: string | null) {
  status = { ...status, ...(setup ? SETUP[setup] : {}) };
  const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 250));
  const handlers: Record<string, (a: Record<string, unknown>) => unknown> = {
    get_status: () => status,
    get_profile: () => ({ ...(empty ? emptyProfile : profile) }),
    get_timeline: () => (empty ? [] : timeline),
    get_extras: () => (empty ? noExtras : extras),
    get_games: () => (empty ? [] : games),
    get_game: (a) => detail(String(a.gameId)),
    get_progress: () => (Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`A${i}`, [{ current: 57, max: 100 }, { current: 0, max: 50 }, { current: 12345678, max: 20000000 }, null][i % 4]]).filter(([, p]) => p))),
    set_game_hidden: (a) => { const g = games.find((x) => x.gameId === a.gameId); if (g) g.hidden = Boolean(a.hidden); return null; },
    search_unlocked: (a) => [...cards, ...showcase].filter((c) => c.name.toLocaleLowerCase("tr").includes(String(a.query).toLocaleLowerCase("tr"))),
    save_profile: (a) => { const e = a.edit as { sections?: ProfileView["sections"]; shelf?: string[] }; if (e.sections) profile.sections = e.sections; if (e.shelf) profile.shelf = e.shelf; return null; },
    upload_media: () => "https://example.invalid/cover.webp",
    remove_media: () => null,
    set_platinum_card: (a) => {
      const g = games.find((x) => x.gameId === a.gameId)!;
      const old = profile.cards.find((c) => c.gameId === a.gameId);
      const rest = profile.cards.filter((c) => c !== old);
      profile.cards = a.note == null ? rest : [{ gameId: g.gameId, appId: g.appId, name: g.name, headerUrl: null, platinumAt: ago(3), startedAt: ago(120), playtimeMinutes: g.playtimeMinutes, no: 7, note: String(a.note) }, ...rest];
      if (!profile.sections.includes("cards")) profile.sections = [...profile.sections, "cards"];
      return null;
    },
    set_achievement_note: () => null,
    set_game_review: (a) => { const g = games.find((x) => x.gameId === a.gameId); if (g) Object.assign(g, { rating: a.rating, review: a.review || null }); return null; },
    get_room: () => (empty ? { hero: null, notes: {} } : room),
    set_room_note: (a) => { room.notes[String(a.gameId)] = String(a.note).trim(); return null; },
    set_room_hero: (a) => { room.hero = a.gameId as string | null; return null; },
    open_guide: () => null,
    save_card: () => null,
    get_settings: () => settings,
    set_settings: (a) => { settings = a.view as typeof settings; return null; },
    get_app_info: () => ({ version: "0.2.0", update: "upToDate" }),
    sign_out: () => null,
    unsent_count: () => 0,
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
