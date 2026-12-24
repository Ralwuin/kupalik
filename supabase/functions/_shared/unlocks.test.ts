import { recordUnlocks, registerLocalGames, UnlockError } from './unlocks.ts';
import { syncLibrary, syncGamesBatch } from './sync.ts';
import { pointsFor } from './scoring.ts';
import { FakeRepo } from './testing/fake-repo.ts';
import { FakeSteam, owned } from './testing/fake-steam.ts';

const U = 'user-1';
const SID = '76561198000000000';
const T0 = new Date('2026-12-15T12:00:00Z');
const at = (iso: string) => new Date(iso);

function setup(data: ConstructorParameters<typeof FakeSteam>[0]) {
  const repo = new FakeRepo();
  const steam = new FakeSteam(data);
  return { repo, steam, deps: { repo, steam, now: () => T0 } };
}

test('records a fresh unlock of an owned game and returns its tier and points', async () => {
  const { deps } = setup({ owned: [owned(10)], schemas: { 10: ['A', 'B'] }, percents: { 10: { A: 1, B: 50 } }, player: { 10: { A: at('2026-12-15T11:59:00Z') } } });
  await syncLibrary(deps, U, SID);
  const r = await recordUnlocks(deps, U, SID, 10, ['A']);
  expect(r.recorded).toEqual([{ apiName: 'A', tier: 'gold', points: 150, rarity: 1 }]);
  expect(r.missing).toEqual([]);
  expect(r.totals.achievementCount).toBe(1);
});

test('reports names Steam does not show yet as missing', async () => {
  const { deps } = setup({ owned: [owned(11)], schemas: { 11: ['A', 'B'] }, percents: { 11: { A: 10, B: 10 } }, player: { 11: { A: at('2026-12-15T11:00:00Z') } } });
  await syncLibrary(deps, U, SID);
  const r = await recordUnlocks(deps, U, SID, 11, ['A', 'B']);
  expect(r.recorded.map((x) => x.apiName)).toEqual(['A']);
  expect(r.missing).toEqual(['B']);
});

test('adds an unknown owned game as owned before recording', async () => {
  const { deps, repo } = setup({ owned: [owned(12)], schemas: { 12: ['A'] }, percents: { 12: { A: 30 } }, player: { 12: { A: at('2026-12-15T11:00:00Z') } } });
  const r = await recordUnlocks(deps, U, SID, 12, ['A']);
  expect(repo.userGame(U, 'steam:12').source).toBe('owned');
  expect(r.recorded[0]).toMatchObject({ apiName: 'A', tier: 'bronze' });
});

test('adds a family-shared game as shared when Steam confirms achievements', async () => {
  const { deps, repo } = setup({ owned: [], names: { 13: 'Paylaşılan Oyun' }, schemas: { 13: ['A'] }, percents: { 13: { A: 3 } }, player: { 13: { A: at('2026-12-15T11:00:00Z') } } });
  const r = await recordUnlocks(deps, U, SID, 13, ['A']);
  expect(repo.userGame(U, 'steam:13').source).toBe('shared');
  expect(repo.games.get('steam:13')!.name).toBe('Paylaşılan Oyun');
  expect(r.recorded[0]).toMatchObject({ tier: 'gold', points: pointsFor(3) });
});

test('refuses a game Steam cannot confirm', async () => {
  const { deps, repo } = setup({ owned: [] });
  await expect(recordUnlocks(deps, U, SID, 14, ['A'])).rejects.toBeInstanceOf(UnlockError);
  await expect(recordUnlocks(deps, U, SID, 14, ['A'])).rejects.toMatchObject({ code: 'NOT_VERIFIED' });
  expect(repo.userGames.size).toBe(0);
});

test('completing the set through record-unlock awards platinum', async () => {
  const { deps } = setup({ owned: [owned(15)], schemas: { 15: ['A', 'B'] }, percents: { 15: { A: 40, B: 4.1 } }, player: { 15: { A: at('2026-01-01'), B: at('2026-12-15T11:59:00Z') } } });
  const r = await recordUnlocks(deps, U, SID, 15, ['B']);
  expect(r.isPlatinum).toBe(true);
  expect(r.platinumPoints).toBe(300 + pointsFor(4.1));
});

