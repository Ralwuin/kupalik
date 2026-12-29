// Aktarım mantığının veritabanından beklediği işlemler. Gerçek uygulaması repo-supabase.ts, testlerde testing/fake-repo.ts.

import type { Tier } from './scoring.ts';
import type { OwnedGame, SchemaAchievement } from './steam-api.ts';

/** Steam'in başarım listesi; ad ve açıklamanın İngilizce, İspanyolca asıllarıyla. */
export interface SchemaRow extends SchemaAchievement { nameEn: string; descriptionEn: string; nameEs: string; descriptionEs: string }

export type SyncState = 'pending' | 'done' | 'no_stats' | 'error';

export interface GameRow {
  id: string;
  appId: number;
  hasAchievements: boolean | null;
  achievementCount: number;
  schemaFetchedAt: Date | null;
  rarityFetchedAt: Date | null;
}

export interface PendingGame { gameId: string; appId: number; isPlatinum: boolean }

export interface UnlockRow {
  apiName: string;
  unlockedAt: Date;
  rarityAtUnlock: number | null;
  tier: Tier;
  points: number;
  formulaVersion: number;
}

export interface UserGamePatch {
  syncState?: SyncState;
  unlockedCount?: number;
  isPlatinum?: boolean;
  platinumAt?: Date;
  platinumPoints?: number;
  lastSyncedAt?: Date;
}

export type GameSource = 'owned' | 'shared';

export interface UserGameInfo { isPlatinum: boolean; platinumPoints: number | null; source: GameSource; lastSyncedAt: Date | null }

export interface ProfileTotals { totalPoints: number; achievementCount: number; platinumCount: number }

export interface GameMeta { adult: boolean; name?: string; headerUrl?: string | null }

export interface Repo {
  /** Yeni oyun ya da last_played değişmişse sync_state = 'pending'. */
  upsertOwnedGames(userId: string, games: OwnedGame[]): Promise<void>;
  countPending(userId: string): Promise<number>;
  takePending(userId: string, limit: number): Promise<PendingGame[]>;
  getGame(gameId: string): Promise<GameRow | null>;
  /** Başarım listesini ve yüzdeleri yazar; has_achievements, achievement_count, schema/rarity_fetched_at güncellenir. */
  saveSchema(gameId: string, achievements: SchemaRow[], percents: Map<string, number>, now: Date): Promise<void>;
  /** Oyundaki tüm başarımlar; yüzdesi olmayan null. */
  getPercents(gameId: string): Promise<Map<string, number | null>>;
  getUnlockedApiNames(userId: string, gameId: string): Promise<Set<string>>;
  /** Var olan açılışa dokunmaz (çakışmada hiçbir şey yapma). */
  insertUnlocks(userId: string, gameId: string, rows: UnlockRow[]): Promise<void>;
  updateUserGame(userId: string, gameId: string, patch: UserGamePatch): Promise<void>;
  /** Oyundaki açık başarım sayısını gerçek kayıtlardan yazar ve döner (eşzamanlı isteklerde de doğru). */
  refreshUnlockedCount(userId: string, gameId: string): Promise<number>;
  refreshProfileStats(userId: string): Promise<void>;
  getUserGame(userId: string, gameId: string): Promise<UserGameInfo | null>;
  /** Oyunu (yoksa games'e de) kullanıcıya ekler; sync_state='pending'. */
  addUserGame(userId: string, game: { appId: number; name: string }, source: GameSource): Promise<void>;
  getUnlocks(userId: string, gameId: string, apiNames: string[]): Promise<UnlockRow[]>;
  getProfileTotals(userId: string): Promise<ProfileTotals>;
  /** Steam bu oyunu kullanıcı için `since`'ten beri doğrulamadıysa true (tekrar sorma). */
  isUnverified(userId: string, gameId: string, since: Date): Promise<boolean>;
  markUnverified(userId: string, gameId: string, at: Date): Promise<void>;
  /** Kullanıcı başına istek sınırı: pencerede `limit`'i aşmadıysa true. */
  takeRateToken(userId: string, bucket: string, limit: number, windowSecs: number): Promise<boolean>;
  /** Kullanıcının oyunlarından yetişkin bayrağı henüz bilinmeyenler. */
  gamesMissingAdult(userId: string, limit: number): Promise<{ gameId: string; appId: number }[]>;
  /** Mağaza bilgisi: yetişkin bayrağı her zaman; ad ve başlık görseli yalnızca verildiyse yazılır. */
  setGameMeta(gameId: string, meta: GameMeta): Promise<void>;
}

export const gameIdFor = (appId: number): string => `steam:${appId}`;
