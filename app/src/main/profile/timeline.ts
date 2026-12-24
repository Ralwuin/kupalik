// Başarım geçmişi: sunucunun aylık sayılarından yıl yıl 12 aylık diziler ve grafik ölçeği.
import type { MonthCount } from "../api";

export interface YearData { year: number; total: number; months: number[]; platinumMonths: boolean[] }

/** Steam başarımları 2007'de başladı; daha eski tarihler (ör. boş tarihin okunduğu 1970) yok sayılır. */
export const MIN_YEAR = 2007;
/** Steam bazı eski açılışlarda tarihi boş verir; o zaman 1970 okunur. */
export const hasRealDate = (at: string): boolean => new Date(at).getFullYear() >= MIN_YEAR;

export function firstYear(rows: MonthCount[]): number | null {
  const ys = rows.map((r) => r.year).filter((y) => y >= MIN_YEAR);
  return ys.length ? Math.min(...ys) : null;
}

/** Bu yıldan 2007'ye, yeniden eskiye. */
export function buildYears(rows: MonthCount[], now: Date): YearData[] {
  const thisYear = now.getFullYear();
  const out: YearData[] = [];
  for (let y = thisYear; y >= MIN_YEAR; y--) {
    const months = Array(12).fill(0);
    const platinumMonths = Array(12).fill(false);
    for (const r of rows) {
      if (r.year !== y || r.month < 1 || r.month > 12) continue;
      months[r.month - 1] += r.unlocks;
      if (r.platinums > 0) platinumMonths[r.month - 1] = true;
    }
    out.push({ year: y, total: months.reduce((a, b) => a + b, 0), months, platinumMonths });
  }
  return out;
}

/** En yüksek ay ikinciden 3 kat fazlaysa ölçek ikinci × 1,3 olur ve o ay "taşan" olarak işaretlenir. */
export function chartScale(values: number[]): { cap: number; outliers: boolean[] } {
  const sorted = [...values].sort((a, b) => b - a);
  const [top = 0, second = 0] = sorted;
  const cap = second > 0 && top > second * 3 ? second * 1.3 : Math.max(1, top);
  return { cap, outliers: values.map((v) => v > cap) };
}

// "2013'ten", "2016'dan": son okunan sayıya göre ünlü uyumu.
const ONES = ["", "den", "den", "ten", "ten", "ten", "dan", "den", "den", "dan"];
const TENS = ["", "dan", "den", "dan", "tan", "den", "tan", "ten", "den", "dan"];
export function sinceYear(y: number): string {
  const ones = y % 10;
  const tens = Math.floor(y / 10) % 10;
  const suffix = ones ? ONES[ones] : tens ? TENS[tens] : "den"; // yüz / bin → "den"
  return `${y}'${suffix}`;
}
