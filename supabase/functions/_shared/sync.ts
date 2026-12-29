// Steam kütüphanesini ve başarımları aktarır. Oyun oyun, küçük partiler hâlinde çalışır;
// yarıda kesilirse kalan oyunlar 'pending' kalır ve bir sonraki çağrı kaldığı yerden devam eder.

import type { GameRow, Repo, SchemaRow, UnlockRow } from './repo.ts';
import { FORMULA_VERSION, platinumPoints, pointsFor, tierFor } from './scoring.ts';
import { SteamApiError } from './steam-api.ts';
import type { SchemaAchievement, SteamApi } from './steam-api.ts';

export const BATCH_SIZE = 10;
export const RARITY_MAX_AGE_DAYS = 7;
const DAY_MS = 86_400_000;

export async function syncLibrary(
  deps: { steam: SteamApi; repo: Repo },
  userId: string,
  steamId: string,
): Promise<{ pending: number }> {
  const games = await deps.steam.getOwnedGames(steamId); // gizliyse burada fırlar, hiçbir şey yazılmaz
  await deps.repo.upsertOwnedGames(userId, games);
  return { pending: await deps.repo.countPending(userId) };
}

export async function syncGamesBatch(
  deps: { steam: SteamApi; repo: Repo; now: () => Date },
  userId: string,
  steamId: string,
  batchSize: number = BATCH_SIZE,
): Promise<{ processed: number; remaining: number; rateLimited: boolean }> {
  const { steam, repo } = deps;
  const pending = await repo.takePending(userId, batchSize);
  let processed = 0;
  let rateLimited = false;

  for (const pg of pending) {
    try {
      await syncGame(deps, userId, steamId, pg.gameId, pg.appId, pg.isPlatinum);
      processed++;
    } catch (e) {
      if (e instanceof SteamApiError && (e.code === 'RATE_LIMITED' || e.code === 'UPSTREAM')) {
        rateLimited = true; // Steam limit ya da geçici kesinti: sonra tekrar denenir
        break; // bu oyun ve kalanlar 'pending' kalır
      }
      if (e instanceof SteamApiError && e.code === 'GAME_DETAILS_PRIVATE') {
        await repo.refreshProfileStats(userId);
        throw e; // profil gizlendi: kalan oyunlar 'pending' kalır, kullanıcıya açık hata döner
      }
      const state = e instanceof SteamApiError && e.code === 'NO_STATS' ? 'no_stats' : 'error';
      await repo.updateUserGame(userId, pg.gameId, { syncState: state });
      processed++;
    }
  }

  await repo.refreshProfileStats(userId);
  return { processed, remaining: await repo.countPending(userId), rateLimited };
}

/** Başarım listesini Steam'den üç dilde alıp yüzdeleriyle yazar. Sonradan eklenen (DLC) başarımlar da böyle görünür. */
export async function refreshSchema(deps: { steam: SteamApi; repo: Repo }, gameId: string, appId: number, now: Date): Promise<GameRow | null> {
  const { steam, repo } = deps;
  const schema = await steam.getSchema(appId);
  let rows: SchemaRow[] = [];
  let percents = new Map<string, number>();
  if (schema.length) {
    const [en, es, fresh] = await Promise.all([steam.getSchema(appId, 'english'), steam.getSchema(appId, 'spanish'), steam.getGlobalPercentages(appId)]);
    const byName = (list: SchemaAchievement[]) => new Map(list.map((a) => [a.apiName, a]));
    const [enBy, esBy] = [byName(en), byName(es)];
    rows = schema.map((a) => {
      const [e, s] = [enBy.get(a.apiName) ?? a, esBy.get(a.apiName) ?? a];
      return { ...a, nameEn: e.name, descriptionEn: e.description, nameEs: s.name, descriptionEs: s.description };
    });
    percents = fresh;
  }
  await repo.saveSchema(gameId, rows, percents, now);
  return await repo.getGame(gameId);
}

/** Tek bir oyunun başarımlarını Steam'den çekip puanlar ve kaydeder (toplu senkron ve record-unlock ortak kullanır). */
export async function syncGame(
  deps: { steam: SteamApi; repo: Repo; now: () => Date },
  uid: string,
  sid: string,
  gameId: string,
  appId: number,
  alreadyPlatinum: boolean,
): Promise<void> {
  const { steam, repo } = deps;
  const now = deps.now();

  let game = await repo.getGame(gameId);
  const stale = !game?.schemaFetchedAt || !game.rarityFetchedAt ||
    now.getTime() - game.rarityFetchedAt.getTime() > RARITY_MAX_AGE_DAYS * DAY_MS;
  let refreshed = false;
  if (stale) {
    game = await refreshSchema(deps, gameId, appId, now);
    refreshed = true;
  }
  if (!game?.hasAchievements) {
    await repo.updateUserGame(uid, gameId, { syncState: 'no_stats' });
    return;
  }

  const unlocked = await steam.getPlayerAchievements(sid, appId);
  const have = await repo.getUnlockedApiNames(uid, gameId);
  let percents = await repo.getPercents(gameId);
  if (!refreshed && unlocked.some((a) => !percents.has(a.apiName))) {
    // Şemada olmayan bir başarım açılmış (yeni DLC): şemayı hemen yenile.
    game = (await refreshSchema(deps, gameId, appId, now)) ?? game;
    percents = await repo.getPercents(gameId);
  }

  const rows: UnlockRow[] = unlocked
    .filter((a) => !have.has(a.apiName) && percents.has(a.apiName))
    .map((a) => {
      const p = percents.get(a.apiName) ?? null;
      return { apiName: a.apiName, unlockedAt: a.unlockedAt, rarityAtUnlock: p, tier: tierFor(p), points: pointsFor(p), formulaVersion: FORMULA_VERSION };
    });
  await repo.insertUnlocks(uid, gameId, rows);

  // Sayı bellekteki listeden değil kayıtlardan: aynı anda çalışan başka bir istek de açılış eklemiş olabilir.
  const unlockedCount = await repo.refreshUnlockedCount(uid, gameId);
  const patch: Parameters<Repo['updateUserGame']>[2] = { syncState: 'done' };

  if (!alreadyPlatinum && game.achievementCount > 0 && unlockedCount >= game.achievementCount) {
    const known = [...percents.values()].filter((p): p is number => p !== null);
    const minPercent = known.length ? Math.min(...known) : null;
    const lastUnlock = unlocked.reduce((m, a) => (a.unlockedAt > m ? a.unlockedAt : m), new Date(0));
    Object.assign(patch, { isPlatinum: true, platinumAt: lastUnlock, platinumPoints: platinumPoints(minPercent) });
  }
  await repo.updateUserGame(uid, gameId, patch);
}
