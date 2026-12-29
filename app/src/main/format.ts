// Geçerli dilde biçimlendirme: sayılar, yüzdeler, tarihler, "ne zaman" metinleri.
import { getLang, locale, t } from "../i18n";

/** Biçimleyici kurmak yavaştır: dil başına bir kez kurulur. */
function perLang<T>(make: (locale: string) => T): () => T {
  const made = new Map<string, T>();
  return () => {
    const l = locale();
    if (!made.has(l)) made.set(l, make(l));
    return made.get(l)!;
  };
}
const digits = (n: number) => perLang((l) => new Intl.NumberFormat(l, { minimumFractionDigits: n, maximumFractionDigits: n }));

const ints = perLang((l) => new Intl.NumberFormat(l));
const oneDecimal = digits(1);
const twoDecimals = digits(2);
// İspanyolcada uzun ay adı ("29 de diciembre de 2026") listelerde satıra sığmaz; kısası yazılır: "29 dic 2026".
const longDate = perLang((l) => new Intl.DateTimeFormat(l, { day: "numeric", month: l === "es-ES" ? "short" : "long", year: "numeric" }));

/** Ocaktan aralığa kısa ay adları. */
export const months = perLang((l) => {
  const f = new Intl.DateTimeFormat(l, { month: "short" });
  return Array.from({ length: 12 }, (_, i) => f.format(new Date(2026, i, 1)));
});
const days = (weekday: "long" | "short") => perLang((l) => {
  const f = new Intl.DateTimeFormat(l, { weekday });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2026, 5, 1 + i))); // 1 Haziran 2026 pazartesi
});
/** Pazartesiden pazara gün adları. */
export const dayNames = days("long");
export const shortDays = days("short");

export const fmtInt = (n: number): string => ints().format(n);

const percent = (n: string) => ({ tr: `%${n}`, en: `${n}%`, es: `${n} %` })[getLang()];

/** Tam sayı yüzde. */
export const fmtWhole = (n: number): string => percent(fmtInt(n));

/** Nadirlik yüzdesi: tek ondalık; çok nadirlerde (%0,1'in altı) iki ondalık, en az %0,01 — "%0,0" görünmez. */
export function fmtPercent(p: number | null | undefined): string {
  if (p == null) return "—";
  if (p <= 0) return percent("0");
  if (p < 0.1) return percent(twoDecimals().format(Math.max(0.01, p)));
  return percent(oneDecimal().format(p));
}

/** Oynama süresi: bir saatin altında dakika, üstünde yuvarlanmış saat ("0 saat" görünmez). */
export function fmtPlaytime(minutes: number): string {
  if (minutes < 60) return t("{n} dk", { n: Math.max(1, Math.round(minutes)) });
  return t("{n} saat", { n: Math.round(minutes / 60) });
}

/** Süre, en büyük iki birimiyle: "2 yıl 2 ay", "3 gün 5 saat", "45 dk". */
export function fmtSpan(minutes: number): string {
  const all = Math.floor(minutes / 1440);
  const two = (a: string, b: string, n: number) => (n > 0 ? `${a} ${b}` : a);
  const MONTH = 30.44;
  const year = (n: number) => t("{n} yıl", { n });
  const month = (n: number) => t("{n} ay", { n });
  const day = (n: number) => t("{n} gün", { n });
  const hour = (n: number) => t("{n} saat", { n });
  const minute = (n: number) => t("{n} dk", { n });
  if (all >= 365) return two(year(Math.floor(all / 365)), month(Math.floor((all % 365) / MONTH)), Math.floor((all % 365) / MONTH));
  if (all >= 31) return two(month(Math.floor(all / MONTH)), day(Math.floor(all % MONTH)), Math.floor(all % MONTH));
  if (all >= 1) return two(day(all), hour(Math.floor((minutes % 1440) / 60)), Math.floor((minutes % 1440) / 60));
  if (minutes >= 60) return two(hour(Math.floor(minutes / 60)), minute(Math.floor(minutes % 60)), Math.floor(minutes % 60));
  return minute(Math.max(1, Math.floor(minutes)));
}

/** Tek ondalıklı sayı; sıfırdan büyük ama çok küçükse "0,1". */
export const fmtDecimal = (n: number): string => oneDecimal().format(n > 0 ? Math.max(0.1, n) : 0);

/** Yarım yıldızlı puan (1-10) yıldız sayısı olarak: "4", "4,5". */
export const fmtStars = (half: number): string => (half % 2 ? oneDecimal() : ints()).format(half / 2);

export const fmtDate = (iso: string): string => longDate().format(new Date(iso));

export function timeAgo(iso: string, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return t("az önce");
  if (s < 3600) return t("{n} dk önce", { n: Math.floor(s / 60) });
  if (s < 86400) return t("{n} sa önce", { n: Math.floor(s / 3600) });
  if (s < 2 * 86400) return t("dün");
  if (s < 30 * 86400) return t("{n} gün önce", { n: Math.floor(s / 86400) });
  return fmtDate(iso);
}
