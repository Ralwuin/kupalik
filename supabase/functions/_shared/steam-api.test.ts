import { createSteamApi, SteamApiError } from './steam-api.ts';

type Reply = { status?: number; body: unknown };

/** Fake fetch: routes by the Steam interface/method in the URL path. Records requested URLs. */
function fakeFetch(routes: Record<string, Reply>) {
  const calls: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new Error(`unexpected request ${url}`);
    const r = routes[key];
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
  return { fn, calls };
}

const api = (routes: Record<string, Reply>) => {
  const f = fakeFetch(routes);
  return { steam: createSteamApi({ apiKey: 'KEY', fetch: f.fn }), calls: f.calls };
};

async function errorCode(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(SteamApiError);
    return (e as SteamApiError).code;
  }
  throw new Error('expected a SteamApiError');
}

test('getOwnedGames maps fields', async () => {
  const { steam } = api({
    'GetOwnedGames': { body: { response: { game_count: 1, games: [
      { appid: 367520, name: 'Hollow Knight', playtime_forever: 600, rtime_last_played: 1700000000, img_icon_url: 'abc' },
    ] } } },
  });
  expect(await steam.getOwnedGames('76561198000000000')).toEqual([{
    appId: 367520, name: 'Hollow Knight', playtimeMinutes: 600,
    lastPlayed: new Date(1700000000 * 1000),
    iconUrl: 'https://media.steampowered.com/steamcommunity/public/images/apps/367520/abc.jpg',
  }]);
});

test('getOwnedGames maps never-played and icon-less games to null', async () => {
  const { steam } = api({
    'GetOwnedGames': { body: { response: { game_count: 1, games: [
      { appid: 10, name: 'X', playtime_forever: 0, rtime_last_played: 0, img_icon_url: '' },
    ] } } },
  });
  const [g] = await steam.getOwnedGames('1');
  expect(g.lastPlayed).toBeNull();
  expect(g.iconUrl).toBeNull();
});

test('getOwnedGames throws GAME_DETAILS_PRIVATE when response is empty', async () => {
  const { steam } = api({ 'GetOwnedGames': { body: { response: {} } } });
  expect(await errorCode(steam.getOwnedGames('1'))).toBe('GAME_DETAILS_PRIVATE');
});

test('getOwnedGames returns [] for a public profile with zero games', async () => {
  const { steam } = api({ 'GetOwnedGames': { body: { response: { game_count: 0 } } } });
  expect(await steam.getOwnedGames('1')).toEqual([]);
});

test('getSchema returns [] when game has no achievements', async () => {
  const { steam } = api({ 'GetSchemaForGame': { body: { game: {} } } });
  expect(await steam.getSchema(10)).toEqual([]);
});

test('getSchema maps hidden flag and missing description', async () => {
  const { steam } = api({ 'GetSchemaForGame': { body: { game: { availableGameStats: { achievements: [
    { name: 'ACH_A', displayName: 'Saf Rüya', hidden: 1, icon: 'https://i/a.jpg', icongray: 'https://i/ag.jpg' },
    { name: 'ACH_B', displayName: 'Sessiz Ova', hidden: 0, description: 'Hiç ölmeden geç.', icon: 'https://i/b.jpg', icongray: 'https://i/bg.jpg' },
  ] } } } } });
  expect(await steam.getSchema(367520)).toEqual([
    { apiName: 'ACH_A', name: 'Saf Rüya', description: '', hidden: true, iconUrl: 'https://i/a.jpg', iconGrayUrl: 'https://i/ag.jpg' },
    { apiName: 'ACH_B', name: 'Sessiz Ova', description: 'Hiç ölmeden geç.', hidden: false, iconUrl: 'https://i/b.jpg', iconGrayUrl: 'https://i/bg.jpg' },
  ]);
});

test('getGlobalPercentages parses string percents', async () => {
  const { steam } = api({ 'GetGlobalAchievementPercentagesForApp': { body: { achievementpercentages: { achievements: [
    { name: 'A', percent: '12.5' }, { name: 'B', percent: 0.8 },
  ] } } } });
  expect(await steam.getGlobalPercentages(10)).toEqual(new Map([['A', 12.5], ['B', 0.8]]));
});

test('getPlayerAchievements keeps only achieved', async () => {
  const { steam } = api({ 'GetPlayerAchievements': { body: { playerstats: { success: true, achievements: [
    { apiname: 'A', achieved: 1, unlocktime: 1700000000 },
    { apiname: 'B', achieved: 0, unlocktime: 0 },
  ] } } } });
  expect(await steam.getPlayerAchievements('1', 10)).toEqual([{ apiName: 'A', unlockedAt: new Date(1700000000 * 1000) }]);
});

