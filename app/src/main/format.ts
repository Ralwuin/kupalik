// Türkçe biçimlendirme: sayılar, yüzdeler, "ne zaman" metinleri.

const ints = new Intl.NumberFormat("tr-TR");
const oneDecimal = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const longDate = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric" });

export const monthsTr = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

export const fmtInt = (n: number): string => ints.format(n);

const twoDecimals = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Nadirlik yüzdesi: tek ondalık; çok nadirlerde (%0,1'in altı) iki ondalık, en az %0,01 — "%0,0" görünmez. */
export function fmtPercent(p: number | null | undefined): string {
  if (p == null) return "—";
  if (p <= 0) return "%0";
  if (p < 0.1) return `%${twoDecimals.format(Math.max(0.01, p))}`;
  return `%${oneDecimal.format(p)}`;
}

/** Oynama süresi: bir saatin altında dakika, üstünde yuvarlanmış saat ("0 saat" görünmez). */
export function fmtPlaytime(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} dk`;
  return `${fmtInt(Math.round(minutes / 60))} saat`;
}

export const fmtDate = (iso: string): string => longDate.format(new Date(iso));

export function timeAgoTr(iso: string, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "az önce";
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`;
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`;
  if (s < 2 * 86400) return "dün";
  if (s < 30 * 86400) return `${Math.floor(s / 86400)} gün önce`;
  return fmtDate(iso);
}
