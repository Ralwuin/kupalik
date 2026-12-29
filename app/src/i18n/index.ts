// Arayüz dili. Metinler kodda Türkçe yazılır; Türkçesi sözlüklerin anahtarıdır (en.ts, es.ts).
// Başarım adları ve açıklamaları burada çevrilmez: Steam'in o dildeki aslı sunucudan gelir.
import { Fragment, createElement, useSyncExternalStore, type ReactNode } from "react";
import en from "./en";
import es from "./es";

export type Lang = "tr" | "en" | "es";
/** Her dil kendi adıyla. */
export const LANGS: { key: Lang; name: string }[] = [{ key: "tr", name: "Türkçe" }, { key: "en", name: "English" }, { key: "es", name: "Español" }];

const DICT: Record<Lang, Record<string, string> | null> = { tr: null, en, es };
const LOCALE: Record<Lang, string> = { tr: "tr-TR", en: "en-US", es: "es-ES" };

let current: Lang = "tr";
export const getLang = (): Lang => current;
export const locale = (): string => LOCALE[current];

const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** Kökte çağrılır: dil değişince altındaki her şey yeniden çizilir, ekranların durumu kalır. */
export const useLang = (): Lang => useSyncExternalStore(subscribe, getLang);

export function setLang(lang: unknown) {
  current = lang === "en" || lang === "es" ? lang : "tr";
  document.documentElement.lang = current;
  listeners.forEach((f) => f());
}

type Params = Record<string, string | number>;

/** Metnin geçerli dildeki hali. `{ad}` yerlerine değerler, sayılar dilin yazımıyla girer. Çeviride "tekil|çoğul" varsa `n` seçer. */
export function t(tr: string, params: Params = {}): string {
  let s = DICT[current]?.[tr] ?? tr;
  if (s.includes("|")) s = s.split("|")[params.n === 1 ? 0 : 1];
  return s.replace(/\{(\w+)\}/g, (all, name: string) => {
    const v = params[name];
    return v === undefined ? all : typeof v === "number" ? new Intl.NumberFormat(locale()).format(v) : v;
  });
}

/** Yıldızlı kısmı kalın yazılan metin: "… **böyle** …". */
export const rich = (tr: string): ReactNode => t(tr).split("**").map((s, i) => createElement(i % 2 ? "b" : Fragment, { key: i }, s));

/** Sonradan `t()` ile çevrilecek metni işaretler (sabit listelerde); sözlük denetimi bunları da bulur. */
export const k = (tr: string): string => tr;
