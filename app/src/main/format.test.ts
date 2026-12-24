import { describe, expect, test } from "vitest";
import { fmtInt, fmtPercent, fmtPlaytime, fmtSpan, monthsTr, timeAgoTr } from "./format";

describe("format", () => {
  test("numbers use Turkish grouping", () => {
    expect(fmtInt(11826)).toBe("11.826");
    expect(fmtInt(0)).toBe("0");
  });

  test("percent uses a comma and one decimal", () => {
    expect(fmtPercent(0.3)).toBe("%0,3");
    expect(fmtPercent(12.94)).toBe("%12,9");
    expect(fmtPercent(null)).toBe("—");
    // Çok nadir başarımlar "%0,0" görünmesin.
    expect(fmtPercent(0.03)).toBe("%0,03");
    expect(fmtPercent(0.004)).toBe("%0,01");
    expect(fmtPercent(0)).toBe("%0");
  });

  test("time ago in Turkish", () => {
    const now = new Date("2026-12-16T12:00:00Z").getTime();
    const ago = (s: number) => timeAgoTr(new Date(now - s * 1000).toISOString(), now);
    expect(ago(20)).toBe("az önce");
    expect(ago(5 * 60)).toBe("5 dk önce");
    expect(ago(3 * 3600)).toBe("3 sa önce");
    expect(ago(30 * 3600)).toBe("dün");
    expect(ago(4 * 86400)).toBe("4 gün önce");
    expect(timeAgoTr("2025-03-12T10:00:00Z", now)).toBe("12 Mart 2025");
  });

  test("short month names", () => {
    expect(monthsTr).toEqual(["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"]);
  });

  test("play time under an hour is shown in minutes, never as 0 hours", () => {
    expect(fmtPlaytime(20)).toBe("20 dk");
    expect(fmtPlaytime(59)).toBe("59 dk");
    expect(fmtPlaytime(90)).toBe("2 saat");
    expect(fmtPlaytime(60 * 1234)).toBe("1.234 saat");
  });

  test("a span is told with its two biggest units", () => {
    expect(fmtSpan(194)).toBe("3 saat 14 dk");
    expect(fmtSpan(60)).toBe("1 saat");
    expect(fmtSpan(45)).toBe("45 dk");
    expect(fmtSpan(3 * 1440 + 5 * 60)).toBe("3 gün 5 saat");
    expect(fmtSpan(45 * 1440)).toBe("1 ay 14 gün");
    expect(fmtSpan(800 * 1440)).toBe("2 yıl 2 ay");
    expect(fmtSpan(364 * 1440)).toBe("11 ay 29 gün");
  });
});
