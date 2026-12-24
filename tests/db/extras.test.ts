// Kilometre taşları, özet sayılar, gün/saat dağılımı ve açılmamış başarımlar. .env doluysa çalışır.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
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

describe.skipIf(!ready)('profile extras', () => {
  let admin: SupabaseClient;
  let anon: SupabaseClient;
  let me: string;
  let empty: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const slow = `steam:xs${tag}`; // 12 başarım, 3 günde platin
  const quick = `steam:xq${tag}`; // 12 başarımın hepsi aynı anda açılmış: "en hızlı" sayılmaz
  const half = `steam:xh${tag}`; // yarım oyun
  const games = [slow, quick, half];
  const at = (h: number) => new Date(Date.UTC(2026, 5, 1, 0, 0) + h * 3600_000).toISOString(); // 1 Haziran 2026, pazartesi

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, opts);
    anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    const ids: string[] = [];
    for (const n of ['me', 'empty']) {
      const u = await admin.auth.admin.createUser({ email: `x-${n}-${tag}@steam.invalid`, email_confirm: true });
      if (u.error) throw u.error;
      ids.push(u.data.user.id);
      must(await admin.from('profiles').insert({ id: u.data.user.id, steam_id: `x${n}${tag}`, persona_name: n }));
    }
    [me, empty] = ids;
    must(await admin.from('games').insert(games.map((id, i) => ({ id, external_id: id.slice(6), name: ['Yavaş', 'Hızlı', 'Yarım'][i], achievement_count: i < 2 ? 12 : 4 }))));
    const ach = (game_id: string, i: number, percent: number | null, hidden = false) => ({ game_id, api_name: `A${String(i).padStart(2, '0')}`, name: `Başarım ${i}`, description: `Tarif ${i}`, hidden, global_percent: percent });
    must(await admin.from('achievements').insert([
      ...[slow, quick].flatMap((g) => Array.from({ length: 12 }, (_, i) => ach(g, i, 50))),
      ach(half, 0, 90), ach(half, 1, 80, true), ach(half, 2, 60), ach(half, 3, null),
    ]));
    must(await admin.from('user_games').insert([
      { user_id: me, game_id: slow, unlocked_count: 12, is_platinum: true, platinum_at: at(72), last_played: at(72) },
      { user_id: me, game_id: quick, unlocked_count: 12, is_platinum: true, platinum_at: at(200), last_played: at(200) },
      { user_id: me, game_id: half, unlocked_count: 1, is_platinum: false, platinum_at: null, last_played: at(300) },
    ]));
    const un = (game_id: string, i: number, unlocked_at: string) => ({ user_id: me, game_id, api_name: `A${String(i).padStart(2, '0')}`, unlocked_at, tier: 'bronze', points: 15, formula_version: 1 });
    must(await admin.from('user_achievements').insert([
      ...Array.from({ length: 12 }, (_, i) => un(slow, i, at(i === 11 ? 72 : i))),
      ...Array.from({ length: 12 }, (_, i) => un(quick, i, at(200))),
      un(half, 0, '1970-01-01T00:00:00Z'), // Steam'in boş tarihi
    ]));
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    for (const id of [me, empty]) if (id) await admin.auth.admin.deleteUser(id);
    await admin.from('games').delete().in('id', games);
  }, 60_000);

  test('milestones name the first achievement and the platinums, never a 1970 date', async () => {
    const r = await anon.rpc('profile_extras', { p_user: me, p_tz: 'UTC' });
    expect(r.error).toBeNull();
    const m = Object.fromEntries((r.data.milestones as { kind: string }[]).map((x) => [x.kind, x])) as Record<string, { game_id: string; name: string; at: string; minutes: number | null }>;
    expect(new Date(m.first.at).toISOString()).toBe(at(0));
    expect(m.first.name).toBe('Başarım 0');
    expect(m.first_platinum.game_id).toBe(slow);
    expect(m.latest_platinum.game_id).toBe(quick);
    expect(m.fastest_platinum).toMatchObject({ game_id: slow, minutes: 72 * 60 });
  });

  test('stats count started games, average completion and what is left', async () => {
    const { data } = await anon.rpc('profile_extras', { p_user: me, p_tz: 'UTC' });
    expect(data.stats).toMatchObject({ games: 3, completion: 75, remaining: 3 });
    expect(data.stats.per_day).toBeGreaterThan(0);
  });

  test('hours and weekdays follow the time zone', async () => {
    const utc = (await anon.rpc('profile_extras', { p_user: me, p_tz: 'UTC' })).data;
    expect(utc.hours).toHaveLength(24);
    expect(utc.weekdays).toHaveLength(7);
    expect(utc.hours[8]).toBe(13); // 8. saat + aynı anda açılan 12
    expect(utc.weekdays[0]).toBe(11);
    const ist = (await anon.rpc('profile_extras', { p_user: me, p_tz: 'Europe/Istanbul' })).data;
    expect(ist.hours[11]).toBe(13);
  });

  test('a new user gets empty extras, not an error', async () => {
    const r = await anon.rpc('profile_extras', { p_user: empty, p_tz: 'UTC' });
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ milestones: [], stats: { games: 0, completion: 0, remaining: 0, per_day: 0 } });
    expect((await anon.rpc('profile_locked', { p_user: empty, p_pick: true, p_limit: 4, p_offset: 0 })).data).toEqual([]);
  });

  test('locked achievements come easiest first; the picks skip hidden ones', async () => {
    const all = await anon.rpc('profile_locked', { p_user: me, p_pick: false, p_limit: 100, p_offset: 0 });
    expect(all.error).toBeNull();
    expect(all.data.map((x: { api_name: string }) => x.api_name)).toEqual(['A01', 'A02', 'A03']);
    expect(all.data[0]).toMatchObject({ game_id: half, game_name: 'Yarım', hidden: true, percent: 80 });
    const second = await anon.rpc('profile_locked', { p_user: me, p_pick: false, p_limit: 1, p_offset: 1 });
    expect(second.data.map((x: { api_name: string }) => x.api_name)).toEqual(['A02']);
    const pick = await anon.rpc('profile_locked', { p_user: me, p_pick: true, p_limit: 4, p_offset: 0 });
    expect(pick.data.map((x: { api_name: string }) => x.api_name)).toEqual(['A02']);
  });

  test('the new showcase types can be saved together with the old ones', async () => {
    const sections = ['featured', 'rarest', 'platinums', 'recent', 'milestones', 'next', 'stats'];
    expect((await admin.from('profiles').update({ sections }).eq('id', me)).error).toBeNull();
    expect((await admin.from('profiles').update({ sections: ['hacked'] }).eq('id', me)).error).not.toBeNull();
  });

  test('the log can be ordered by the rarity shown on screen', async () => {
    const r = await anon.from('user_achievements').select('api_name,achievements(global_percent)').eq('user_id', me)
      .order('achievements(global_percent)', { ascending: true, nullsFirst: false }).limit(30);
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(25);
    expect(r.data!.at(-1)!.api_name).toBe('A00');
  });
});
