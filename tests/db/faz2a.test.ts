// Faz 2a veritabanı eklemeleri: aile paylaşımı kaynağı, şu an oyunda, oyun oturumları. .env doluysa çalışır.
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

describe.skipIf(!ready)('faz2a database additions', () => {
  let admin: SupabaseClient;
  let me: SupabaseClient;
  let myId: string;
  let otherId: string;
  const tag = Math.random().toString(36).slice(2, 10);
  const gameId = `steam:f2a${tag}`;

  beforeAll(async () => {
    admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, opts);
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    const pw = `pw-${tag}-${Math.random().toString(36)}`;
    const a = await admin.auth.admin.createUser({ email: `f2a-me-${tag}@steam.invalid`, password: pw, email_confirm: true });
    const b = await admin.auth.admin.createUser({ email: `f2a-other-${tag}@steam.invalid`, email_confirm: true });
    if (a.error || b.error) throw a.error ?? b.error;
    myId = a.data.user.id;
    otherId = b.data.user.id;
    must(await admin.from('profiles').insert([
      { id: myId, steam_id: `me${tag}`, persona_name: 'Me' },
      { id: otherId, steam_id: `ot${tag}`, persona_name: 'Other' },
    ]));
    must(await admin.from('games').insert({ id: gameId, external_id: `f2a${tag}`, name: 'F2A Game' }));
    me = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
    const s = await me.auth.signInWithPassword({ email: `f2a-me-${tag}@steam.invalid`, password: pw });
    if (s.error) throw s.error;
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    for (const id of [myId, otherId]) if (id) await admin.auth.admin.deleteUser(id);
    await admin.from('games').delete().eq('id', gameId);
  }, 60_000);

  test('user can set own now_playing', async () => {
    const since = new Date().toISOString();
    const r = await me.from('profiles').update({ now_playing_game_id: gameId, now_playing_since: since }).eq('id', myId);
    expect(r.error).toBeNull();
    const p = await admin.from('profiles').select('now_playing_game_id').eq('id', myId).single();
    expect(p.data!.now_playing_game_id).toBe(gameId);
  });

  test("user cannot set someone else's now_playing", async () => {
    await me.from('profiles').update({ now_playing_game_id: gameId }).eq('id', otherId);
    const p = await admin.from('profiles').select('now_playing_game_id').eq('id', otherId).single();
    expect(p.data!.now_playing_game_id).toBeNull();
  });

  test('user still cannot raise own total_points', async () => {
    await me.from('profiles').update({ total_points: 999999 }).eq('id', myId);
    const p = await admin.from('profiles').select('total_points').eq('id', myId).single();
    expect(p.data!.total_points).not.toBe(999999);
  });

  test('user can open and close own play session', async () => {
    const ins = await me.from('play_sessions').insert({ game_id: gameId, started_at: new Date().toISOString() }).select('id').single();
    expect(ins.error).toBeNull();
    const up = await me.from('play_sessions').update({ ended_at: new Date().toISOString() }).eq('id', ins.data!.id).select('ended_at').single();
    expect(up.error).toBeNull();
    expect(up.data!.ended_at).not.toBeNull();
  });

  test('user cannot insert a play session for another user', async () => {
    const r = await me.from('play_sessions').insert({ user_id: otherId, game_id: gameId, started_at: new Date().toISOString() });
    expect(r.error).not.toBeNull();
  });

  test('play sessions are readable only by their owner', async () => {
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    must(await admin.from('play_sessions').insert({ user_id: otherId, game_id: gameId, started_at: new Date().toISOString() }));
    const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, opts);
    const a = await anon.from('play_sessions').select('id').eq('user_id', otherId);
    expect(a.data ?? []).toHaveLength(0);
    const m = await me.from('play_sessions').select('id').eq('user_id', otherId);
    expect(m.data ?? []).toHaveLength(0);
  });

  test('server sets session times; client-supplied times are ignored', async () => {
    const old = '2020-01-01T00:00:00Z';
    const ins = await me.from('play_sessions').insert({ game_id: gameId, started_at: old, ended_at: old }).select('id, started_at, ended_at').single();
    expect(ins.error).toBeNull();
    expect(Date.now() - new Date(ins.data!.started_at).getTime()).toBeLessThan(60_000);
    expect(ins.data!.ended_at).toBeNull();
    const up = await me.from('play_sessions').update({ ended_at: '2099-01-01T00:00:00Z' }).eq('id', ins.data!.id).select('ended_at').single();
    expect(Math.abs(Date.now() - new Date(up.data!.ended_at).getTime())).toBeLessThan(60_000);
    const again = await me.from('play_sessions').update({ ended_at: '2099-01-01T00:00:00Z' }).eq('id', ins.data!.id).select('ended_at').single();
    expect(again.data!.ended_at).toBe(up.data!.ended_at);
  });

  test('opening a session closes the previous open one', async () => {
    const a = await me.from('play_sessions').insert({ game_id: gameId, started_at: new Date().toISOString() }).select('id').single();
    const b = await me.from('play_sessions').insert({ game_id: gameId, started_at: new Date().toISOString() }).select('id').single();
    expect(b.error).toBeNull();
    const open = await me.from('play_sessions').select('id').eq('user_id', myId).is('ended_at', null);
    expect(open.data!.map((r) => r.id)).toEqual([b.data!.id]);
    expect(a.data!.id).not.toBe(b.data!.id);
  });

  test('parallel opens still leave exactly one open session', async () => {
    const open = () => me.from('play_sessions').insert({ game_id: gameId, started_at: new Date().toISOString() }).select('id').single();
    const rs = await Promise.all([open(), open(), open(), open()]);
    expect(rs.map((r) => r.error)).toEqual([null, null, null, null]);
    const left = await me.from('play_sessions').select('id').eq('user_id', myId).is('ended_at', null);
    expect(left.data).toHaveLength(1);
  });

  test('an abandoned session ends when the game was last seen, not when the next game starts', async () => {
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    const a = await me.from('play_sessions').insert({ game_id: gameId, started_at: new Date().toISOString() }).select('id').single();
    must(a);
    const seen = new Date(Date.now() - 2 * 86_400_000).toISOString();
    must(await admin.from('play_sessions').update({ started_at: new Date(Date.now() - 2 * 86_400_000 - 3_600_000).toISOString(), last_seen_at: seen }).eq('id', a.data!.id));
    must(await me.from('play_sessions').insert({ game_id: gameId, started_at: new Date().toISOString() }));
    const r = await admin.from('play_sessions').select('ended_at').eq('id', a.data!.id).single();
    expect(new Date(r.data!.ended_at).getTime()).toBe(new Date(seen).getTime());
  });

  test('a heartbeat keeps the open session of the same game alive', async () => {
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    must(await me.from('profiles').update({ now_playing_game_id: gameId }).eq('id', myId));
    const a = await me.from('play_sessions').insert({ game_id: gameId, started_at: new Date().toISOString() }).select('id').single();
    must(a);
    must(await admin.from('play_sessions').update({ last_seen_at: new Date(Date.now() - 3_600_000).toISOString() }).eq('id', a.data!.id));
    must(await me.from('profiles').update({ now_playing_seen_at: new Date().toISOString() }).eq('id', myId));
    const r = await admin.from('play_sessions').select('last_seen_at').eq('id', a.data!.id).single();
    expect(Date.now() - new Date(r.data!.last_seen_at).getTime()).toBeLessThan(60_000);
  });

  test('source defaults to owned and accepts shared', async () => {
    const must = (r: { error: unknown }) => { if (r.error) throw r.error; };
    must(await admin.from('user_games').insert({ user_id: myId, game_id: gameId }));
    const a = await admin.from('user_games').select('source').eq('user_id', myId).eq('game_id', gameId).single();
    expect(a.data!.source).toBe('owned');
    must(await admin.from('user_games').update({ source: 'shared' }).eq('user_id', myId).eq('game_id', gameId));
    const bad = await admin.from('user_games').update({ source: 'stolen' }).eq('user_id', myId).eq('game_id', gameId);
    expect(bad.error).not.toBeNull();
  });
});