test('registerLocalGames adds only verifiable, not-yet-known games', async () => {
  const { deps, repo } = setup({
    owned: [owned(20)], names: { 21: 'Shared' },
    schemas: { 20: ['A'], 21: ['A'] }, percents: {}, player: { 20: {}, 21: {} },
  });
  await syncLibrary(deps, U, SID);
  const r = await registerLocalGames(deps, U, SID, [20, 21, 22, 21]);
  expect(r).toEqual({ added: [21], skipped: [20, 22] });
  expect(repo.userGame(U, 'steam:21')).toMatchObject({ source: 'shared', syncState: 'pending' });
});

test('registerLocalGames stops at rate limit and lists the rest as skipped', async () => {
  const { deps } = setup({
    owned: [], names: { 30: 'a', 31: 'b', 32: 'c' }, schemas: { 30: ['A'], 31: ['A'], 32: ['A'] }, player: { 30: {}, 31: {}, 32: {} },
    failOnce: { 'getPlayerAchievements:31': 'RATE_LIMITED' },
  });
  expect(await registerLocalGames(deps, U, SID, [30, 31, 32])).toEqual({ added: [30], skipped: [31, 32] });
});

test('upsertOwnedGames keeps a shared game shared until it appears in the owned list', async () => {
  const { deps, repo, steam } = setup({ owned: [], names: { 40: 'x' }, schemas: { 40: ['A'] }, player: { 40: {} } });
  await registerLocalGames(deps, U, SID, [40]);
  await syncLibrary(deps, U, SID);
  expect(repo.userGame(U, 'steam:40').source).toBe('shared');
  steam.data.owned = [owned(40)];
  await syncLibrary(deps, U, SID);
  expect(repo.userGame(U, 'steam:40').source).toBe('owned');
});

test('shared games are synced by the normal batch', async () => {
  const { deps, repo } = setup({ owned: [], names: { 50: 'x' }, schemas: { 50: ['A'] }, percents: { 50: { A: 20 } }, player: { 50: { A: at('2026-01-01') } } });
  await registerLocalGames(deps, U, SID, [50]);
  await syncGamesBatch(deps, U, SID);
  expect(repo.unlocksOf(U, 'steam:50').get('A')).toMatchObject({ tier: 'silver' });
});

test('a game Steam cannot confirm is remembered and not re-checked for a week', async () => {
  const { deps, steam } = setup({ owned: [] });
  await expect(recordUnlocks(deps, U, SID, 60, ['A'])).rejects.toMatchObject({ code: 'NOT_VERIFIED' });
  const calls = steam.calls.getPlayerAchievements ?? 0;
  await expect(recordUnlocks(deps, U, SID, 60, ['A'])).rejects.toMatchObject({ code: 'NOT_VERIFIED' });
  expect(steam.calls.getPlayerAchievements ?? 0).toBe(calls);
});

test('registerLocalGames skips games recently found unverifiable', async () => {
  const { deps, steam } = setup({ owned: [] });
  expect(await registerLocalGames(deps, U, SID, [61])).toEqual({ added: [], skipped: [61] });
  const calls = steam.calls.getPlayerAchievements ?? 0;
  expect(await registerLocalGames(deps, U, SID, [61])).toEqual({ added: [], skipped: [61] });
  expect(steam.calls.getPlayerAchievements ?? 0).toBe(calls);
});

test('becamePlatinum is true only on the call that completes the set', async () => {
  const { deps, steam } = setup({ owned: [owned(62)], schemas: { 62: ['A', 'B'] }, percents: { 62: { A: 40, B: 4 } }, player: { 62: { A: at('2026-01-01'), B: at('2026-12-15T11:59:00Z') } } });
  const first = await recordUnlocks(deps, U, SID, 62, ['B']);
  expect(first).toMatchObject({ isPlatinum: true, becamePlatinum: true });
  steam.data.schemas[62] = ['A', 'B', 'DLC'];
  steam.data.player[62] = { ...steam.data.player[62], DLC: at('2026-12-15T11:59:30Z') };
  const later = await recordUnlocks({ ...deps, now: () => new Date(T0.getTime() + 60_000) }, U, SID, 62, ['DLC']);
  expect(later).toMatchObject({ isPlatinum: true, becamePlatinum: false });
});

