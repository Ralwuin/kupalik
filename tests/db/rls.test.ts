// Gerçek Supabase projesine karşı erişim kuralları testi. .env doluysa çalışır, değilse atlanır.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readFileSync, existsSync } from 'node:fs';

function loadEnv(): Record<string, string> {
  if (!existsSync('.env')) return {};
  return Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
}

const env = loadEnv();
const ready = Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY);
const opts = { auth: { persistSession: false, autoRefreshToken: false } };

describe.skipIf(!ready)('database access rules', () => {
  let admin: SupabaseClient;
  let anon: SupabaseClient;
  let userClient: SupabaseClient;
  let stranger: SupabaseClient;
  let userId: string;
  let strangerId: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const gameId = `steam:rls${tag}`;

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, opts);
    anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
    const email = `rls-test-${tag}@steam.invalid`;
    const password = `pw-${tag}-${Math.random().toString(36)}`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw created.error;
    userId = created.data.user.id;
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    must(await admin.from('profiles').insert({ id: userId, steam_id: `test${tag}`, persona_name: 'RLS Test' }));
    must(await admin.from('games').insert({ id: gameId, external_id: `rls${tag}`, name: 'RLS Game', has_achievements: true, achievement_count: 2 }));
    must(await admin.from('achievements').insert([
      { game_id: gameId, api_name: 'A', name: 'A', global_percent: 60 },
      { game_id: gameId, api_name: 'B', name: 'B', global_percent: 1 },
    ]));
    must(await admin.from('user_achievements').insert([
      { user_id: userId, game_id: gameId, api_name: 'A', unlocked_at: new Date().toISOString(), rarity_at_unlock: 60, tier: 'bronze', points: 19, formula_version: 1 },
      { user_id: userId, game_id: gameId, api_name: 'B', unlocked_at: new Date().toISOString(), rarity_at_unlock: 1, tier: 'gold', points: 150, formula_version: 1 },
    ]));
    must(await admin.from('user_games').insert({ user_id: userId, game_id: gameId, sync_state: 'done', unlocked_count: 2, is_platinum: true, platinum_points: 374 }));

    userClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
    const signIn = await userClient.auth.signInWithPassword({ email, password });
    if (signIn.error) throw signIn.error;

    const strangerEmail = `rls-other-${tag}@steam.invalid`;
    const other = await admin.auth.admin.createUser({ email: strangerEmail, password, email_confirm: true });
    if (other.error) throw other.error;
    strangerId = other.data.user.id;
    must(await admin.from('profiles').insert({ id: strangerId, steam_id: `other${tag}`, persona_name: 'Stranger' }));
    stranger = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
    must(await stranger.auth.signInWithPassword({ email: strangerEmail, password }));
  });

  afterAll(async () => {
    if (!admin) return;
    for (const id of [userId, strangerId]) if (id) await admin.auth.admin.deleteUser(id); // cascade: profile, user rows
    await admin.from('games').delete().eq('id', gameId);
  });

  const TABLES = ['profiles', 'games', 'achievements', 'user_games', 'user_achievements', 'shown_achievements', 'play_sessions'];
  const RPCS = [['profile_tiers', {}], ['profile_timeline', { p_tz: 'UTC' }], ['profile_extras', { p_tz: 'UTC' }], ['profile_next', {}]] as const;

  test('without signing in nothing can be read', async () => {
    for (const t of TABLES) expect((await anon.from(t).select('*').limit(1)).error?.code, t).toBe('42501');
    for (const [f, args] of RPCS) expect((await anon.rpc(f, { p_user: userId, ...args })).error?.code, f).toBe('42501');
  });

  test('another signed-in user sees nothing of mine, not even which games I have', async () => {
    const rows = async (c: SupabaseClient, t: string, col: string, v: string) => {
      const r = await c.from(t).select(col).eq(col, v);
      expect(r.error, t).toBeNull();
      return r.data!.length;
    };
    for (const [t, col, v, n] of [
      ['profiles', 'id', userId, 1], ['user_games', 'user_id', userId, 1], ['user_achievements', 'user_id', userId, 2],
      ['shown_achievements', 'user_id', userId, 2], ['games', 'id', gameId, 1], ['achievements', 'game_id', gameId, 2],
    ] as const) {
      expect(await rows(stranger, t, col, v), t).toBe(0);
      expect(await rows(userClient, t, col, v), t).toBe(n);
    }
    expect((await stranger.rpc('profile_tiers', { p_user: userId })).data).toEqual([{ bronze: 0, silver: 0, gold: 0 }]);
  });

  test('anon cannot insert user_achievements', async () => {
    const r = await anon.from('user_achievements').insert({
      user_id: userId, game_id: gameId, api_name: 'A', unlocked_at: new Date().toISOString(), tier: 'gold', points: 500, formula_version: 1,
    });
    expect(r.error).not.toBeNull();
  });

  test('signed-in user cannot raise own total_points', async () => {
    await userClient.from('profiles').update({ total_points: 999999 }).eq('id', userId);
    const r = await admin.from('profiles').select('total_points').eq('id', userId).single();
    expect(r.data!.total_points).not.toBe(999999);
  });

  test('anon cannot call refresh_profile_stats', async () => {
    const r = await anon.rpc('refresh_profile_stats', { p_user: userId });
    expect(r.error).not.toBeNull();
  });

  test('refresh_profile_stats sums points and platinum', async () => {
    const r = await admin.rpc('refresh_profile_stats', { p_user: userId });
    expect(r.error).toBeNull();
    const p = await admin.from('profiles').select('total_points, achievement_count, platinum_count').eq('id', userId).single();
    expect(p.data).toEqual({ total_points: 543, achievement_count: 2, platinum_count: 1 });
  });
});
