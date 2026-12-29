import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { errorText } from "../main/api";
import { dayNames, fmtDate, fmtPercent, fmtSpan, fmtWhole, months, timeAgo } from "../main/format";
import en from "./en";
import es from "./es";
import { setLang, t } from "./index";

afterEach(() => setLang("tr"));

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
const sources = files("src").filter((f) => /\.tsx?$/.test(f) && !/\.test\.|preview|i18n/.test(f)).map((f) => [f, readFileSync(f, "utf8")] as const);
const CALL = /\b(?:t|k|rich)\(\s*("(?:[^"\\]|\\.)*")/g;
const keys = new Set(sources.flatMap(([, s]) => [...s.matchAll(CALL)].map((m) => JSON.parse(m[1]) as string)));

describe("dictionaries", () => {
  test("every text on screen is translated, and nothing else is kept", () => {
    // Çekirdeğin pencereye gönderdiği hatalar: test kısmı dışındaki, noktayla biten Türkçe cümleler.
    const rust = ["api", "auth", "commands", "engine", "queries"].flatMap((f) =>
      readFileSync(`src-tauri/src/${f}.rs`, "utf8").split("#[cfg(test)]")[0].split("\n")
        .filter((l) => !/^\s*\/\/|expect\(|eprintln!|pick\(/.test(l))
        .flatMap((l) => [...l.matchAll(/"([^"]*[ğışİçöüÇÖÜŞ ][^"]*\.)"/g)].map((m) => m[1])));
    expect(rust.length).toBeGreaterThan(20);
    const all = [...new Set([...keys, ...rust])].sort();
    expect(Object.keys(en).sort()).toEqual(all);
    expect(Object.keys(es).sort()).toEqual(all);
  });

  test("the translations take the same values", () => {
    const names = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].filter((n) => n !== "since" && n !== "year").sort();
    for (const d of [en, es]) {
      for (const [tr, text] of Object.entries(d)) {
        expect(text.trim(), tr).not.toBe("");
        for (const form of text.split("|")) expect(names(form), tr).toEqual(names(tr));
        expect(text.split("**").length, tr).toBe(tr.split("**").length);
      }
    }
  });

  test("no Turkish text is left outside t()", () => {
    const left = sources.flatMap(([f, s]) =>
      s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "").replace(CALL, "").split("\n")
        .filter((l) => /[çğıöşüÇĞİÖŞÜ]/.test(l.replace(/[Kk]upalık|ağışİ|Türkçe/g, "").replace(/\/ı\/g/g, "")))
        .map((l) => `${f}: ${l.trim()}`));
    expect(left).toEqual([]);
  });
});

describe("languages", () => {
  test("numbers, dates and plurals follow the language", () => {
    const now = new Date(2026, 11, 15, 12).getTime();
    const ago = (days: number) => new Date(now - days * 86400_000).toISOString();
    const all = () => [t("{n} başarım", { n: 1 }), t("{n} başarım", { n: 12345 }), fmtPercent(12.34), fmtWhole(7), fmtSpan(400 * 1440), timeAgo(ago(3), now), fmtDate(ago(0)), months()[7], dayNames()[0]];
    expect(all()).toEqual(["1 başarım", "12.345 başarım", "%12,3", "%7", "1 yıl 1 ay", "3 gün önce", "15 Aralık 2026", "Ağu", "Pazartesi"]);
    setLang("en");
    expect(all()).toEqual(["1 achievement", "12,345 achievements", "12.3%", "7%", "1 year 1 month", "3 days ago", "December 15, 2026", "Aug", "Monday"]);
    setLang("es");
    expect(all()).toEqual(["1 logro", "12.345 logros", "12,3 %", "7 %", "1 año 1 mes", "hace 3 días", "15 dic 2026", "ago", "lunes"]);
    expect(document.documentElement.lang).toBe("es");
  });

  test("errors from the core are shown in the chosen language, unknown ones as they came", () => {
    setLang("en");
    expect(errorText("Tarayıcı açılamadı.")).toBe("The browser couldn't be opened.");
    expect(errorText("Başka bir şey")).toBe("Başka bir şey");
    expect(errorText({})).toBe("Something went wrong. Try again.");
  });

  test("a value is never read as a pattern", () => {
    expect(t("{game} platin kartı", { game: "$& {n}" })).toBe("$& {n} platin kartı");
  });

  test("anything unknown is Turkish", () => {
    setLang("de");
    expect(t("Geri")).toBe("Geri");
  });
});
