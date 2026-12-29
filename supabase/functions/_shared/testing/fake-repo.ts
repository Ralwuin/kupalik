// Bellekte çalışan Repo: aktarım mantığının testleri için.

import type { GameMeta, GameRow, GameSource, PendingGame, ProfileTotals, Repo, SchemaRow, SyncState, UnlockRow, UserGameInfo, UserGamePatch } from '../repo.ts';
import { gameIdFor } from '../repo.ts';
import type { OwnedGame } from '../steam-api.ts';

interface UserGame {
  appId: number;
  lastPlayed: number | null;
  syncState: SyncState;
  unlockedCount: number;
  isPlatinum: boolean;
  platinumAt?: Date;
  platinumPoints?: number;
  source: GameSource;
  lastSyncedAt?: Date;
}

export class FakeRepo implements Repo {
  games = new Map<string, GameRow & { name: string }>();
  achievements = new Map<string, Map<string, number | null>>(); // gameId → apiName → percent
  schemas = new Map<string, SchemaRow[]>(); // gameId → son yazılan liste
  userGames = new Map<string, UserGame>(); // `${userId}|${gameId}`
  unlocks = new Map<string, Map<string, UnlockRow>>(); // `${userId}|${gameId}`
  refreshCalls = 0;
  unverified = new Map<string, Date>(); // `${userId}|${gameId}`
  rateAllowed = true;
  adult = new Map<string, boolean>(); // gameId → yetişkin mi
  meta = new Map<string, GameMeta>(); // gameId → son yazılan mağaza bilgisi

  userGame(userId: string, gameId: string): UserGame {
    const ug = this.userGames.get(`${userId}|${gameId}`);
    if (!ug) throw new Error(`no user game ${gameId}`);
    return ug;
  }

  unlocksOf(userId: string, gameId: string): Map<string, UnlockRow> {
    return this.unlocks.get(`${userId}|${gameId}`) ?? new Map();
  }

  async upsertOwnedGames(userId: string, games: OwnedGame[]) {
    for (const g of games) {
      const id = gameIdFor(g.appId);
      if (!this.games.has(id)) {
        this.games.set(id, { id, appId: g.appId, name: g.name, hasAchievements: null, achievementCount: 0, schemaFetchedAt: null, rarityFetchedAt: null });
      }
      const key = `${userId}|${id}`;
      const lastPlayed = g.lastPlayed ? g.lastPlayed.getTime() : null;
      const existing = this.userGames.get(key);
      if (!existing) {
        this.userGames.set(key, { appId: g.appId, lastPlayed, syncState: 'pending', unlockedCount: 0, isPlatinum: false, source: 'owned' });
      } else {
        existing.source = 'owned';
      }
      if (existing && (existing.lastPlayed !== lastPlayed || existing.syncState === 'error')) {
        existing.lastPlayed = lastPlayed;
        existing.syncState = 'pending';
      }
    }
  }

  async countPending(userId: string) {
    return (await this.takePending(userId, Number.MAX_SAFE_INTEGER)).length;
  }

  async takePending(userId: string, limit: number): Promise<PendingGame[]> {
    const out: PendingGame[] = [];
    for (const [key, ug] of this.userGames) {
      const [uid, gameId] = key.split('|');
      if (uid === userId && ug.syncState === 'pending') out.push({ gameId, appId: ug.appId, isPlatinum: ug.isPlatinum });
      if (out.length >= limit) break;
    }
    return out;
  }

  async getGame(gameId: string) {
    const g = this.games.get(gameId);
    return g ? { ...g } : null;
  }

  async saveSchema(gameId: string, list: SchemaRow[], percents: Map<string, number>, now: Date) {
    const g = this.games.get(gameId)!;
    const achs = this.achievements.get(gameId) ?? new Map<string, number | null>();
    for (const a of list) achs.set(a.apiName, percents.get(a.apiName) ?? achs.get(a.apiName) ?? null);
    this.achievements.set(gameId, achs);
    this.schemas.set(gameId, list);
    Object.assign(g, { hasAchievements: achs.size > 0, achievementCount: achs.size, schemaFetchedAt: now, rarityFetchedAt: now });
  }

