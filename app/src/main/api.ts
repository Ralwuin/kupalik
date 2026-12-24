// Rust komutlarının TypeScript karşılıkları (src-tauri/src/views.rs, commands.rs ile birebir).
import { invoke } from "@tauri-apps/api/core";

export type Tier = "bronze" | "silver" | "gold";
export interface Tiers { bronze: number; silver: number; gold: number }

export interface AchCard {
  gameId: string; appId: number; gameName: string; apiName: string; name: string;
  iconUrl: string | null; percent: number | null; tier: Tier; points: number; unlockedAt: string | null;
}
export interface GameCard { gameId: string; appId: number; name: string; adult: boolean; headerUrl: string | null }
export interface ProfileView {
  personaName: string; avatarUrl: string | null; coverUrl: string | null; bio: string | null;
  level: number; levelInto: number; levelNext: number;
  totalPoints: number; achievementCount: number; platinumCount: number;
  tiers: Tiers; showcase: AchCard[]; recent: AchCard[]; platinums: GameCard[]; showInLeaderboard: boolean;
  /** Profilde görünen vitrinler, kullanıcının sırasıyla. */
  sections: SectionType[]; rarest: AchCard[];
  /** Bu sürümün tanımadığı vitrinler (`store.ts`): gösterilmez, kaydederken korunur. */
  newerSections?: string[];
}
export type SectionType = "featured" | "rarest" | "platinums" | "recent" | "milestones" | "next" | "stats";
export interface MonthCount { year: number; month: number; unlocks: number; platinums: number }
export interface GameRow {
  gameId: string; appId: number; name: string; unlocked: number; total: number; isPlatinum: boolean; platinumAt?: string | null;
  lastPlayed: string | null; playtimeMinutes: number; adult: boolean; headerUrl: string | null;
}
export interface AchRow {
  apiName: string; name: string; description: string; hidden: boolean; iconUrl: string | null; iconGrayUrl: string | null;
  percent: number | null; tier: Tier; points: number; unlockedAt: string | null;
}
/** Hangi oyundan olduğu bilinen başarım satırı (Başarımlar ekranı). */
export interface LogRow extends AchRow { gameId: string; gameName: string }
export interface Milestone {
  kind: "first" | "nth" | "first_platinum" | "latest_platinum" | "fastest_platinum";
  n: number | null; gameId: string; gameName: string; name: string | null; iconUrl: string | null; at: string; minutes: number | null;
}
/** `hours` 0-23; `weekdays` pazartesiden başlar. */
export interface Extras { milestones: Milestone[]; stats: { games: number; completion: number; remaining: number; perDay: number }; hours: number[]; weekdays: number[] }
export interface GameDetail { game: GameRow; tiers: Tiers; achievements: AchRow[] }
export interface ShowcaseItem { gameId: string; apiName: string }
export interface ProfileEdit { bio: string | null; showcase: ShowcaseItem[]; showInLeaderboard: boolean | null; sections?: string[] }
export type MediaKind = "cover" | "avatar";
export interface SettingsView { notifications: boolean; sound: boolean; volume: number; autostart: boolean; showInLeaderboard: boolean | null }
export type UpdateState = "checking" | "upToDate" | "downloading" | "readyAfterGame" | "failed" | "disabled";
export interface AppInfo { version: string; update: UpdateState }

export const api = {
  profile: () => invoke<ProfileView>("get_profile"),
  timeline: (tz: string) => invoke<MonthCount[]>("get_timeline", { tz }),
  extras: (tz: string) => invoke<Extras>("get_extras", { tz }),
  unlockLog: (tier: Tier | null, rarest: boolean, page: number) => invoke<LogRow[]>("get_unlock_log", { tier, rarest, page }),
  /** `pick`: son oynanan dört oyundan birer kolay başarım; değilse hepsi, sayfa sayfa. */
  locked: (pick: boolean, page: number) => invoke<LogRow[]>("get_locked", { pick, page }),
  games: () => invoke<GameRow[]>("get_games"),
  game: (gameId: string) => invoke<GameDetail>("get_game", { gameId }),
  searchUnlocked: (query: string) => invoke<AchCard[]>("search_unlocked", { query }),
  saveProfile: (edit: ProfileEdit) => invoke<void>("save_profile", { edit }),
  uploadMedia: (kind: MediaKind, bytes: Uint8Array) => invoke<string>("upload_media", { kind, bytes: Array.from(bytes) }),
  removeMedia: (kind: MediaKind) => invoke<void>("remove_media", { kind }),
  setLeaderboardVisible: (visible: boolean) => invoke<void>("set_leaderboard_visible", { visible }),
  settings: () => invoke<SettingsView>("get_settings"),
  setSettings: (view: SettingsView) => invoke<void>("set_settings", { view }),
  appInfo: () => invoke<AppInfo>("get_app_info"),
  signOut: () => invoke<void>("sign_out"),
  unsentCount: () => invoke<number>("unsent_count"),
  previewSound: (tier: Tier) => invoke<void>("preview_sound", { tier }),
};

export const errorText = (e: unknown): string => (typeof e === "string" ? e : "Beklenmeyen bir hata oldu. Yeniden dene.");
