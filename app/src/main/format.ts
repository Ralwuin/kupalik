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

/** Süre, en büyük iki birimiyle: "2 yıl 2 ay", "3 gün 5 saat", "45 dk". */
export function fmtSpan(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const two = (a: number, an: string, b: number, bn: string) => `${fmtInt(a)} ${an}${b > 0 ? ` ${b} ${bn}` : ""}`;
  const MONTH = 30.44;
  if (days >= 365) return two(Math.floor(days / 365), "yıl", Math.floor((days % 365) / MONTH), "ay");
  if (days >= 31) return two(Math.floor(days / MONTH), "ay", Math.floor(days % MONTH), "gün");
  if (days >= 1) return two(days, "gün", Math.floor((minutes % 1440) / 60), "saat");
  if (minutes >= 60) return two(Math.floor(minutes / 60), "saat", Math.floor(minutes % 60), "dk");
  return `${Math.max(1, Math.floor(minutes))} dk`;
}

/** Tek ondalıklı sayı; sıfırdan büyük ama çok küçükse "0,1". */
export const fmtDecimal = (n: number): string => oneDecimal.format(n > 0 ? Math.max(0.1, n) : 0);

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
