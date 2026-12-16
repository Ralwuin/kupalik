import type { Nav } from "../nav";
import { EmptyState } from "../ui/States";

// Geçici: sonraki görevde gerçek ekranla değiştirilir.
export function SettingsScreen(_props: { nav: Nav; gameId?: string }) {
  return <EmptyState>Ayarlar yakında</EmptyState>;
}
