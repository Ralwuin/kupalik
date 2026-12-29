// repo-supabase.ts'in gerçek veritabanına karşı davranışı. .env doluysa çalışır.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { readFileSync, existsSync } from 'node:fs';
import { createSupabaseRepo } from '../../supabase/functions/_shared/repo-supabase.ts';

function loadEnv(): Record<string, string> {
  if (!existsSync('.env')) return {};
  return Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
}

const env = loadEnv();
const ready = Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);

describe.skipIf(!ready)('supabase repo', () => {
  let admin: SupabaseClient;
  let userId: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const gameId = `steam:big${tag}`;
  const N = 1200; // Supabase'in varsayılan 1000 satır sınırının üstünde

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `repo-test-${tag}@steam.invalid`, email_confirm: true });
    if (u.error) throw u.error;
    userId = u.data.user.id;
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    must(await admin.from('profiles').insert({ id: userId, steam_id: `repo${tag}`, persona_name: 'Repo Test' }));
    must(await admin.from('games').insert({ id: gameId, external_id: `big${tag}`, name: 'Big Game' }));
    const achs = Array.from({ length: N }, (_, i) => ({ game_id: gameId, api_name: `A${i}`, name: `A${i}`, global_percent: 50 }));
    must(await admin.from('achievements').insert(achs));
    must(await admin.from('user_games').insert({ user_id: userId, game_id: gameId }));
    const unlocks = achs.map((a) => ({ user_id: userId, game_id: gameId, api_name: a.api_name, unlocked_at: new Date().toISOString(), tier: 'bronze', points: 15, formula_version: 1 }));
    must(await admin.from('user_achievements').insert(unlocks));
  }, 60_000);

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId);
    if (admin) await admin.from('games').delete().eq('id', gameId);
  }, 60_000);

  test('getPercents returns every achievement of a game with more than 1000', async () => {
    expect((await createSupabaseRepo(admin).getPercents(gameId)).size).toBe(N);
  });

  test('refreshUnlockedCount writes and returns the real number of unlocks', async () => {
    const repo = createSupabaseRepo(admin);
    expect(await repo.refreshUnlockedCount(userId, gameId)).toBe(N);
    const r = await admin.from('user_games').select('unlocked_count').eq('user_id', userId).eq('game_id', gameId).single();
    expect(r.data!.unlocked_count).toBe(N);
    const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    expect((await anon.rpc('refresh_unlocked_count', { p_user: userId, p_game: gameId })).error).not.toBeNull();
  });

  test('getUnlockedApiNames returns every unlock beyond 1000', async () => {
    expect((await createSupabaseRepo(admin).getUnlockedApiNames(userId, gameId)).size).toBe(N);
  });
});

describe.skipIf(!ready)('openid nonce claim', () => {
  test('a nonce can be claimed once; the second claim is refused', async () => {
    const { claimNonce } = await import('../../supabase/functions/_shared/handlers.ts');
    const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const nonce = `test-${Math.random().toString(36).slice(2)}`;
    expect(await claimNonce(admin, nonce)).toBe(true);
    expect(await claimNonce(admin, nonce)).toBe(false);
    await admin.from('used_openid_nonces').delete().eq('nonce', nonce);
  });
});

