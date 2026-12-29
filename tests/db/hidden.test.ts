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
  const profile = async () => must(await mine.from('profiles').select('total_points,achievement_count,platinum_count,showcase').eq('id', ids[0]).single()).data!;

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

  const card = (c: SupabaseClient, game: string, note: string | null) => c.rpc('set_platinum_card', { p_game: game, p_note: note });
  const cards = async (c = mine) => must(await c.rpc('profile_cards', { p_user: ids[0] })).data;

  test('a platinum card goes to the profile with its note, can be renewed and removed', async () => {
    must(await card(mine, plat, ' Bir daha asla '));
    expect(await cards()).toEqual([{ game_id: plat, name: 'Gizlenecek', header_url: null, platinum_at: '2026-05-01T10:00:00+00:00', started_at: '2026-04-01T10:00:00+00:00', playtime_minutes: 0, no: 1, note: 'Bir daha asla' }]);
    expect(must(await mine.from('profiles').select('sections,cards_pos').eq('id', ids[0]).single()).data).toEqual({ sections: [], cards_pos: 0 });
    must(await card(mine, plat, ''));
    expect(await cards()).toMatchObject([{ note: '' }]);
    expect(await cards(other)).toEqual([]);
    must(await hide(mine, plat, true));
    expect(await cards()).toEqual([]);
    expect((await card(mine, plat, 'x')).error?.message).toContain('CARD_INVALID');
    must(await hide(mine, plat, false));
    must(await card(mine, plat, null));
    expect(await cards()).toEqual([]);
  });

  test('only a finished game of your own can get a card, with a short note', async () => {
    expect((await card(mine, keep, '')).error?.message).toContain('CARD_INVALID');
    expect((await card(other, plat, '')).error?.message).toContain('CARD_INVALID');
    expect((await card(anon, plat, '')).error).not.toBeNull();
    expect((await anon.rpc('profile_cards', { p_user: ids[0] })).error).not.toBeNull();
    expect((await card(mine, plat, 'ğ'.repeat(91))).error).not.toBeNull();
    expect((await mine.from('user_games').update({ card_note: 'x' }).eq('user_id', ids[0]).eq('game_id', plat)).error).not.toBeNull();
    expect(await cards()).toEqual([]);
  });

  test('the trophy room keeps a note per platinum and one game above the fireplace; hidden games leave the room', async () => {
    const note = (c: SupabaseClient, game: string, text: string) => c.rpc('set_room_note', { p_game: game, p_note: text });
    const hero = (c: SupabaseClient, game: string | null) => c.rpc('set_room_hero', { p_game: game });
    const room = async (c = mine) => must(await c.rpc('profile_room', { p_user: ids[0] })).data;
    expect(await room()).toEqual({ hero: null, notes: {} });
    must(await note(mine, plat, ' Üç kış sürdü '));
    must(await hero(mine, plat));
    expect(await room()).toEqual({ hero: plat, notes: { [plat]: 'Üç kış sürdü' } });
    // Site açılana kadar başkası okuyamaz.
    expect(await room(other)).toEqual({ hero: null, notes: {} });
    expect((await anon.rpc('profile_room', { p_user: ids[0] })).error).not.toBeNull();
    must(await hide(mine, plat, true));
    expect(await room()).toEqual({ hero: null, notes: {} });
    expect((await note(mine, plat, 'x')).error?.message).toContain('ROOM_INVALID');
    expect((await hero(mine, plat)).error?.message).toContain('ROOM_INVALID');
    must(await hide(mine, plat, false));
    expect(await room()).toEqual({ hero: plat, notes: { [plat]: 'Üç kış sürdü' } });
    for (const [c, game, text] of [[mine, keep, 'x'], [other, plat, 'x'], [mine, plat, 'ğ'.repeat(241)]] as const) expect((await note(c, game, text)).error?.message).toContain('ROOM_INVALID');
    expect((await hero(mine, keep)).error?.message).toContain('ROOM_INVALID');
    expect((await hero(other, plat)).error?.message).toContain('ROOM_INVALID');
    expect((await note(anon, plat, 'x')).error).not.toBeNull();
    expect((await mine.from('user_games').update({ room_note: 'x' }).eq('user_id', ids[0]).eq('game_id', plat)).error).not.toBeNull();
    expect((await mine.from('profiles').update({ room_hero: null }).eq('id', ids[0])).error).not.toBeNull();
    must(await note(mine, plat, ''));
    must(await hero(mine, null));
    expect(await room()).toEqual({ hero: null, notes: {} });
  });

  test('a note goes on your own unlocked achievement only, and an empty one clears it', async () => {
    const put = (c: SupabaseClient, api: string, note: string) => c.rpc('set_achievement_note', { p_game: keep, p_api: api, p_note: note });
    const note = async () => must(await mine.from('shown_achievements').select('note').eq('user_id', ids[0]).eq('game_id', keep).eq('api_name', 'A').single()).data!.note;
    must(await put(mine, 'A', ' Üç kez denedim \n'));
    expect(await note()).toBe('Üç kez denedim');
    expect((await put(mine, 'B', 'x')).error?.message).toContain('NOTE_INVALID'); // henüz açılmadı
    expect((await put(other, 'A', 'x')).error?.message).toContain('NOTE_INVALID');
    expect((await put(mine, 'A', 'ğ'.repeat(141))).error?.message).toContain('NOTE_INVALID');
    expect((await put(anon, 'A', 'x')).error).not.toBeNull();
    expect((await mine.from('user_achievements').update({ note: 'x' }).eq('user_id', ids[0]).eq('game_id', keep)).error).not.toBeNull();
    expect(must(await other.from('user_achievements').select('note').eq('user_id', ids[0])).data).toEqual([]);
    expect(await note()).toBe('Üç kez denedim');
    must(await put(mine, 'A', '  '));
    expect(await note()).toBeNull();
  });

  test('a game gets stars, a comment or both, and clearing both removes the review', async () => {
    const put = (c: SupabaseClient, rating: number | null, review: string) => c.rpc('set_game_review', { p_game: keep, p_rating: rating, p_review: review });
    const get = async () => must(await mine.from('user_games').select('rating,review,reviewed_at').eq('user_id', ids[0]).eq('game_id', keep).single()).data!;
    must(await put(mine, 9, ' Güzel '));
    const first = await get();
    expect(first).toMatchObject({ rating: 9, review: 'Güzel' });
    must(await put(mine, null, 'Yalnızca yorum'));
    expect(await get()).toEqual({ rating: null, review: 'Yalnızca yorum', reviewed_at: first.reviewed_at });
    for (const [n, text] of [[0, ''], [11, ''], [5, 'ğ'.repeat(501)]] as [number, string][]) {
      expect((await put(mine, n, text)).error?.message).toContain('REVIEW_INVALID');
    }
    expect((await put(other, 5, '')).error?.message).toContain('REVIEW_INVALID');
    expect((await put(anon, 5, '')).error).not.toBeNull();
    expect((await mine.from('user_games').update({ rating: 1 }).eq('user_id', ids[0]).eq('game_id', keep)).error).not.toBeNull();
    must(await put(mine, null, ''));
    expect(await get()).toEqual({ rating: null, review: null, reviewed_at: null });
  });

  test('the platinum shelf holds the games you chose, in your order', async () => {
    const extra = `steam:hs${tag}`;
    must(await admin.from('games').insert({ id: extra, external_id: extra.slice(6), name: 'İkinci platin', achievement_count: 1 }));
    must(await admin.from('user_games').insert({ user_id: ids[0], game_id: extra, unlocked_count: 1, is_platinum: true }));
    const put = (c: SupabaseClient, games: string[]) => c.rpc('set_platinum_shelf', { p_games: games });
    const shelf = async () => must(await mine.from('user_games').select('game_id,shelf_pos').eq('user_id', ids[0]).not('shelf_pos', 'is', null).order('shelf_pos')).data;
    try {
      must(await put(mine, [extra, plat]));
      expect(await shelf()).toEqual([{ game_id: extra, shelf_pos: 0 }, { game_id: plat, shelf_pos: 1 }]);
      for (const bad of [[keep], [plat, plat], [plat, 'steam:yok'], Array.from({ length: 6 }, (_, i) => `x${i}`)]) {
        expect((await put(mine, bad)).error?.message).toContain('SHELF_INVALID');
      }
      expect((await put(other, [plat])).error?.message).toContain('SHELF_INVALID');
      expect((await put(anon, [])).error).not.toBeNull();
      must(await hide(mine, plat, true));
      expect((await put(mine, [plat])).error?.message).toContain('SHELF_INVALID');
      must(await hide(mine, plat, false));
      expect((await mine.from('user_games').update({ shelf_pos: 3 }).eq('user_id', ids[0]).eq('game_id', plat)).error).not.toBeNull();
      must(await put(mine, [plat]));
      expect(await shelf()).toEqual([{ game_id: plat, shelf_pos: 0 }]);
      must(await put(mine, []));
      expect(await shelf()).toEqual([]);
    } finally {
      must(await admin.from('games').delete().eq('id', extra));
    }
  });

  test('achievements are found by their name in the chosen language too', async () => {
    must(await admin.from('achievements').update({ name_en: 'Fire, "ice" (100%)' }).eq('game_id', keep).eq('api_name', 'A'));
    const { data } = must(await mine.auth.getSession());
    // Uygulamanın kurduğu adresin aynısı (queries.rs `search_filter`).
    const find = async (q: string) => {
      const or = `(name.ilike."*${q}*",name_en.ilike."*${q}*")`;
      const url = `${env.SUPABASE_URL}/rest/v1/shown_achievements?user_id=eq.${ids[0]}&select=api_name,achievements!inner(name,local_name:name_en)&achievements.or=${encodeURIComponent(or)}`;
      return (await fetch(url, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${data.session!.access_token}` } })).json();
    };
    expect(await find('fire, \\"ICE\\" (100\\\\%')).toEqual([{ api_name: 'A', achievements: { name: 'A', local_name: 'Fire, "ice" (100%)' } }]);
    expect(await find('100\\\\%x')).toEqual([]);
    expect(await find('a')).toHaveLength(1);
  });

  test('at most six cards, but the note of an existing one can always change', async () => {
    const more = Array.from({ length: 6 }, (_, i) => `steam:hc${i}${tag}`);
    must(await admin.from('games').insert(more.map((id) => ({ id, external_id: id.slice(6), name: id, achievement_count: 1 }))));
    try {
      must(await admin.from('user_games').insert(more.map((game_id) => ({ user_id: ids[0], game_id, unlocked_count: 1, is_platinum: true, platinum_at: '2026-05-02T10:00:00Z' }))));
      for (const g of more) must(await card(mine, g, ''));
      expect((await card(mine, plat, '')).error?.message).toContain('CARD_LIMIT');
      must(await hide(mine, more[0], true));
      must(await card(mine, plat, ''));
      must(await hide(mine, more[0], false));
      must(await card(mine, plat, 'Yeni not'));
      expect(await cards()).toHaveLength(7);
    } finally {
      await card(mine, plat, null);
      await admin.from('user_games').delete().eq('user_id', ids[0]).in('game_id', more);
      await admin.from('games').delete().in('id', more);
      must(await admin.rpc('refresh_profile_stats', { p_user: ids[0] }));
    }
  }, 60_000);

  test('hiding takes the game, its achievements and its percentage out of every number', async () => {
    expect(await profile()).toMatchObject({ total_points: 520, achievement_count: 3, platinum_count: 1 });
    const r = must(await hide(mine, plat, true));
    expect(r.data).toEqual({ total_points: 20, achievement_count: 1, platinum_count: 0 });
    expect(await profile()).toEqual({ total_points: 20, achievement_count: 1, platinum_count: 0, showcase: [{ game_id: keep, api_name: 'A' }] });
    // Sahibi gizli oyunu okuyabilse de sayılara katılmaz.
    const x = must(await mine.rpc('profile_extras', { p_user: ids[0], p_tz: 'UTC' })).data;
    expect(x.stats).toMatchObject({ games: 1, completion: 25, remaining: 3 });
    expect(x.hours.reduce((a: number, b: number) => a + b, 0)).toBe(1);
    expect(must(await mine.rpc('profile_tiers', { p_user: ids[0] })).data).toEqual([{ bronze: 1, silver: 0, gold: 0 }]);
    expect(must(await mine.rpc('profile_timeline', { p_user: ids[0], p_tz: 'UTC' })).data).toEqual([{ year: 2026, month: 6, unlocks: 1, platinums: 0 }]);
    const shown = must(await mine.from('shown_achievements').select('game_id,achievements!inner(name,games(name))').eq('user_id', ids[0])).data;
    expect(shown).toEqual([{ game_id: keep, achievements: { name: 'A', games: { name: 'Kalan' } } }]);
  });

  test('only the owner can still see a hidden game', async () => {
    for (const [c, n] of [[other, 0], [mine, 1]] as const) {
      expect(must(await c.from('user_games').select('game_id').eq('user_id', ids[0]).eq('game_id', plat)).data).toHaveLength(n);
      expect(must(await c.from('user_achievements').select('api_name').eq('user_id', ids[0]).eq('game_id', plat)).data).toHaveLength(n * 2);
    }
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
    const playing = async () => must(await mine.from('profiles').select('now_playing_game_id,now_playing_since').eq('id', ids[0]).single()).data!;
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

  test('showing the game again brings everything back, and repeating it changes nothing', async () => {
    const back = { total_points: 520, achievement_count: 3, platinum_count: 1 };
    expect(must(await hide(mine, plat, false)).data).toEqual(back);
    expect(must(await hide(mine, plat, false)).data).toEqual(back);
    expect(must(await mine.rpc('profile_extras', { p_user: ids[0], p_tz: 'UTC' })).data.stats).toMatchObject({ games: 2, completion: 62.5, remaining: 3 });
  });

  test('nobody can hide a game for someone else or without signing in', async () => {
    expect((await hide(anon, plat, true)).error).not.toBeNull();
    expect((await hide(other, plat, true)).error).not.toBeNull();
    expect((await mine.from('user_games').update({ hidden: true }).eq('user_id', ids[0]).eq('game_id', plat)).error).not.toBeNull();
    expect(await profile()).toMatchObject({ achievement_count: 3 });
  });
});