test('getPlayerAchievements throws NO_STATS on 400', async () => {
  const { steam } = api({ 'GetPlayerAchievements': { status: 400, body: { playerstats: { error: 'Requested app has no stats', success: false } } } });
  expect(await errorCode(steam.getPlayerAchievements('1', 10))).toBe('NO_STATS');
});

test('429 → RATE_LIMITED, 500 → UPSTREAM', async () => {
  expect(await errorCode(api({ 'GetSchemaForGame': { status: 429, body: {} } }).steam.getSchema(1))).toBe('RATE_LIMITED');
  expect(await errorCode(api({ 'GetOwnedGames': { status: 500, body: {} } }).steam.getOwnedGames('1'))).toBe('UPSTREAM');
});

test('getPlayerSummary maps name and full avatar', async () => {
  const { steam } = api({ 'GetPlayerSummaries': { body: { response: { players: [
    { steamid: '76561198000000000', personaname: 'Elif', avatarfull: 'https://a/full.jpg' },
  ] } } } });
  expect(await steam.getPlayerSummary('76561198000000000')).toEqual({ steamId: '76561198000000000', personaName: 'Elif', avatarUrl: 'https://a/full.jpg' });
});

test('sends key and the language, Turkish unless told', async () => {
  const { steam, calls } = api({ 'GetSchemaForGame': { body: { game: {} } } });
  await steam.getSchema(367520);
  expect(calls[0]).toContain('key=KEY');
  expect(calls[0]).toContain('l=turkish');
  expect(calls[0]).toContain('appid=367520');
  await steam.getSchema(367520, 'spanish');
  expect(calls[1]).toContain('l=spanish');
});

test('getPlayerAchievements throws GAME_DETAILS_PRIVATE when the profile is not public', async () => {
  const { steam } = api({ 'GetPlayerAchievements': { status: 403, body: { playerstats: { error: 'Profile is not public', success: false } } } });
  expect(await errorCode(steam.getPlayerAchievements('1', 10))).toBe('GAME_DETAILS_PRIVATE');
});

test('a network failure becomes UPSTREAM and never carries the API key', async () => {
  const failing = (async (url: string) => { throw new TypeError(`error sending request for url (${url})`); }) as unknown as typeof fetch;
  const steam = createSteamApi({ apiKey: 'SECRETKEY', fetch: failing });
  try {
    await steam.getSchema(1);
    throw new Error('expected failure');
  } catch (e) {
    expect(e).toBeInstanceOf(SteamApiError);
    expect((e as SteamApiError).code).toBe('UPSTREAM');
    expect(String((e as Error).message)).not.toContain('SECRETKEY');
    expect(String((e as Error).stack)).not.toContain('SECRETKEY');
  }
});

test('getGameName reads gameName from the schema response', async () => {
  const { steam } = api({ 'GetSchemaForGame': { body: { game: { gameName: 'Hollow Knight', availableGameStats: {} } } } });
  expect(await steam.getGameName(367520)).toBe('Hollow Knight');
  const empty = api({ 'GetSchemaForGame': { body: { game: {} } } });
  expect(await empty.steam.getGameName(1)).toBe('');
});

test('getAppDetails reads the store name, header image and content descriptors without the API key', async () => {
  const { steam, calls } = api({ 'store.steampowered.com/api/appdetails': { body: { 570: { success: true, data: { name: 'Resident Evil 4', header_image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/570/abc/header.jpg?t=1', content_descriptors: { ids: [1, 5], notes: null } } } } } });
  expect(await steam.getAppDetails(570)).toEqual({ name: 'Resident Evil 4', descriptors: [1, 5], headerUrl: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/570/abc/header.jpg?t=1' });
  expect(calls[0]).toContain('appids=570');
  expect(calls[0]).not.toContain('KEY');
});

test('getAppDetails returns null for removed apps and empty values when fields are missing', async () => {
  expect(await api({ 'appdetails': { body: { 9: { success: false } } } }).steam.getAppDetails(9)).toBeNull();
  expect(await api({ 'appdetails': { body: { 8: { success: true, data: {} } } } }).steam.getAppDetails(8)).toEqual({ name: '', descriptors: [], headerUrl: null });
});

test('getAppDetails maps 429 to RATE_LIMITED', async () => {
  expect(await errorCode(api({ 'appdetails': { status: 429, body: null } }).steam.getAppDetails(1))).toBe('RATE_LIMITED');
});

test('a hung store request gives up as UPSTREAM instead of blocking', async () => {
  const hung = ((_: unknown, init?: RequestInit) => new Promise((_r, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  })) as typeof fetch;
  const steam = createSteamApi({ apiKey: 'KEY', fetch: hung, storeTimeoutMs: 50 });
  expect(await errorCode(steam.getAppDetails(1))).toBe('UPSTREAM');
});
