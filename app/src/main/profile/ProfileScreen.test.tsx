import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Extras, ProfileView } from "../api";

let empty: ProfileView = {
  personaName: "Yeni Oyuncu", avatarUrl: null, coverUrl: null, bio: null, level: 1, levelInto: 0, levelNext: 100,
  totalPoints: 0, achievementCount: 0, platinumCount: 0, tiers: { bronze: 0, silver: 0, gold: 0 },
  showcase: [], recent: [], platinums: [], showInLeaderboard: true, sections: [], rarest: [],
};
const timeline = vi.fn().mockResolvedValue([]);
const full: Extras = {
  milestones: [
    { kind: "fastest_platinum", n: null, gameId: "steam:7", gameName: "Hızlı Oyun", name: null, iconUrl: null, at: "2026-03-01T00:00:00Z", minutes: 136 },
    { kind: "nth", n: 1000, gameId: "steam:8", gameName: "Bininci Oyun", name: "Bininci Ad", iconUrl: null, at: "2025-03-12T10:00:00Z", minutes: null },
    { kind: "first", n: null, gameId: "steam:9", gameName: "İlk Oyun", name: "İlk Ad", iconUrl: null, at: "2015-03-02T10:00:00Z", minutes: null },
  ],
  stats: { games: 312, completion: 41.2, remaining: 9874, perDay: 1.46 },
  hours: Array.from({ length: 24 }, (_, i) => (i === 21 ? 9 : 1)), weekdays: [1, 1, 1, 1, 1, 8, 2],
};
const extras = vi.fn().mockResolvedValue(full);
const locked = vi.fn().mockResolvedValue([]);
vi.mock("../store", () => ({ loadProfile: () => Promise.resolve(empty) }));
const card = (n: string) => ({ gameId: "steam:1", appId: 1, gameName: "Oyun", apiName: n, name: n, iconUrl: null, percent: 1, tier: "gold" as const, points: 0, unlockedAt: "2026-01-01T00:00:00Z" });
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api: { timeline: () => timeline(), extras: () => extras(), locked: (...a: unknown[]) => locked(...a) } }));

import { History } from "./History";
import { ProfileScreen } from "./ProfileScreen";

const nav = { screen: { name: "profile" as const }, canBack: false, go: vi.fn(), back: vi.fn() };
afterEach(cleanup);

