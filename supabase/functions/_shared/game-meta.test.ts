import { fillGameMeta, isAdult } from './game-meta.ts';
import { FakeRepo } from './testing/fake-repo.ts';
import { FakeSteam } from './testing/fake-steam.ts';
import type { AppDetails } from './steam-api.ts';

const U = 'user-1';

test('isAdult follows the Steam content descriptor rule', () => {
  expect(isAdult([3])).toBe(true);
  expect(isAdult([4, 5])).toBe(true);
  expect(isAdult([1, 5])).toBe(true);
  expect(isAdult([1, 2])).toBe(false);
  expect(isAdult([2, 5])).toBe(false);
  expect(isAdult([])).toBe(false);
});

function setup(n: number, details: Record<number, AppDetails | null>) {
  const repo = new FakeRepo();
  for (let i = 1; i <= n; i++) {
    repo.userGames.set(`${U}|steam:${i}`, { appId: i, lastPlayed: null, syncState: 'done', unlockedCount: 0, isPlatinum: false, source: 'owned' });
  }
  const steam = new FakeSteam({ details });
  return { repo, steam, deps: { repo, steam } };
}

test('fillGameMeta fills at most 20 and stops on rate limit', async () => {
  const { repo, steam, deps } = setup(25, {});
  expect(await fillGameMeta(deps, U)).toBe(20);
  expect(repo.adult.size).toBe(20);
  steam.data.failOnce['getAppDetails:21'] = 'RATE_LIMITED';
  expect(await fillGameMeta(deps, U)).toBe(0);
  expect(await fillGameMeta(deps, U)).toBe(5);
});

test('fillGameMeta marks removed apps (success:false) as not adult and adult ones as adult', async () => {
  const { repo, deps } = setup(2, { 1: null, 2: { name: 'Yetişkin', descriptors: [3], headerUrl: null } });
  await fillGameMeta(deps, U);
  expect(repo.adult.get('steam:1')).toBe(false);
  expect(repo.adult.get('steam:2')).toBe(true);
  expect(await fillGameMeta(deps, U)).toBe(0);
});

test('fillGameMeta stops when its time budget is used up', async () => {
  const { repo, steam, deps } = setup(10, {});
  const orig = steam.getAppDetails.bind(steam);
  steam.getAppDetails = async (id: number) => { await new Promise((r) => setTimeout(r, 40)); return orig(id); };
  const n = await fillGameMeta(deps, U, 20, 100);
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThan(10);
  expect(repo.adult.size).toBe(n);
});

test('fillGameMeta stores the store name and header image; removed apps keep their name', async () => {
  const { repo, deps } = setup(2, { 1: { name: 'Resident Evil 4', descriptors: [], headerUrl: 'https://x/h.jpg' }, 2: null });
  await fillGameMeta(deps, U);
  expect(repo.meta.get('steam:1')).toEqual({ adult: false, name: 'Resident Evil 4', headerUrl: 'https://x/h.jpg' });
  expect(repo.meta.get('steam:2')).toEqual({ adult: false });
});
