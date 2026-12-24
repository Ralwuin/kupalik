// Profilden gizlenen oyun: başarımları, kupaları ve yüzdesi hiçbir sayıda kalmaz; geri açılınca hepsi döner.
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

describe.skipIf(!ready)('hidden games', () => {
  let admin: SupabaseClient;
  let anon: SupabaseClient;
  let mine: SupabaseClient;
  let other: SupabaseClient;
  const ids: string[] = [];
  const tag = Math.random().toString(36).slice(2, 10);
  const keep = `steam:hk${tag}`; // 4 başarımın 1'i açık: %25
  const plat = `steam:hp${tag}`; // 2/2, platin: %100
  const must = <T extends { error: unknown }>(r: T): T => { if (r.error) throw r.error; return r; };
  const hide = (c: SupabaseClient, game: string, hidden: boolean) => c.rpc('set_game_hidden', { p_game: game, p_hidden: hidden });
  const profile = async () => must(await anon.from('profiles').select('total_points,achievement_count,platinum_count,showcase').eq('id', ids[0]).single()).data!;

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, opts);
    anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
    const clients: SupabaseClient[] = [];
    for (const n of ['me', 'other']) {
      const email = `h-${n}-${tag}@steam.invalid`;
      const password = `pw-${tag}-${Math.random().toString(36)}`;
      const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (u.error) throw u.error;
      ids.push(u.data.user.id);
      must(await admin.from('profiles').insert({ id: u.data.user.id, steam_id: `h${n}${tag}`, persona_name: n }));
      const c = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
      must(await c.auth.signInWithPassword({ email, password }));
      clients.push(c);
    }
    [mine, other] = clients;
    must(await admin.from('games').insert([
      { id: keep, external_id: keep.slice(6), name: 'Kalan', achievement_count: 4 },
      { id: plat, external_id: plat.slice(6), name: 'Gizlenecek', achievement_count: 2 },
    ]));
    must(await admin.from('achievements').insert([
      ...['A', 'B', 'C', 'D'].map((n) => ({ game_id: keep, api_name: n, name: n, global_percent: 60 })),
      ...['X', 'Y'].map((n) => ({ game_id: plat, api_name: n, name: n, global_percent: 2 })),
    ]));
    must(await admin.from('user_games').insert([
      { user_id: ids[0], game_id: keep, unlocked_count: 1, is_platinum: false, last_played: '2026-06-01T10:00:00Z' },
      { user_id: ids[0], game_id: plat, unlocked_count: 2, is_platinum: true, platinum_at: '2026-05-01T10:00:00Z', platinum_points: 300, last_played: '2026-06-02T10:00:00Z' },
    ]));
    const un = (game_id: string, api_name: string, unlocked_at: string, tier: string, points: number) => ({ user_id: ids[0], game_id, api_name, unlocked_at, tier, points, rarity_at_unlock: 5, formula_version: 1 });
    must(await admin.from('user_achievements').insert([
      un(keep, 'A', '2026-06-01T10:00:00Z', 'bronze', 20), un(plat, 'X', '2026-04-01T10:00:00Z', 'gold', 100), un(plat, 'Y', '2026-05-01T10:00:00Z', 'gold', 100),
    ]));
    must(await admin.from('profiles').update({ showcase: [{ game_id: plat, api_name: 'X' }, { game_id: keep, api_name: 'A' }] }).eq('id', ids[0]));
    must(await admin.rpc('refresh_profile_stats', { p_user: ids[0] }));
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    for (const id of ids) await admin.auth.admin.deleteUser(id);
    await admin.from('games').delete().in('id', [keep, plat]);
  }, 60_000);

  test('hiding takes the game, its achievements and its percentage out of every number', async () => {
    expect(await profile()).toMatchObject({ total_points: 520, achievement_count: 3, platinum_count: 1 });
    const r = must(await hide(mine, plat, true));
    expect(r.data).toEqual({ total_points: 20, achievement_count: 1, platinum_count: 0 });
    expect(await profile()).toEqual({ total_points: 20, achievement_count: 1, platinum_count: 0, showcase: [{ game_id: keep, api_name: 'A' }] });
    // Hem sahibi hem başkası aynı sayıları görür.
    for (const c of [mine, anon]) {
      const x = must(await c.rpc('profile_extras', { p_user: ids[0], p_tz: 'UTC' })).data;
      expect(x.stats).toMatchObject({ games: 1, completion: 25, remaining: 3 });
      expect(x.hours.reduce((a: number, b: number) => a + b, 0)).toBe(1);
      expect(must(await c.rpc('profile_tiers', { p_user: ids[0] })).data).toEqual([{ bronze: 1, silver: 0, gold: 0 }]);
      expect(must(await c.rpc('profile_timeline', { p_user: ids[0], p_tz: 'UTC' })).data).toEqual([{ year: 2026, month: 6, unlocks: 1, platinums: 0 }]);
      const shown = must(await c.from('shown_achievements').select('game_id,achievements!inner(name,games(name))').eq('user_id', ids[0])).data;
      expect(shown).toEqual([{ game_id: keep, achievements: { name: 'A', games: { name: 'Kalan' } } }]);
    }
  });

  test('only the owner can still see a hidden game', async () => {
    for (const [c, n] of [[anon, 0], [other, 0], [mine, 1]] as const) {
      expect(must(await c.from('user_games').select('game_id').eq('user_id', ids[0]).eq('game_id', plat)).data).toHaveLength(n);
      expect(must(await c.from('user_achievements').select('api_name').eq('user_id', ids[0]).eq('game_id', plat)).data).toHaveLength(n * 2);
    }
    expect(must(await anon.from('user_achievements').select('api_name').eq('user_id', ids[0])).data).toEqual([{ api_name: 'A' }]);
  });

  test('a later sync does not bring a hidden game back', async () => {
    must(await admin.from('user_games').upsert([{ user_id: ids[0], game_id: plat, playtime_minutes: 99 }], { onConflict: 'user_id,game_id' }));
    must(await admin.rpc('refresh_profile_stats', { p_user: ids[0] }));
    expect(await profile()).toMatchObject({ total_points: 20, achievement_count: 1, platinum_count: 0 });
  });

  test('a hidden game cannot be put in the public showcase', async () => {
    const r = await mine.from('profiles').update({ showcase: [{ game_id: plat, api_name: 'X' }] }).eq('id', ids[0]);
    expect(r.error?.message).toContain('SHOWCASE_INVALID');
    expect((await profile()).showcase).toEqual([{ game_id: keep, api_name: 'A' }]);
  });

  test('playing a hidden game is not shown to anyone, and its session still counts', async () => {
    const playing = async () => must(await anon.from('profiles').select('now_playing_game_id,now_playing_since').eq('id', ids[0]).single()).data!;
    const start = (game: string) => mine.from('profiles').update({ now_playing_game_id: game, now_playing_since: new Date().toISOString(), now_playing_seen_at: new Date().toISOString() }).eq('id', ids[0]);
    must(await start(plat));
    expect(await playing()).toEqual({ now_playing_game_id: null, now_playing_since: null });
    const s = must(await mine.from('play_sessions').insert({ game_id: plat }).select('id').single()).data!;
    must(await admin.from('play_sessions').update({ last_seen_at: '2026-01-01T00:00:00Z' }).eq('id', s.id));
    must(await mine.from('profiles').update({ now_playing_seen_at: new Date().toISOString() }).eq('id', ids[0]));
    const seen = must(await admin.from('play_sessions').select('last_seen_at').eq('id', s.id).single()).data!.last_seen_at;
    expect(new Date(seen).getUTCFullYear()).toBeGreaterThan(2025);
    expect(Date.now() - new Date(seen).getTime()).toBeLessThan(10 * 60_000);
    // Oynarken gizlenen oyun da profilden hemen kalkar.
    must(await start(keep));
    expect((await playing()).now_playing_game_id).toBe(keep);
    must(await hide(mine, keep, true));
    expect(await playing()).toEqual({ now_playing_game_id: null, now_playing_since: null });
    must(await hide(mine, keep, false));
  });

  test('the next suggestion skips a hidden game', async () => {
    must(await hide(mine, keep, true));
    expect(must(await mine.rpc('profile_next', { p_user: ids[0] })).data).toEqual([]);
    must(await hide(mine, keep, false));
    expect(must(await mine.rpc('profile_next', { p_user: ids[0] })).data).toHaveLength(1);
  });

  test('showing the game again brings everything back, and repeating it changes nothing', async () => {
    const back = { total_points: 520, achievement_count: 3, platinum_count: 1 };
    expect(must(await hide(mine, plat, false)).data).toEqual(back);
    expect(must(await hide(mine, plat, false)).data).toEqual(back);
    expect(must(await anon.rpc('profile_extras', { p_user: ids[0], p_tz: 'UTC' })).data.stats).toMatchObject({ games: 2, completion: 62.5, remaining: 3 });
  });

  test('nobody can hide a game for someone else or without signing in', async () => {
    expect((await hide(anon, plat, true)).error).not.toBeNull();
    expect((await hide(other, plat, true)).error).not.toBeNull();
    expect((await mine.from('user_games').update({ hidden: true }).eq('user_id', ids[0]).eq('game_id', plat)).error).not.toBeNull();
    expect(await profile()).toMatchObject({ achievement_count: 3 });
  });
});
