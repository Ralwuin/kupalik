import { syncLibrary, syncGamesBatch } from './sync.ts';
import { pointsFor } from './scoring.ts';
import { FakeRepo } from './testing/fake-repo.ts';
import { FakeSteam, owned } from './testing/fake-steam.ts';

const U = 'user-1';
const SID = '76561198000000000';
const T0 = new Date('2026-12-15T12:00:00Z');
const days = (n: number) => new Date(T0.getTime() + n * 86_400_000);
const at = (iso: string) => new Date(iso);

function setup(steamData: ConstructorParameters<typeof FakeSteam>[0], now = () => T0) {
  const repo = new FakeRepo();
  const steam = new FakeSteam(steamData);
  return { repo, steam, deps: { repo, steam, now } };
}

test('syncLibrary marks all owned games pending', async () => {
  const { deps } = setup({ owned: [owned(1), owned(2), owned(3)] });
  expect(await syncLibrary(deps, U, SID)).toEqual({ pending: 3 });
});

test('syncLibrary surfaces GAME_DETAILS_PRIVATE and writes nothing', async () => {
  const { deps, repo } = setup({ owned: 'private' });
  await expect(syncLibrary(deps, U, SID)).rejects.toMatchObject({ code: 'GAME_DETAILS_PRIVATE' });
  expect(repo.games.size).toBe(0);
  expect(repo.userGames.size).toBe(0);
});

test('batch scores unlocks with tier, points and frozen rarity', async () => {
  const { deps, repo } = setup({
    owned: [owned(10)],
    schemas: { 10: ['A', 'B', 'C'] },
    percents: { 10: { A: 60, B: 1, C: 30 } },
    player: { 10: { A: at('2026-01-01'), B: at('2026-02-01') } },
  });
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  const u = repo.unlocksOf(U, 'steam:10');
  expect(u.get('A')).toMatchObject({ tier: 'bronze', points: 19, rarityAtUnlock: 60, formulaVersion: 1 });
  expect(u.get('B')).toMatchObject({ tier: 'gold', points: 150, rarityAtUnlock: 1, formulaVersion: 1 });
  expect(u.has('C')).toBe(false);
  expect(repo.userGame(U, 'steam:10')).toMatchObject({ syncState: 'done', unlockedCount: 2, isPlatinum: false });
});

test('the achievement texts are saved in English and Spanish as Steam has them', async () => {
  const { deps, repo } = setup({ owned: [owned(10)], schemas: { 10: ['A'] }, player: { 10: {} } });
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  expect(repo.schemas.get('steam:10')).toMatchObject([{ name: 'A', nameEn: 'A (english)', nameEs: 'A (spanish)' }]);
});

test('missing global percent → 15 points bronze, rarity null; percent 0 → 500 gold', async () => {
  const { deps, repo } = setup({
    owned: [owned(11)],
    schemas: { 11: ['NEW', 'ZERO', 'X'] },
    percents: { 11: { ZERO: 0, X: 50 } },
    player: { 11: { NEW: at('2026-03-01'), ZERO: at('2026-03-02') } },
  });
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  const u = repo.unlocksOf(U, 'steam:11');
  expect(u.get('NEW')).toMatchObject({ tier: 'bronze', points: 15, rarityAtUnlock: null });
  expect(u.get('ZERO')).toMatchObject({ tier: 'gold', points: 500, rarityAtUnlock: 0 });
});

test('full completion awards platinum once', async () => {
  const { deps, repo } = setup({
    owned: [owned(12)],
    schemas: { 12: ['A', 'B'] },
    percents: { 12: { A: 40, B: 4.1 } },
    player: { 12: { A: at('2026-01-01'), B: at('2026-05-05') } },
  });
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  expect(repo.userGame(U, 'steam:12')).toMatchObject({
    isPlatinum: true, platinumPoints: 300 + pointsFor(4.1), platinumAt: at('2026-05-05'), unlockedCount: 2,
  });
});

test('platinum survives new DLC achievements', async () => {
  let now = T0;
  const { deps, repo, steam } = setup({
    owned: [owned(13)],
    schemas: { 13: ['A', 'B'] },
    percents: { 13: { A: 40, B: 4.1 } },
    player: { 13: { A: at('2026-01-01'), B: at('2026-05-05') } },
  }, () => now);
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  const before = repo.userGame(U, 'steam:13').platinumPoints;

  steam.data.schemas[13] = ['A', 'B', 'DLC'];
  steam.data.percents[13] = { A: 40, B: 4.1, DLC: 2 };
  steam.data.owned = [owned(13, new Date('2026-12-20'))]; // played again → pending
  now = days(8); // schema older than 7 days → refetched
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);

  expect(repo.games.get('steam:13')!.achievementCount).toBe(3);
  expect(repo.userGame(U, 'steam:13')).toMatchObject({ isPlatinum: true, unlockedCount: 2, platinumPoints: before });
});

