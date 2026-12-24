// Pencere açıkken paylaşılan önbellek: oyun listesi ve profil birden çok ekranda kullanılır.
import { api, type GameRow, type ProfileView } from "./api";
import { SECTION_INFO } from "./sections";

let games: Promise<GameRow[]> | null = null;
let profile: Promise<ProfileView> | null = null;

export function loadGames(force = false): Promise<GameRow[]> {
  if (force || !games) {
    const p = api.games();
    games = p;
    p.catch(() => {
      if (games === p) games = null;
    });
  }
  return games;
}

export function loadProfile(force = false): Promise<ProfileView> {
  if (force || !profile) {
    // Daha yeni bir sürümde eklenmiş, bu sürümün tanımadığı vitrin türü gösterilmez; kaydederken silinmesin diye saklanır.
    const known = (t: string) => t in SECTION_INFO;
    const p = api.profile().then((v) => ({ ...v, sections: v.sections.filter(known), newerSections: v.sections.filter((t) => !known(t)) }));
    profile = p;
    p.catch(() => {
      if (profile === p) profile = null;
    });
  }
  return profile;
}

/** Profil düzenlendikten ya da eşitleme bittikten sonra. */
export function invalidate() {
  games = null;
  profile = null;
}
