// Pencere açıkken paylaşılan önbellek: oyun listesi ve profil birden çok ekranda kullanılır.
import { api, type GameRow, type ProfileView } from "./api";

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
    const p = api.profile();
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