test('re-running batch does not duplicate unlocks', async () => {
  const { deps, repo } = setup({
    owned: [owned(14)],
    schemas: { 14: ['A', 'B'] },
    percents: { 14: { A: 10, B: 20 } },
    player: { 14: { A: at('2026-01-01') } },
  });
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  const first = repo.unlocksOf(U, 'steam:14').get('A');
  await repo.updateUserGame(U, 'steam:14', { syncState: 'pending' });
  await syncGamesBatch(deps, U, SID);
  expect(repo.unlocksOf(U, 'steam:14').size).toBe(1);
  expect(repo.unlocksOf(U, 'steam:14').get('A')).toBe(first);
});

test('rate limit stops batch and leaves games pending', async () => {
  const { deps, repo } = setup({
    owned: [owned(20), owned(21), owned(22)],
    schemas: { 20: ['A'], 21: ['A'], 22: ['A'] },
    percents: { 20: { A: 50 }, 21: { A: 50 }, 22: { A: 50 } },
    player: { 20: { A: at('2026-01-01') }, 21: { A: at('2026-01-01') }, 22: {} },
    failOnce: { 'getPlayerAchievements:21': 'RATE_LIMITED' },
  });
  await syncLibrary(deps, U, SID);
  expect(await syncGamesBatch(deps, U, SID)).toEqual({ processed: 1, remaining: 2, rateLimited: true });
  expect(repo.userGame(U, 'steam:20').syncState).toBe('done');
  expect(repo.userGame(U, 'steam:21').syncState).toBe('pending');
  expect(repo.userGame(U, 'steam:22').syncState).toBe('pending');

  expect(await syncGamesBatch(deps, U, SID)).toEqual({ processed: 2, remaining: 0, rateLimited: false });
  expect(repo.unlocksOf(U, 'steam:21').size).toBe(1);
});

test('game without achievements → no_stats', async () => {
  const { deps, repo } = setup({ owned: [owned(30)], schemas: {} });
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  expect(repo.userGame(U, 'steam:30').syncState).toBe('no_stats');
  expect(repo.games.get('steam:30')!.hasAchievements).toBe(false);
});

test('a non-Steam bug marks only that game as error and continues', async () => {
  const { deps, repo } = setup({
    owned: [owned(40), owned(41)],
    schemas: { 40: ['A'], 41: ['A'] },
    percents: { 40: { A: 50 }, 41: { A: 50 } },
    player: { 40: { A: at('2026-01-01') }, 41: { A: at('2026-01-01') } },
    failOnce: { 'getPlayerAchievements:40': 'BUG' },
  });
  await syncLibrary(deps, U, SID);
  expect(await syncGamesBatch(deps, U, SID)).toEqual({ processed: 2, remaining: 0, rateLimited: false });
  expect(repo.userGame(U, 'steam:40').syncState).toBe('error');
  expect(repo.userGame(U, 'steam:41').syncState).toBe('done');
});

test('rarity older than 7 days is refreshed, newer is not', async () => {
  let now = T0;
  const { deps, repo, steam } = setup({
    owned: [owned(50)], schemas: { 50: ['A'] }, percents: { 50: { A: 50 } }, player: { 50: {} },
  }, () => now);
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  expect(steam.calls.getGlobalPercentages).toBe(1);

  now = days(3);
  await repo.updateUserGame(U, 'steam:50', { syncState: 'pending' });
  await syncGamesBatch(deps, U, SID);
  expect(steam.calls.getGlobalPercentages).toBe(1);

  now = days(8);
  await repo.updateUserGame(U, 'steam:50', { syncState: 'pending' });
  await syncGamesBatch(deps, U, SID);
  expect(steam.calls.getGlobalPercentages).toBe(2);
});

test('batch size limits work per call', async () => {
  const games = Array.from({ length: 12 }, (_, i) => owned(100 + i));
  const { deps } = setup({ owned: games });
  await syncLibrary(deps, U, SID);
  expect(await syncGamesBatch(deps, U, SID)).toEqual({ processed: 10, remaining: 2, rateLimited: false });
});

