// Tablo güdümlü sahte Steam: aktarım mantığının testleri için.

import { SteamApiError } from '../steam-api.ts';
import type { OwnedGame, PlayerAchievement, SchemaAchievement, SteamApi, SteamErrorCode } from '../steam-api.ts';

export interface FakeSteamData {
  owned: OwnedGame[] | 'private';
  schemas: Record<number, string[]>; // appId → api adları
  percents: Record<number, Record<string, number>>;
  player: Record<number, Record<string, Date>>; // appId → açılan api adı → zaman
  /** `${method}:${appId}` → bir kez fırlatılacak hata */
  failOnce: Record<string, SteamErrorCode | 'BUG'>;
  names: Record<number, string>;
  /** appId → içerik etiketleri (null = mağazadan kalkmış); tanımsızsa [] */
  descriptors: Record<number, number[] | null>;
}

export class FakeSteam implements SteamApi {
  calls: Record<string, number> = {};
  data: FakeSteamData;

  constructor(data: Partial<FakeSteamData>) {
    this.data = { owned: [], schemas: {}, percents: {}, player: {}, failOnce: {}, names: {}, descriptors: {}, ...data };
  }

  private hit(method: string, appId?: number) {
    this.calls[method] = (this.calls[method] ?? 0) + 1;
    const key = `${method}:${appId}`;
    const code = this.data.failOnce[key];
    if (code) {
      delete this.data.failOnce[key];
      if (code === 'BUG') throw new Error(`fake bug on ${key}`);
      throw new SteamApiError(code, `fake ${code} on ${key}`);
    }
  }

  async getPlayerSummary(steamId: string) {
    this.hit('getPlayerSummary');
    return { steamId, personaName: 'Test', avatarUrl: '' };
  }

  async getOwnedGames(_steamId: string) {
    this.hit('getOwnedGames');
    if (this.data.owned === 'private') throw new SteamApiError('GAME_DETAILS_PRIVATE', 'private');
    return this.data.owned;
  }

  async getSchema(appId: number): Promise<SchemaAchievement[]> {
    this.hit('getSchema', appId);
    return (this.data.schemas[appId] ?? []).map((apiName) => ({
      apiName, name: apiName, description: '', hidden: false, iconUrl: '', iconGrayUrl: '',
    }));
  }

  async getGlobalPercentages(appId: number) {
    this.hit('getGlobalPercentages', appId);
    return new Map(Object.entries(this.data.percents[appId] ?? {}));
  }

  async getPlayerAchievements(_steamId: string, appId: number): Promise<PlayerAchievement[]> {
    this.hit('getPlayerAchievements', appId);
    if (!(appId in this.data.player) && !(appId in this.data.schemas)) {
      throw new SteamApiError('NO_STATS', 'no stats');
    }
    return Object.entries(this.data.player[appId] ?? {}).map(([apiName, unlockedAt]) => ({ apiName, unlockedAt }));
  }

  async getGameName(appId: number) {
    this.hit('getGameName', appId);
    return this.data.names[appId] ?? '';
  }

  async getContentDescriptors(appId: number) {
    this.hit('getContentDescriptors', appId);
    return appId in this.data.descriptors ? this.data.descriptors[appId] : [];
  }
}

export const owned = (appId: number, lastPlayed: Date | null = new Date('2026-12-01')): OwnedGame => ({
  appId, name: `Game ${appId}`, playtimeMinutes: 60, lastPlayed, iconUrl: null,
});
