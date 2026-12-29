// Repo'nun Supabase (Postgres) uygulaması. Servis anahtarlı istemciyle kullanılır; tablolar migration 20261215144259_core.sql.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { GameRow, GameSource, PendingGame, ProfileTotals, Repo, SchemaRow, UnlockRow, UserGameInfo, UserGamePatch, GameMeta } from './repo.ts';
import { gameIdFor } from './repo.ts';
import type { OwnedGame } from './steam-api.ts';

const CHUNK = 500;
const appIdOf = (gameId: string) => Number(gameId.split(':')[1]);
const toDate = (v: string | null) => (v ? new Date(v) : null);

function check<T>(r: { data: T; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
}

/** Supabase bir sorguda en fazla 1000 satır döner: sıralı sayfalarla hepsini okur. */
const PAGE = 1000;
// deno-lint-ignore no-explicit-any
async function selectAll<T>(query: () => any, what: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = check(await query().range(from, from + PAGE - 1), what) as T[];
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

function chunks<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
}

export function createSupabaseRepo(db: SupabaseClient): Repo {
  return {
    async upsertOwnedGames(userId: string, games: OwnedGame[]) {
      for (const part of chunks(games)) {
        check(await db.from('games').upsert(part.map((g) => ({
          id: gameIdFor(g.appId), platform: 'steam', external_id: String(g.appId), name: g.name, icon_url: g.iconUrl,
        })), { onConflict: 'id' }), 'upsert games');
      }

      const existing = await selectAll<{ game_id: string; last_played: string | null; sync_state: string }>(
        () => db.from('user_games').select('game_id, last_played, sync_state').eq('user_id', userId).order('game_id'),
        'read user_games',
      );
      const lastPlayedOf = new Map(existing.map((r) => [r.game_id, r.last_played ? new Date(r.last_played).getTime() : null]));
      const inError = new Set(existing.filter((r) => r.sync_state === 'error').map((r) => r.game_id));

      const changed: Record<string, unknown>[] = [];
      const unchanged: Record<string, unknown>[] = [];
      for (const g of games) {
        const id = gameIdFor(g.appId);
        const lp = g.lastPlayed ? g.lastPlayed.getTime() : null;
        const row = { user_id: userId, game_id: id, playtime_minutes: g.playtimeMinutes, last_played: g.lastPlayed?.toISOString() ?? null };
        if (!lastPlayedOf.has(id) || lastPlayedOf.get(id) !== lp || inError.has(id)) changed.push({ ...row, source: 'owned', sync_state: 'pending' });
        else unchanged.push({ ...row, source: 'owned' });
      }
      for (const part of chunks(changed)) {
        check(await db.from('user_games').upsert(part, { onConflict: 'user_id,game_id' }), 'upsert changed user_games');
      }
      for (const part of chunks(unchanged)) {
        check(await db.from('user_games').upsert(part, { onConflict: 'user_id,game_id' }), 'upsert playtime');
      }
    },

    async countPending(userId: string) {
      const r = await db.from('user_games').select('game_id', { count: 'exact', head: true })
        .eq('user_id', userId).eq('sync_state', 'pending');
      if (r.error) throw new Error(`count pending: ${r.error.message}`);
      return r.count ?? 0;
    },

    async takePending(userId: string, limit: number): Promise<PendingGame[]> {
      const rows = check(await db.from('user_games').select('game_id, is_platinum')
        .eq('user_id', userId).eq('sync_state', 'pending').order('game_id').limit(limit), 'take pending') as
        { game_id: string; is_platinum: boolean }[];
      return rows.map((r) => ({ gameId: r.game_id, appId: appIdOf(r.game_id), isPlatinum: r.is_platinum }));
    },

    async getGame(gameId: string): Promise<GameRow | null> {
      const r = check(await db.from('games')
        .select('id, has_achievements, achievement_count, schema_fetched_at, rarity_fetched_at')
        .eq('id', gameId).maybeSingle(), 'get game') as
        { id: string; has_achievements: boolean | null; achievement_count: number; schema_fetched_at: string | null; rarity_fetched_at: string | null } | null;
      if (!r) return null;
      return {
        id: r.id, appId: appIdOf(r.id), hasAchievements: r.has_achievements, achievementCount: r.achievement_count,
        schemaFetchedAt: toDate(r.schema_fetched_at), rarityFetchedAt: toDate(r.rarity_fetched_at),
      };
    },

    async saveSchema(gameId: string, list: SchemaRow[], percents: Map<string, number>, now: Date) {
      const base = (a: SchemaRow) => ({
        game_id: gameId, api_name: a.apiName, name: a.name, description: a.description, hidden: a.hidden,
        icon_url: a.iconUrl, icon_gray_url: a.iconGrayUrl,
        name_en: a.nameEn, description_en: a.descriptionEn, name_es: a.nameEs, description_es: a.descriptionEs,
      });
      // Yüzdesi gelenler yazılır; gelmeyenlerde global_percent sütunu hiç gönderilmez, böylece bilinen değer silinmez.
      const withPercent = list.filter((a) => percents.has(a.apiName));
      const withoutPercent = list.filter((a) => !percents.has(a.apiName));
      for (const part of chunks(withPercent)) {
        check(await db.from('achievements').upsert(
          part.map((a) => ({ ...base(a), global_percent: percents.get(a.apiName) })),
          { onConflict: 'game_id,api_name' },
        ), 'upsert achievements');
      }
      for (const part of chunks(withoutPercent)) {
        check(await db.from('achievements').upsert(part.map(base), { onConflict: 'game_id,api_name' }), 'upsert achievements');
      }
      const r = await db.from('achievements').select('api_name', { count: 'exact', head: true }).eq('game_id', gameId);
      if (r.error) throw new Error(`count achievements: ${r.error.message}`);
      const count = r.count ?? 0;
      check(await db.from('games').update({
        has_achievements: count > 0, achievement_count: count,
        schema_fetched_at: now.toISOString(), rarity_fetched_at: now.toISOString(),
      }).eq('id', gameId), 'update game schema');
    },

    async getPercents(gameId: string) {
      const rows = await selectAll<{ api_name: string; global_percent: number | string | null }>(
        () => db.from('achievements').select('api_name, global_percent').eq('game_id', gameId).order('api_name'),
        'get percents',
      );
      return new Map(rows.map((r) => [r.api_name, r.global_percent === null ? null : Number(r.global_percent)]));
    },

    async getUnlockedApiNames(userId: string, gameId: string) {
      const rows = await selectAll<{ api_name: string }>(
        () => db.from('user_achievements').select('api_name').eq('user_id', userId).eq('game_id', gameId).order('api_name'),
        'get unlocked',
      );
      return new Set(rows.map((r) => r.api_name));
    },

    async insertUnlocks(userId: string, gameId: string, rows: UnlockRow[]) {
      if (!rows.length) return;
      check(await db.from('user_achievements').upsert(rows.map((r) => ({
        user_id: userId, game_id: gameId, api_name: r.apiName, unlocked_at: r.unlockedAt.toISOString(),
        rarity_at_unlock: r.rarityAtUnlock, tier: r.tier, points: r.points, formula_version: r.formulaVersion,
      })), { onConflict: 'user_id,game_id,api_name', ignoreDuplicates: true }), 'insert unlocks');
    },

    async updateUserGame(userId: string, gameId: string, p: UserGamePatch) {
      const row: Record<string, unknown> = {};
      if (p.syncState !== undefined) row.sync_state = p.syncState;
      if (p.unlockedCount !== undefined) row.unlocked_count = p.unlockedCount;
      if (p.isPlatinum !== undefined) row.is_platinum = p.isPlatinum;
      if (p.platinumAt !== undefined) row.platinum_at = p.platinumAt.toISOString();
      if (p.platinumPoints !== undefined) row.platinum_points = p.platinumPoints;
      if (p.lastSyncedAt !== undefined) row.last_synced_at = p.lastSyncedAt.toISOString();
      check(await db.from('user_games').update(row).eq('user_id', userId).eq('game_id', gameId), 'update user game');
    },

    async refreshUnlockedCount(userId: string, gameId: string) {
      const r = await db.rpc('refresh_unlocked_count', { p_user: userId, p_game: gameId });
      if (r.error) throw new Error(`refresh unlocked count: ${r.error.message}`);
      return Number(r.data);
    },

    async refreshProfileStats(userId: string) {
      check(await db.rpc('refresh_profile_stats', { p_user: userId }), 'refresh profile stats');
    },

    async getUserGame(userId: string, gameId: string): Promise<UserGameInfo | null> {
      const r = check(await db.from('user_games').select('is_platinum, platinum_points, source, last_synced_at')
        .eq('user_id', userId).eq('game_id', gameId).maybeSingle(), 'get user game') as
        { is_platinum: boolean; platinum_points: number | null; source: GameSource; last_synced_at: string | null } | null;
      return r ? { isPlatinum: r.is_platinum, platinumPoints: r.platinum_points, source: r.source, lastSyncedAt: toDate(r.last_synced_at) } : null;
    },

    async addUserGame(userId: string, game: { appId: number; name: string }, source: GameSource) {
      const id = gameIdFor(game.appId);
      check(await db.from('games').upsert({ id, platform: 'steam', external_id: String(game.appId), name: game.name || id },
        { onConflict: 'id', ignoreDuplicates: true }), 'add game');
      check(await db.from('user_games').upsert({ user_id: userId, game_id: id, source, sync_state: 'pending' },
        { onConflict: 'user_id,game_id', ignoreDuplicates: true }), 'add user game');
    },

    async getUnlocks(userId: string, gameId: string, apiNames: string[]): Promise<UnlockRow[]> {
      if (!apiNames.length) return [];
      const rows = check(await db.from('user_achievements')
        .select('api_name, unlocked_at, rarity_at_unlock, tier, points, formula_version')
        .eq('user_id', userId).eq('game_id', gameId).in('api_name', apiNames), 'get unlocks') as
        { api_name: string; unlocked_at: string; rarity_at_unlock: number | string | null; tier: UnlockRow['tier']; points: number; formula_version: number }[];
      const byName = new Map(rows.map((r) => [r.api_name, r]));
      return apiNames.flatMap((n) => {
        const r = byName.get(n);
        return r ? [{ apiName: r.api_name, unlockedAt: new Date(r.unlocked_at), rarityAtUnlock: r.rarity_at_unlock === null ? null : Number(r.rarity_at_unlock), tier: r.tier, points: r.points, formulaVersion: r.formula_version }] : [];
      });
    },

    async getProfileTotals(userId: string): Promise<ProfileTotals> {
      const r = check(await db.from('profiles').select('total_points, achievement_count, platinum_count').eq('id', userId).single(), 'get totals') as
        { total_points: number; achievement_count: number; platinum_count: number };
      return { totalPoints: r.total_points, achievementCount: r.achievement_count, platinumCount: r.platinum_count };
    },

    async isUnverified(userId: string, gameId: string, since: Date) {
      const r = check(await db.from('unverified_games').select('checked_at').eq('user_id', userId).eq('game_id', gameId).maybeSingle(), 'is unverified') as
        { checked_at: string } | null;
      return !!r && new Date(r.checked_at) >= since;
    },

    async markUnverified(userId: string, gameId: string, at: Date) {
      check(await db.from('unverified_games').upsert({ user_id: userId, game_id: gameId, checked_at: at.toISOString() },
        { onConflict: 'user_id,game_id' }), 'mark unverified');
    },

    async takeRateToken(userId: string, bucket: string, limit: number, windowSecs: number) {
      const r = await db.rpc('take_rate_token', { p_user: userId, p_bucket: bucket, p_limit: limit, p_window_secs: windowSecs });
      if (r.error) throw new Error(`rate token: ${r.error.message}`);
      return r.data === true;
    },

    async gamesMissingAdult(userId: string, limit: number) {
      const rows = (check(await db.from('user_games').select('game_id, games!inner(external_id, adult)')
        .eq('user_id', userId).is('games.adult', null).limit(limit), 'games missing adult') as unknown) as
        { game_id: string; games: { external_id: string } }[];
      return rows.map((r) => ({ gameId: r.game_id, appId: Number(r.games.external_id) }));
    },

    async setGameMeta(gameId: string, meta: GameMeta) {
      const row: Record<string, unknown> = { adult: meta.adult };
      if (meta.name) row.name = meta.name;
      if (meta.headerUrl !== undefined) row.header_url = meta.headerUrl;
      check(await db.from('games').update(row).eq('id', gameId), 'set game meta');
    },
  };
}
