// Uygulamanın anında yakaladığı başarımları sunucuda doğrulayıp kaydetme (record-unlock) ve
// bilgisayardaki aile paylaşımı oyunlarını kütüphaneye ekleme (register-local-games).

import type { Repo, ProfileTotals } from './repo.ts';
import { gameIdFor } from './repo.ts';
import type { Tier } from './scoring.ts';
import { SteamApiError } from './steam-api.ts';
import type { SteamApi } from './steam-api.ts';
import { syncGame } from './sync.ts';

type Deps = { steam: SteamApi; repo: Repo; now: () => Date };

export const MAX_LOCAL_GAMES = 300;
/** Doğrulanamayan oyun bu süre boyunca Steam'e yeniden sorulmaz. */
export const UNVERIFIED_TTL_MS = 7 * 86_400_000;
/** Aynı oyun bu süreden kısa aralıkla Steam'den yeniden çekilmez (toplu/tekrar istekler için). */
export const RESYNC_MIN_MS = 10_000;

export class UnlockError extends Error {
  code: 'NOT_VERIFIED';
  constructor(message: string) {
    super(message);
    this.name = 'UnlockError';
    this.code = 'NOT_VERIFIED';
  }
}

export interface RecordResult {
  recorded: { apiName: string; tier: Tier; points: number; rarity: number | null }[];
  missing: string[];
  isPlatinum: boolean;
  /** Bu çağrıyla ilk kez platin olduysa true (platin bildirimi yalnızca o zaman). */
  becamePlatinum: boolean;
  platinumPoints: number | null;
  totals: ProfileTotals;
}

/** Oyunun Steam'de görünen adı: mağazadaki ad; mağazada yoksa başarım şemasındaki ad (iç adlar olabilir). */
async function steamName(steam: SteamApi, appId: number): Promise<string> {
  try {
    const d = await steam.getAppDetails(appId);
    if (d?.name) return d.name;
  } catch (e) {
    if (e instanceof SteamApiError && e.code === 'RATE_LIMITED') throw e;
  }
  return steam.getGameName(appId);
}

/** Steam bu oyun için oyuncunun başarım listesini veriyor mu (aile paylaşımı doğrulaması)? */
async function steamConfirms(steam: SteamApi, steamId: string, appId: number): Promise<'yes' | 'no' | 'private'> {
  try {
    await steam.getPlayerAchievements(steamId, appId);
    return 'yes';
  } catch (e) {
    if (e instanceof SteamApiError && e.code === 'NO_STATS') return 'no';
    if (e instanceof SteamApiError && e.code === 'GAME_DETAILS_PRIVATE') return 'private';
    throw e;
  }
}

export async function recordUnlocks(
  deps: Deps,
  userId: string,
  steamId: string,
  appId: number,
  apiNames: string[],
): Promise<RecordResult> {
  const { steam, repo } = deps;
  const gameId = gameIdFor(appId);

  const now = deps.now();
  let ug = await repo.getUserGame(userId, gameId);
  if (!ug) {
    if (await repo.isUnverified(userId, gameId, new Date(now.getTime() - UNVERIFIED_TTL_MS))) {
      throw new UnlockError(`App ${appId} was recently found unverifiable`);
    }
    const own = (await steam.getOwnedGames(steamId)).find((g) => g.appId === appId);
    if (own) {
      await repo.addUserGame(userId, { appId, name: own.name }, 'owned');
    } else if (await steamConfirms(steam, steamId, appId) === 'yes') {
      await repo.addUserGame(userId, { appId, name: await steamName(steam, appId) }, 'shared');
    } else {
      await repo.markUnverified(userId, gameId, now);
      throw new UnlockError(`Steam does not confirm app ${appId} for this user`);
    }
  }

  const wasPlatinum = ug?.isPlatinum ?? false;
  const fresh = ug?.lastSyncedAt && now.getTime() - ug.lastSyncedAt.getTime() < RESYNC_MIN_MS;
  if (!fresh) {
    await syncGame(deps, userId, steamId, gameId, appId, wasPlatinum);
    await repo.updateUserGame(userId, gameId, { lastSyncedAt: now });
    await repo.refreshProfileStats(userId);
  }

  const rows = await repo.getUnlocks(userId, gameId, apiNames);
  const found = new Set(rows.map((r) => r.apiName));
  ug = await repo.getUserGame(userId, gameId);
  return {
    recorded: rows.map((r) => ({ apiName: r.apiName, tier: r.tier, points: r.points, rarity: r.rarityAtUnlock })),
    missing: apiNames.filter((n) => !found.has(n)),
    isPlatinum: ug?.isPlatinum ?? false,
    becamePlatinum: !wasPlatinum && (ug?.isPlatinum ?? false),
    platinumPoints: ug?.platinumPoints ?? null,
    totals: await repo.getProfileTotals(userId),
  };
}

export async function registerLocalGames(
  deps: Deps,
  userId: string,
  steamId: string,
  appIds: number[],
  /** Steam'e sorulacak her oyun için bir hak harcar; hak bitince kalanlar atlanır. */
  allowSteamCheck: () => Promise<boolean> = async () => true,
): Promise<{ added: number[]; skipped: number[] }> {
  const { steam, repo } = deps;
  const ids = [...new Set(appIds)].slice(0, MAX_LOCAL_GAMES);
  const added: number[] = [];
  const skipped: number[] = [];
  let profileOpen = false;

  for (let i = 0; i < ids.length; i++) {
    const appId = ids[i];
    if (await repo.getUserGame(userId, gameIdFor(appId))) {
      skipped.push(appId);
      continue;
    }
    const gameId = gameIdFor(appId);
    const now = deps.now();
    if (await repo.isUnverified(userId, gameId, new Date(now.getTime() - UNVERIFIED_TTL_MS))) {
      skipped.push(appId);
      continue;
    }
    if (!(await allowSteamCheck())) {
      skipped.push(...ids.slice(i));
      break;
    }
    try {
      const answer = await steamConfirms(steam, steamId, appId);
      if (answer === 'private' && !profileOpen) {
        // Profil gizliyse burada hata fırlar: geçici durum yüzünden oyun "doğrulanamadı" diye işaretlenmez.
        await steam.getOwnedGames(steamId);
        profileOpen = true;
      }
      if (answer === 'yes') {
        await repo.addUserGame(userId, { appId, name: await steamName(steam, appId) }, 'shared');
        added.push(appId);
      } else {
        await repo.markUnverified(userId, gameId, now);
        skipped.push(appId);
      }
    } catch (e) {
      if (e instanceof SteamApiError && (e.code === 'RATE_LIMITED' || e.code === 'GAME_DETAILS_PRIVATE')) {
        skipped.push(...ids.slice(i));
        break;
      }
      skipped.push(appId);
    }
  }
  return { added, skipped };
}
