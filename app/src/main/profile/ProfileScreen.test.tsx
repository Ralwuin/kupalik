import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ProfileView } from "../api";

let empty: ProfileView = {
  personaName: "Yeni Oyuncu", avatarUrl: null, coverUrl: null, bio: null, level: 1, levelInto: 0, levelNext: 100,
  totalPoints: 0, achievementCount: 0, platinumCount: 0, tiers: { bronze: 0, silver: 0, gold: 0 },
  showcase: [], recent: [], platinums: [], showInLeaderboard: true, sections: [], rarest: [],
};
const timeline = vi.fn().mockResolvedValue([]);
vi.mock("../store", () => ({ loadProfile: () => Promise.resolve(empty) }));
const card = (n: string) => ({ gameId: "steam:1", appId: 1, gameName: "Oyun", apiName: n, name: n, iconUrl: null, percent: 1, tier: "gold" as const, points: 0, unlockedAt: "2026-01-01T00:00:00Z" });
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api: { timeline: () => timeline() } }));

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
});
