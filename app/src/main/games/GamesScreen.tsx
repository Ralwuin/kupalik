import type { Nav } from "../nav";
import { EmptyState } from "../ui/States";

// Geçici: sonraki görevde gerçek ekranla değiştirilir.
export function GamesScreen(_props: { nav: Nav; gameId?: string }) {
  return <EmptyState>Oyunlar yakında</EmptyState>;
}