test('record-unlock skips the Steam sync when the game was synced seconds ago', async () => {
  const { deps, steam } = setup({ owned: [owned(63)], schemas: { 63: ['A', 'B'] }, percents: { 63: { A: 10, B: 10 } }, player: { 63: { A: at('2026-12-15T11:59:00Z') } } });
  await recordUnlocks(deps, U, SID, 63, ['A']);
  const n = steam.calls.getPlayerAchievements;
  await recordUnlocks({ ...deps, now: () => new Date(T0.getTime() + 3_000) }, U, SID, 63, ['A']);
  expect(steam.calls.getPlayerAchievements).toBe(n);
  await recordUnlocks({ ...deps, now: () => new Date(T0.getTime() + 15_000) }, U, SID, 63, ['A']);
  expect(steam.calls.getPlayerAchievements).toBe(n + 1);
});

test('a family-shared game gets its Steam store name, not the internal schema name', async () => {
  const { deps, repo } = setup({ owned: [], names: { 14: 'Resident Evil Test' }, details: { 14: { name: 'Resident Evil 4', descriptors: [], headerUrl: null } },
    schemas: { 14: ['A'] }, percents: { 14: { A: 3 } }, player: { 14: { A: at('2026-12-15T11:00:00Z') } } });
  await recordUnlocks(deps, U, SID, 14, ['A']);
  expect(repo.games.get('steam:14')!.name).toBe('Resident Evil 4');
});

test('registerLocalGames also uses the store name, and the schema name when the store has none', async () => {
  const { deps, repo } = setup({ owned: [], names: { 15: 'ValveTestApp15', 16: 'Kaldırılmış Oyun' }, details: { 15: { name: 'Gerçek Ad', descriptors: [], headerUrl: null }, 16: null },
    schemas: { 15: ['A'], 16: ['A'] }, player: { 15: {}, 16: {} } });
  await registerLocalGames(deps, U, SID, [15, 16]);
  expect(repo.games.get('steam:15')!.name).toBe('Gerçek Ad');
  expect(repo.games.get('steam:16')!.name).toBe('Kaldırılmış Oyun');
});

test('registerLocalGames stops checking with Steam when the per-app allowance runs out', async () => {
  const { deps } = setup({
    owned: [], names: { 50: 'a', 51: 'b', 52: 'c' }, schemas: { 50: ['A'], 51: ['A'], 52: ['A'] }, player: { 50: {}, 51: {}, 52: {} },
  });
  let left = 1;
  const allow = async () => left-- > 0;
  expect(await registerLocalGames(deps, U, SID, [50, 51, 52], allow)).toEqual({ added: [50], skipped: [51, 52] });
});

test('a temporarily private profile does not blacklist local games', async () => {
  const { deps, repo, steam } = setup({
    owned: 'private', names: { 80: 'x' }, schemas: { 80: ['A'], 81: ['A'] }, player: { 80: {}, 81: {} },
    failOnce: { 'getPlayerAchievements:80': 'GAME_DETAILS_PRIVATE' },
  });
  expect(await registerLocalGames(deps, U, SID, [80, 81])).toEqual({ added: [], skipped: [80, 81] });
  expect(repo.unverified.size).toBe(0);
  steam.data.owned = []; // kullanıcı gizliliği düzeltti
  expect((await registerLocalGames(deps, U, SID, [80, 81])).added).toEqual([80, 81]);
});

test('a game hidden by Steam on an open profile is still remembered as unverifiable', async () => {
  const { deps, repo } = setup({ owned: [], schemas: { 82: ['A'] }, player: { 82: {} }, failOnce: { 'getPlayerAchievements:82': 'GAME_DETAILS_PRIVATE' } });
  expect(await registerLocalGames(deps, U, SID, [82])).toEqual({ added: [], skipped: [82] });
  expect(repo.unverified.has(`${U}|steam:82`)).toBe(true);
});
