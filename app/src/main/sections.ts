// Profil vitrinleri: kullanıcı profil düzenlemede ekler; profilde yalnızca eklenenler, eklenen sırayla görünür.
// Yeni bir vitrin türü eklemek için: buraya, sunucudaki `sections_valid` listesine ve ProfileScreen'deki çizime ekle.
import type { SectionType } from "./api";

export const SECTION_INFO: Record<SectionType, { title: string; hint: string }> = {
  featured: { title: "Öne çıkan başarımlar", hint: "Senin seçtiğin 4 başarım" },
  rarest: { title: "En nadir başarımlarım", hint: "En az oyuncunun açtığı 4 başarımın, kendiliğinden" },
  platinums: { title: "Platin rafı", hint: "Platin aldığın oyunlar" },
  recent: { title: "Son açılanlar", hint: "En son açtığın başarımlar" },
  milestones: { title: "Kilometre taşları", hint: "İlk başarımın, bininci başarımın, ilk ve en hızlı platinin" },
  next: { title: "Sırada ne var", hint: "Son oynadığın oyunlarda açması en kolay başarımlar" },
  stats: { title: "Sayılarla", hint: "Kaç oyun, ortalama tamamlama, kalan başarım, günlük ortalama" },
};

export const SECTION_TYPES = Object.keys(SECTION_INFO) as SectionType[];