describe.skipIf(!ready)('supabase repo retry and rarity rules', () => {
  let admin: SupabaseClient;
  let userId: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const appId = 900000000 + Math.floor(Math.random() * 99999);
  const gameId = `steam:${appId}`;
  const owned = { appId, name: 'Rule Game', playtimeMinutes: 5, lastPlayed: new Date('2026-12-01T00:00:00Z'), iconUrl: null };

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `rules-${tag}@steam.invalid`, email_confirm: true });
    if (u.error) throw u.error;
    userId = u.data.user.id;
    const p = await admin.from('profiles').insert({ id: userId, steam_id: `rules${tag}`, persona_name: 'Rules' });
    if (p.error) throw p.error;
  });

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId);
    if (admin) await admin.from('games').delete().eq('id', gameId);
  });

  test('upsertOwnedGames re-pends a game left in error even if last_played is unchanged', async () => {
    const repo = createSupabaseRepo(admin);
    await repo.upsertOwnedGames(userId, [owned]);
    await repo.updateUserGame(userId, gameId, { syncState: 'error' });
    await repo.upsertOwnedGames(userId, [owned]);
    const r = await admin.from('user_games').select('sync_state').eq('user_id', userId).eq('game_id', gameId).single();
    expect(r.data!.sync_state).toBe('pending');
  });

  test('saveSchema keeps a known percent when a later response lacks it', async () => {
    const repo = createSupabaseRepo(admin);
    const ach = { apiName: 'A', name: 'A', description: '', hidden: false, iconUrl: '', iconGrayUrl: '', nameEn: 'En', descriptionEn: 'Do it', nameEs: 'Es', descriptionEs: '' };
    await repo.saveSchema(gameId, [ach], new Map([['A', 12.5]]), new Date());
    await repo.saveSchema(gameId, [ach], new Map(), new Date());
    expect((await repo.getPercents(gameId)).get('A')).toBe(12.5);
    const row = await admin.from('achievements').select('name,name_en,description_en,name_es,description_es').eq('game_id', gameId).single();
    expect(row.data).toEqual({ name: 'A', name_en: 'En', description_en: 'Do it', name_es: 'Es', description_es: '' });
  });
});

describe.skipIf(!ready)('supabase repo faz2a operations', () => {
  let admin: SupabaseClient;
  let userId: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const appId = 910000000 + Math.floor(Math.random() * 99999);
  const gameId = `steam:${appId}`;

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `f2a-repo-${tag}@steam.invalid`, email_confirm: true });
    if (u.error) throw u.error;
    userId = u.data.user.id;
    const p = await admin.from('profiles').insert({ id: userId, steam_id: `f2arepo${tag}`, persona_name: 'Repo2' });
    if (p.error) throw p.error;
  });

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId);
    if (admin) await admin.from('games').delete().eq('id', gameId);
  });

  test('addUserGame adds a shared game, getUserGame reads it, upsertOwnedGames turns it owned', async () => {
    const repo = createSupabaseRepo(admin);
    expect(await repo.getUserGame(userId, gameId)).toBeNull();
    await repo.addUserGame(userId, { appId, name: 'Paylaşılan' }, 'shared');
    expect(await repo.getUserGame(userId, gameId)).toEqual({ isPlatinum: false, platinumPoints: null, source: 'shared', lastSyncedAt: null });
    const g = await admin.from('games').select('name').eq('id', gameId).single();
    expect(g.data!.name).toBe('Paylaşılan');
    await repo.upsertOwnedGames(userId, [{ appId, name: 'Paylaşılan', playtimeMinutes: 1, lastPlayed: null, iconUrl: null }]);
    expect((await repo.getUserGame(userId, gameId))!.source).toBe('owned');
  });

  test('getUnlocks returns only the requested names and getProfileTotals sums them', async () => {
    const repo = createSupabaseRepo(admin);
    const ach = (n: string) => ({ apiName: n, name: n, description: '', hidden: false, iconUrl: '', iconGrayUrl: '', nameEn: 'En', descriptionEn: 'Do it', nameEs: 'Es', descriptionEs: '' });
    await repo.saveSchema(gameId, [ach('A'), ach('B')], new Map([['A', 1], ['B', 50]]), new Date());
    await repo.insertUnlocks(userId, gameId, [
      { apiName: 'A', unlockedAt: new Date(), rarityAtUnlock: 1, tier: 'gold', points: 150, formulaVersion: 1 },
      { apiName: 'B', unlockedAt: new Date(), rarityAtUnlock: 50, tier: 'bronze', points: 21, formulaVersion: 1 },
    ]);
    await repo.refreshProfileStats(userId);
    expect((await repo.getUnlocks(userId, gameId, ['A', 'C'])).map((u) => u.apiName)).toEqual(['A']);
    expect(await repo.getProfileTotals(userId)).toEqual({ totalPoints: 171, achievementCount: 2, platinumCount: 0 });
  });
});