  async getPercents(gameId: string) {
    return new Map(this.achievements.get(gameId) ?? []);
  }

  async getUnlockedApiNames(userId: string, gameId: string) {
    return new Set(this.unlocksOf(userId, gameId).keys());
  }

  async insertUnlocks(userId: string, gameId: string, rows: UnlockRow[]) {
    const key = `${userId}|${gameId}`;
    const m = this.unlocks.get(key) ?? new Map<string, UnlockRow>();
    for (const r of rows) if (!m.has(r.apiName)) m.set(r.apiName, r);
    this.unlocks.set(key, m);
  }

  async updateUserGame(userId: string, gameId: string, patch: UserGamePatch) {
    Object.assign(this.userGame(userId, gameId), patch);
  }

  async refreshUnlockedCount(userId: string, gameId: string) {
    const n = this.unlocksOf(userId, gameId).size;
    this.userGame(userId, gameId).unlockedCount = n;
    return n;
  }

  async refreshProfileStats(_userId: string) {
    this.refreshCalls++;
  }

  async getUserGame(userId: string, gameId: string): Promise<UserGameInfo | null> {
    const ug = this.userGames.get(`${userId}|${gameId}`);
    return ug ? { isPlatinum: ug.isPlatinum, platinumPoints: ug.platinumPoints ?? null, source: ug.source, lastSyncedAt: ug.lastSyncedAt ?? null } : null;
  }

  async addUserGame(userId: string, game: { appId: number; name: string }, source: GameSource) {
    const id = gameIdFor(game.appId);
    if (!this.games.has(id)) {
      this.games.set(id, { id, appId: game.appId, name: game.name, hasAchievements: null, achievementCount: 0, schemaFetchedAt: null, rarityFetchedAt: null });
    }
    const key = `${userId}|${id}`;
    if (!this.userGames.has(key)) {
      this.userGames.set(key, { appId: game.appId, lastPlayed: null, syncState: 'pending', unlockedCount: 0, isPlatinum: false, source });
    }
  }

  async getUnlocks(userId: string, gameId: string, apiNames: string[]): Promise<UnlockRow[]> {
    const m = this.unlocksOf(userId, gameId);
    return apiNames.flatMap((n) => (m.has(n) ? [m.get(n)!] : []));
  }

  async getProfileTotals(userId: string): Promise<ProfileTotals> {
    let points = 0, count = 0, plats = 0;
    for (const [key, m] of this.unlocks) if (key.startsWith(userId + '|')) for (const u of m.values()) { points += u.points; count++; }
    for (const [key, ug] of this.userGames) if (key.startsWith(userId + '|') && ug.isPlatinum) { plats++; points += ug.platinumPoints ?? 0; }
    return { totalPoints: points, achievementCount: count, platinumCount: plats };
  }

  async isUnverified(userId: string, gameId: string, since: Date) {
    const at = this.unverified.get(`${userId}|${gameId}`);
    return !!at && at >= since;
  }

  async markUnverified(userId: string, gameId: string, at: Date) {
    this.unverified.set(`${userId}|${gameId}`, at);
  }

  async takeRateToken(_userId: string, _bucket: string, _limit: number, _windowSecs: number) {
    return this.rateAllowed;
  }

  async gamesMissingAdult(userId: string, limit: number) {
    const out: { gameId: string; appId: number }[] = [];
    for (const [key, ug] of this.userGames) {
      const [uid, gameId] = key.split('|');
      if (uid === userId && !this.adult.has(gameId)) out.push({ gameId, appId: ug.appId });
    }
    return out.slice(0, limit);
  }

  async setGameMeta(gameId: string, meta: GameMeta) {
    this.adult.set(gameId, meta.adult);
    this.meta.set(gameId, meta);
    const g = this.games.get(gameId);
    if (g && meta.name) g.name = meta.name;
  }
}