describe("ProfileScreen", () => {
  test("a profile starts empty: no showcase until one is added", async () => {
    render(<ProfileScreen nav={nav} />);
    await screen.findByText("Yeni Oyuncu");
    expect(screen.getByText(/Profilin henüz boş/)).toBeTruthy();
    expect(screen.queryByText("Son açılanlar")).toBeNull();
    expect(screen.queryByText("Platin rafı")).toBeNull();
    expect(document.body.textContent).not.toContain("NaN");
  });

  test("chosen showcases appear in the chosen order", async () => {
    const saved = empty;
    empty = { ...empty, sections: ["rarest", "recent"], rarest: [card("Çok Nadir")], recent: [card("Yeni Açılan")] };
    render(<ProfileScreen nav={nav} />);
    await screen.findByText("Çok Nadir");
    const heads = [...document.querySelectorAll("h3")].map((h) => h.textContent);
    expect(heads).toEqual(["En nadir başarımlarım", "Son açılanlar"]);
    expect(screen.queryByText(/Profilin henüz boş/)).toBeNull();
    empty = saved;
  });

  test("a game from the platinum shelf goes on stage first, and opens from there", async () => {
    const saved = empty;
    const game = (n: number, name: string) => ({ gameId: `steam:${n}`, appId: n, name, adult: false, headerUrl: null });
    empty = { ...empty, platinumCount: 2, platinums: [game(10, "Birinci Oyun"), game(20, "İkinci Oyun")] };
    const { unmount } = render(<ProfileScreen nav={nav} />);
    await screen.findByText("Yeni Oyuncu");
    expect(document.querySelector(".scene img")).toBeNull(); // raf eklenmediyse sahne de boş
    unmount();
    empty = { ...empty, sections: ["platinums"] };
    render(<ProfileScreen nav={nav} />);
    await screen.findByText("Yeni Oyuncu");
    const onStage = () => [...document.querySelectorAll<HTMLImageElement>(".scene img")].pop()!.src;
    expect(onStage()).toContain("/10/library_hero.jpg");
    fireEvent.click(screen.getByRole("button", { name: "İkinci Oyun, sahneye çıkar" }));
    expect(onStage()).toContain("/20/library_hero.jpg");
    expect(nav.go).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "İkinci Oyun, oyuna git" }));
    expect(nav.go).toHaveBeenCalledWith({ name: "game", gameId: "steam:20" });
    empty = saved;
  });

  test("an old history chart says that it could not be refreshed", () => {
    const retry = vi.fn();
    render(<History rows={[]} error={null} stale total={5} onRetry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: /Başarım geçmişin/ }));
    expect(screen.getByText(/Yenilenemedi/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  test("history chart is hidden until Göster, then shows this year", async () => {
    render(<ProfileScreen nav={nav} />);
    await screen.findByText("Yeni Oyuncu");
    expect(document.querySelector(".chart")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Başarım geçmişin/ }));
    await waitFor(() => expect(document.querySelector(".chart")).not.toBeNull());
    expect(screen.getByText("Gizle")).toBeTruthy();
    const picker = screen.getByRole("button", { name: /Yıl seç/ });
    expect(picker.textContent).toContain("2026");
    expect(screen.queryByRole("option", { name: /2007/ })).toBeNull();
    fireEvent.click(picker);
    const options = screen.getAllByRole("option");
    expect(options[0].textContent).toContain("2026");
    expect(options[options.length - 1].textContent).toContain("2007");
    fireEvent.click(screen.getByRole("option", { name: /2015/ }));
    expect(screen.queryByRole("option")).toBeNull();
    expect(screen.getByRole("button", { name: /Yıl seç/ }).textContent).toContain("2015");
  });

  test("points are not shown anywhere on the profile", async () => {
    render(<ProfileScreen nav={nav} />);
    await screen.findByText("Yeni Oyuncu");
    expect(document.body.textContent).not.toMatch(/puan/i);
    expect(document.body.textContent).not.toContain("0 / 100");
  });

  test("the new year appears in the list even if the window stayed open", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 31, 23, 0));
    const rows = [{ year: 2026, month: 12, unlocks: 3, platinums: 0 }];
    const el = () => <History rows={rows} error={null} total={3} onRetry={() => {}} />;
    const { rerender } = render(el());
    vi.setSystemTime(new Date(2027, 0, 1, 10, 0));
    rerender(el());
    fireEvent.click(screen.getByRole("button", { name: /Başarım geçmişin/ }));
    fireEvent.click(screen.getByRole("button", { name: /Yıl seç/ }));
    expect(screen.getAllByRole("option")[0].textContent).toContain("2027");
    vi.useRealTimers();
  });

  const withSections = async (sections: ProfileView["sections"], f: () => Promise<void>) => {
    const saved = empty;
    empty = { ...empty, sections };
    render(<ProfileScreen nav={nav} />);
    await screen.findByText("Yeni Oyuncu");
    await f();
    empty = saved;
  };

  test("milestones say which achievement it was and open its game", () => withSections(["milestones"], async () => {
    await screen.findByText("1.000. başarımın");
    expect(screen.getByText("İlk başarımın")).toBeTruthy();
    expect(screen.getByText("En hızlı platinin")).toBeTruthy();
    expect(screen.getByText(/2 saat 16 dk/)).toBeTruthy();
    expect(screen.getByText(/12 Mart 2025/)).toBeTruthy();
    fireEvent.click(screen.getByText("Bininci Ad"));
    expect(nav.go).toHaveBeenCalledWith({ name: "game", gameId: "steam:8" });
  }));

  test("the numbers showcase never talks about points", () => withSections(["stats"], async () => {
    await screen.findByText("312");
    expect(screen.getByText("%41,2")).toBeTruthy();
    expect(screen.getByText("9.874")).toBeTruthy();
    expect(screen.getByText("1,5")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/puan/i);
  }));

  test("what is next shows a few easy ones and leads to the whole list", () => withSections(["next"], async () => {
    expect(locked).toHaveBeenCalledWith(true, 0);
    await screen.findByText(/Şu an önerecek başarım yok/);
    fireEvent.click(screen.getByRole("button", { name: "Tümünü gör" }));
    expect(nav.go).toHaveBeenCalledWith({ name: "log", tab: "locked" });
  }));

  test("a showcase that could not load says so and can be tried again; the rest of the profile stays", () => {
    extras.mockRejectedValueOnce("İnternet yok.");
    return withSections(["stats"], async () => {
      await screen.findByText("İnternet yok.");
      fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
      await screen.findByText("312");
    });
  });

  test("the opened history also tells the usual day and hour", async () => {
    render(<ProfileScreen nav={nav} />);
    await screen.findByText("Yeni Oyuncu");
    expect(screen.queryByText(/cumartesi/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Başarım geçmişin/ }));
    expect(await screen.findByText(/En çok cumartesi günü/)).toBeTruthy();
    expect(screen.getByText(/En çok 21.00 ile 22.00 arasında/)).toBeTruthy();
  });
});