describe.skipIf(!ready)('supabase repo review fixes', () => {
  let admin: SupabaseClient;
  let userId: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const appId = 920000000 + Math.floor(Math.random() * 99999);
  const gameId = `steam:${appId}`;

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `fix-${tag}@steam.invalid`, email_confirm: true });
    if (u.error) throw u.error;
    userId = u.data.user.id;
    const p = await admin.from('profiles').insert({ id: userId, steam_id: `fix${tag}`, persona_name: 'Fix' });
    if (p.error) throw p.error;
  });

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId);
    if (admin) await admin.from('games').delete().eq('id', gameId);
  });

  test('takeRateToken allows the limit, then refuses, then resets after the window', async () => {
    const repo = createSupabaseRepo(admin);
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await repo.takeRateToken(userId, 'test', 3, 2));
    expect(results).toEqual([true, true, true, false]);
    await new Promise((r) => setTimeout(r, 2200));
    expect(await repo.takeRateToken(userId, 'test', 3, 2)).toBe(true);
  }, 15_000);

  test('unverified games are remembered per user', async () => {
    const repo = createSupabaseRepo(admin);
    const now = new Date();
    expect(await repo.isUnverified(userId, gameId, new Date(now.getTime() - 1000))).toBe(false);
    await repo.markUnverified(userId, gameId, now);
    expect(await repo.isUnverified(userId, gameId, new Date(now.getTime() - 1000))).toBe(true);
    expect(await repo.isUnverified(userId, gameId, new Date(now.getTime() + 60_000))).toBe(false);
  });

  test('lastSyncedAt round-trips through updateUserGame/getUserGame', async () => {
    const repo = createSupabaseRepo(admin);
    await repo.addUserGame(userId, { appId, name: 'Fix Game' }, 'owned');
    const at = new Date('2026-12-16T10:00:00Z');
    await repo.updateUserGame(userId, gameId, { lastSyncedAt: at });
    expect((await repo.getUserGame(userId, gameId))!.lastSyncedAt?.toISOString()).toBe(at.toISOString());
  });

  test('clients cannot call take_rate_token or read rate_limits', async () => {
    const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    expect((await anon.rpc('take_rate_token', { p_user: userId, p_bucket: 'x', p_limit: 1, p_window_secs: 1 })).error).not.toBeNull();
    const r = await anon.from('rate_limits').select('*');
    expect(r.error !== null || (r.data ?? []).length === 0).toBe(true);
  });
});

describe.skipIf(!ready)('supabase repo game meta', () => {
  let admin: SupabaseClient;
  let userId: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const appId = 930000000 + Math.floor(Math.random() * 99999);
  const gameId = `steam:${appId}`;

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const u = await admin.auth.admin.createUser({ email: `meta-${tag}@steam.invalid`, email_confirm: true });
    if (u.error) throw u.error;
    userId = u.data.user.id;
    const p = await admin.from('profiles').insert({ id: userId, steam_id: `meta${tag}`, persona_name: 'Meta' });
    if (p.error) throw p.error;
  });

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId);
    if (admin) await admin.from('games').delete().eq('id', gameId);
  });

  test('gamesMissingAdult lists games with unknown adult flag until setGameMeta', async () => {
    const repo = createSupabaseRepo(admin);
    await repo.addUserGame(userId, { appId, name: 'Meta Game' }, 'owned');
    expect(await repo.gamesMissingAdult(userId, 20)).toEqual([{ gameId, appId }]);
    await repo.setGameMeta(gameId, { adult: true, name: 'Mağaza Adı', headerUrl: 'https://example.invalid/h.jpg' });
    expect(await repo.gamesMissingAdult(userId, 20)).toEqual([]);
    const g = await admin.from('games').select('adult, name, header_url').eq('id', gameId).single();
    expect(g.data).toEqual({ adult: true, name: 'Mağaza Adı', header_url: 'https://example.invalid/h.jpg' });
  });
});
