// Profil vitrinleri: kullanıcı profil düzenlemede ekler, eklediği sırayla görünür. Her profilde duran bölümler ProfileParts.tsx'te.
// Yeni bir vitrin türü eklemek için: buraya ve ProfileScreen'deki çizime ekle; sunucuda `sections`
// listesine değil, `cards_pos` gibi ayrı bir sütuna koy (v0.2.0 listede tanımadığı türü görünce çöker).
import type { SectionType } from "./api";

export const SECTION_INFO: Record<SectionType, { title: string; hint: string }> = {
  featured: { title: "Öne çıkan başarımlar", hint: "Senin seçtiğin 4 başarım" },
  rarest: { title: "En nadir başarımlarım", hint: "En az oyuncunun açtığı 4 başarımın, kendiliğinden" },
  platinums: { title: "Platin rafı", hint: "Platin aldığın oyunlar" },
  cards: { title: "Platin kartlarım", hint: "Oyun sayfasından vitrine koyduğun kartlar" },
  recent: { title: "Son açılanlar", hint: "En son açtığın başarımlar" },
};

export const SECTION_TYPES = Object.keys(SECTION_INFO) as SectionType[];