test('refreshProfileStats is called once per batch', async () => {
  const { deps, repo } = setup({ owned: [owned(60), owned(61)], schemas: {} });
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  expect(repo.refreshCalls).toBe(1);
});

test('a Steam outage (5xx) stops the batch and leaves games pending', async () => {
  const { deps, repo } = setup({
    owned: [owned(70), owned(71), owned(72)],
    schemas: { 70: ['A'], 71: ['A'], 72: ['A'] },
    percents: { 70: { A: 50 }, 71: { A: 50 }, 72: { A: 50 } },
    player: { 70: { A: at('2026-01-01') }, 71: { A: at('2026-01-01') }, 72: {} },
    failOnce: { 'getPlayerAchievements:71': 'UPSTREAM' },
  });
  await syncLibrary(deps, U, SID);
  expect(await syncGamesBatch(deps, U, SID)).toEqual({ processed: 1, remaining: 2, rateLimited: true });
  expect(repo.userGame(U, 'steam:71').syncState).toBe('pending');
  expect(await syncGamesBatch(deps, U, SID)).toEqual({ processed: 2, remaining: 0, rateLimited: false });
});

test('a profile turned private mid-import surfaces GAME_DETAILS_PRIVATE and keeps games pending', async () => {
  const { deps, repo } = setup({
    owned: [owned(80), owned(81)],
    schemas: { 80: ['A'], 81: ['A'] },
    percents: { 80: { A: 50 }, 81: { A: 50 } },
    player: { 80: { A: at('2026-01-01') }, 81: {} },
    failOnce: { 'getPlayerAchievements:80': 'GAME_DETAILS_PRIVATE' },
  });
  await syncLibrary(deps, U, SID);
  await expect(syncGamesBatch(deps, U, SID)).rejects.toMatchObject({ code: 'GAME_DETAILS_PRIVATE' });
  expect(repo.userGame(U, 'steam:80').syncState).toBe('pending');
  expect(repo.userGame(U, 'steam:81').syncState).toBe('pending');
});

test('games left in error are retried on the next library sync', async () => {
  const { deps, repo } = setup({ owned: [owned(90)], schemas: { 90: ['A'] }, percents: { 90: { A: 50 } }, player: { 90: {} } });
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);
  await repo.updateUserGame(U, 'steam:90', { syncState: 'error' });
  expect(await syncLibrary(deps, U, SID)).toEqual({ pending: 1 });
});

test('a DLC unlock is recorded even while the stored schema is still fresh', async () => {
  let now = T0;
  const { deps, repo, steam } = setup({
    owned: [owned(95)], schemas: { 95: ['A', 'B'] }, percents: { 95: { A: 40, B: 20 } }, player: { 95: { A: at('2026-01-01') } },
  }, () => now);
  await syncLibrary(deps, U, SID);
  await syncGamesBatch(deps, U, SID);

  steam.data.schemas[95] = ['A', 'B', 'DLC'];
  steam.data.percents[95] = { A: 40, B: 20, DLC: 3 };
  steam.data.player[95] = { A: at('2026-01-01'), DLC: at('2026-12-16') };
  now = days(1); // schema is only one day old
  await repo.updateUserGame(U, 'steam:95', { syncState: 'pending' });
  await syncGamesBatch(deps, U, SID);

  expect(repo.unlocksOf(U, 'steam:95').get('DLC')).toMatchObject({ tier: 'gold', rarityAtUnlock: 3 });
  expect(repo.games.get('steam:95')!.achievementCount).toBe(3);
});

test('a concurrent request does not lower the unlocked count or hide the platinum', async () => {
  const { deps, repo } = setup({
    owned: [owned(70)],
    schemas: { 70: ['A', 'B'] },
    percents: { 70: { A: 40, B: 4 } },
    player: { 70: { A: at('2026-01-01') } }, // bu istek Steam'den yalnızca A'yı gördü
  });
  await syncLibrary(deps, U, SID);
  const insert = repo.insertUnlocks.bind(repo);
  repo.insertUnlocks = async (uid, gid, rows) => {
    await insert(uid, gid, rows);
    // Aynı anda çalışan başka bir istek B'yi kaydetti.
    await insert(uid, gid, [{ apiName: 'B', unlockedAt: at('2026-01-02'), rarityAtUnlock: 4, tier: 'gold', points: 75, formulaVersion: 1 }]);
  };
  await syncGamesBatch(deps, U, SID);
  expect(repo.userGame(U, 'steam:70')).toMatchObject({ unlockedCount: 2, isPlatinum: true });
});
