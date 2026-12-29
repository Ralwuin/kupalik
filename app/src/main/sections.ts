// Profil vitrinleri: kullanıcı profil düzenlemede ekler, eklediği sırayla görünür. Her profilde duran bölümler ProfileParts.tsx'te.
// Yeni bir vitrin türü eklemek için: buraya ve ProfileScreen'deki çizime ekle; sunucuda `sections`
// listesine değil, `cards_pos` gibi ayrı bir sütuna koy (v0.2.0 listede tanımadığı türü görünce çöker).
import { k } from "../i18n";
import type { SectionType } from "./api";

export const SECTION_INFO: Record<SectionType, { title: string; hint: string }> = {
  featured: { title: k("Öne çıkan başarımlar"), hint: k("Senin seçtiğin 4 başarım") },
  rarest: { title: k("En nadir başarımlarım"), hint: k("En az oyuncunun açtığı 4 başarımın, kendiliğinden") },
  platinums: { title: k("Platin rafı"), hint: k("Seçtiğin 5 oyun; seçmezsen en son platinlerin") },
  cards: { title: k("Platin kartlarım"), hint: k("Oyun sayfasından vitrine koyduğun kartlar") },
  recent: { title: k("Son açılanlar"), hint: k("En son açtığın başarımlar") },
};

export const SECTION_TYPES = Object.keys(SECTION_INFO) as SectionType[];
