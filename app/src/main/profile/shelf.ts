import type { GameCard, ProfileView } from "../api";

/** Platin rafında en çok bu kadar oyun durur (sunucudaki sınır da böyle). */
export const SHELF = 5;

/** Seçilen oyunlar, sırasıyla. Artık platin olmayan ya da profilden gizlenen oyun düşer. */
export const chosenShelf = (p: ProfileView): GameCard[] => p.shelf.flatMap((id) => p.platinums.find((g) => g.gameId === id) ?? []);

/** Rafta görünenler: seçilenler, seçim yoksa en son platinler. */
export function shelfOf(p: ProfileView): GameCard[] {
  const chosen = chosenShelf(p);
  return chosen.length > 0 ? chosen : p.platinums.slice(0, SHELF);
}
