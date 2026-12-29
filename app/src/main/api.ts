// Rust komutlarının TypeScript karşılıkları (src-tauri/src/views.rs, commands.rs ile birebir).
import { k, t, type Lang } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import type { RoomData } from "./room/layout";

export type Tier = "bronze" | "silver" | "gold";
export interface Tiers { bronze: number; silver: number; gold: number }

export interface AchCard {
  gameId: string; appId: number; gameName: string; apiName: string; name: string;
  iconUrl: string | null; percent: number | null; tier: Tier; points: number; unlockedAt: string | null;
  note?: string | null;
}
export interface GameCard { gameId: string; appId: number; name: string; adult: boolean; headerUrl: string | null }
export interface ProfileView {
  personaName: string; avatarUrl: string | null; coverUrl: string | null; bio: string | null;
  level: number; levelInto: number; levelNext: number;
  totalPoints: number; achievementCount: number; platinumCount: number;
  tiers: Tiers; showcase: AchCard[]; recent: AchCard[]; platinums: GameCard[]; showInLeaderboard: boolean;
  /** Profilde görünen vitrinler, kullanıcının sırasıyla. */
  sections: SectionType[]; rarest: AchCard[];
  /** Vitrine konan platin kartları, son eklenen önce. */
  cards: PlatinumCardView[];
  /** Platin rafına seçilen oyunlar, sırasıyla; boşsa raf en son platinleri gösterir. */
  shelf: string[];
  /** Bu sürümün tanımadığı vitrinler (`store.ts`): gösterilmez, kaydederken korunur. */
  newerSections?: string[];
}
/** Platin kartının bilgileri. `startedAt`: ilk başarım; `no`: kaçıncı platin (bilinmiyorsa null). */
export interface PlatinumCardView {
  gameId: string; appId: number; name: string; headerUrl: string | null; platinumAt: string | null; startedAt: string | null;
  playtimeMinutes: number; no: number | null; note: string;
}
export type SectionType = "featured" | "rarest" | "platinums" | "recent" | "cards";
export interface MonthCount { year: number; month: number; unlocks: number; platinums: number }
export interface GameRow {
  gameId: string; appId: number; name: string; unlocked: number; total: number; isPlatinum: boolean; platinumAt?: string | null;
  lastPlayed: string | null; playtimeMinutes: number; adult: boolean; headerUrl: string | null;
  /** Profilden gizlendi: sayılara katılmaz, listelerde yalnızca "Gizlenenler"de görünür. */
  hidden?: boolean;
  /** Yıldız, yarımlarla: 1-10. */
  rating?: number | null; review?: string | null;
}
export interface AchRow {
  apiName: string; name: string; description: string; hidden: boolean; iconUrl: string | null; iconGrayUrl: string | null;
  percent: number | null; tier: Tier; points: number; unlockedAt: string | null;
  /** Kullanıcının kendi notu. */
  note?: string | null;
}
/** Steam'in saydığı başarımda gelinen yer: "57/100". */
export interface Progress { current: number; max: number }
/** `hours` 0-23; `weekdays` pazartesiden başlar. */
export interface Extras { stats: { games: number; completion: number; remaining: number; perDay: number }; hours: number[]; weekdays: number[] }
export interface GameDetail { game: GameRow; tiers: Tiers; achievements: AchRow[] }
export interface ShowcaseItem { gameId: string; apiName: string }
export interface ProfileEdit { bio: string | null; showcase: ShowcaseItem[]; showInLeaderboard: boolean | null; sections?: string[]; shelf?: string[] }
export type MediaKind = "cover" | "avatar";
export interface SettingsView { notifications: boolean; sound: boolean; volume: number; autostart: boolean; language: Lang }
export type UpdateState = "checking" | "upToDate" | "downloading" | "readyAfterGame" | "failed" | "disabled";
export interface AppInfo { version: string; update: UpdateState }

export const api = {
  profile: () => invoke<ProfileView>("get_profile"),
  timeline: (tz: string) => invoke<MonthCount[]>("get_timeline", { tz }),
  extras: (tz: string) => invoke<Extras>("get_extras", { tz }),
  games: () => invoke<GameRow[]>("get_games"),
  game: (gameId: string) => invoke<GameDetail>("get_game", { gameId }),
  /** Bu bilgisayardaki Steam dosyalarından, başarım adına göre; okunamazsa `null`. */
  progress: (gameId: string) => invoke<Record<string, Progress> | null>("get_progress", { gameId }),
  /** Kartı notuyla vitrine koyar ya da yeniler; `null` vitrinden kaldırır. */
  setPlatinumCard: (gameId: string, note: string | null) => invoke<void>("set_platinum_card", { gameId, note }),
  /** Boş not siler. */
  setAchievementNote: (gameId: string, apiName: string, note: string) => invoke<void>("set_achievement_note", { gameId, apiName, note }),
  /** İkisi de boşsa siler. */
  setGameReview: (gameId: string, rating: number | null, review: string) => invoke<void>("set_game_review", { gameId, rating, review }),
  room: () => invoke<RoomData>("get_room"),
  /** Platin kitabının içindeki not; boş not siler. */
  setRoomNote: (gameId: string, note: string) => invoke<void>("set_room_note", { gameId, note }),
  /** Şöminenin üstündeki oyun; `null`: en yeni platin. */
  setRoomHero: (gameId: string | null) => invoke<void>("set_room_hero", { gameId }),
  setGameHidden: (gameId: string, hidden: boolean) => invoke<void>("set_game_hidden", { gameId, hidden }),
  searchUnlocked: (query: string) => invoke<AchCard[]>("search_unlocked", { query }),
  saveProfile: (edit: ProfileEdit) => invoke<void>("save_profile", { edit }),
  uploadMedia: (kind: MediaKind, bytes: Uint8Array) => invoke<string>("upload_media", { kind, bytes: Array.from(bytes) }),
  removeMedia: (kind: MediaKind) => invoke<void>("remove_media", { kind }),
  /** Başarımın nasıl açıldığını tarayıcıda aratır. */
  openGuide: (game: string, achievement: string) => invoke<void>("open_guide", { game, achievement }),
  /** Kartı Resimler klasörüne kaydeder ve klasörde gösterir. */
  saveCard: (game: string, bytes: Uint8Array) => invoke<void>("save_card", { game, bytes: Array.from(bytes) }),
  settings: () => invoke<SettingsView>("get_settings"),
  setSettings: (view: SettingsView) => invoke<void>("set_settings", { view }),
  appInfo: () => invoke<AppInfo>("get_app_info"),
  signOut: () => invoke<void>("sign_out"),
  unsentCount: () => invoke<number>("unsent_count"),
  previewSound: (tier: Tier) => invoke<void>("preview_sound", { tier }),
};

/** Çekirdek hataları Türkçe gönderir; sözlükte karşılıkları vardır. */
export const errorText = (e: unknown): string => t(typeof e === "string" ? e : k("Beklenmeyen bir hata oldu. Yeniden dene."));
