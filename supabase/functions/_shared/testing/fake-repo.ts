// Bellekte çalışan Repo: aktarım mantığının testleri için.

import type { GameRow, PendingGame, Repo, SyncState, UnlockRow, UserGamePatch } from '../repo.ts';
import { gameIdFor } from '../repo.ts';
import type { OwnedGame, SchemaAchievement } from '../steam-api.ts';

interface UserGame {
  appId: number;
  lastPlayed: number | null;
  syncState: SyncState;
  unlockedCount: number;
  isPlatinum: boolean;
  platinumAt?: Date;
  platinumPoints?: number;
}

export class FakeRepo implements Repo {
  games = new Map<string, GameRow>();
  achievements = new Map<string, Map<string, number | null>>(); // gameId → apiName → percent
  userGames = new Map<string, UserGame>(); // `${userId}|${gameId}`
  unlocks = new Map<string, Map<string, UnlockRow>>(); // `${userId}|${gameId}`
  refreshCalls = 0;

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
        this.games.set(id, { id, appId: g.appId, hasAchievements: null, achievementCount: 0, schemaFetchedAt: null, rarityFetchedAt: null });
      }
      const key = `${userId}|${id}`;
      const lastPlayed = g.lastPlayed ? g.lastPlayed.getTime() : null;
      const existing = this.userGames.get(key);
      if (!existing) {
        this.userGames.set(key, { appId: g.appId, lastPlayed, syncState: 'pending', unlockedCount: 0, isPlatinum: false });
      } else if (existing.lastPlayed !== lastPlayed || existing.syncState === 'error') {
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

  async saveSchema(gameId: string, list: SchemaAchievement[], percents: Map<string, number>, now: Date) {
    const g = this.games.get(gameId)!;
    const achs = this.achievements.get(gameId) ?? new Map<string, number | null>();
    for (const a of list) achs.set(a.apiName, percents.get(a.apiName) ?? achs.get(a.apiName) ?? null);
    this.achievements.set(gameId, achs);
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

  async refreshProfileStats(_userId: string) {
    this.refreshCalls++;
  }
}
