import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Extras, GameRow, ProfileView } from "../api";

let empty: ProfileView = {
  personaName: "Yeni Oyuncu", avatarUrl: null, coverUrl: null, bio: null, level: 1, levelInto: 0, levelNext: 100,
  totalPoints: 0, achievementCount: 0, platinumCount: 0, tiers: { bronze: 0, silver: 0, gold: 0 },
  showcase: [], recent: [], platinums: [], shelf: [], showInLeaderboard: true, sections: [], rarest: [], cards: [],
};
const timeline = vi.fn().mockResolvedValue([]);
const full: Extras = {
  stats: { games: 312, completion: 41.2, remaining: 9874, perDay: 1.46 },
  hours: Array.from({ length: 24 }, (_, i) => (i === 21 ? 9 : 1)), weekdays: [1, 1, 1, 1, 1, 8, 2],
};
const extras = vi.fn().mockResolvedValue(full);
const gameRow = (n: number, p: Partial<GameRow>): GameRow => ({ gameId: `steam:${n}`, appId: n, name: `Oyun ${n}`, unlocked: 5, total: 10, isPlatinum: false, lastPlayed: `2026-01-${String(n).padStart(2, "0")}T00:00:00Z`, playtimeMinutes: 1, adult: false, headerUrl: null, ...p });
const games = [...Array.from({ length: 12 }, (_, i) => gameRow(i + 10, {})), gameRow(30, { name: "Başlanmamış", unlocked: 0 }), gameRow(31, { name: "Gizlenmiş", hidden: true })];
vi.mock("../store", () => ({ loadProfile: () => Promise.resolve(empty), loadGames: () => Promise.resolve(games) }));
const card = (n: string) => ({ gameId: "steam:1", appId: 1, gameName: "Oyun", apiName: n, name: n, iconUrl: null, percent: 1, tier: "gold" as const, points: 0, unlockedAt: "2026-01-01T00:00:00Z" });
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api: { timeline: () => timeline(), extras: () => extras() } }));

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

  /** Başarımı olan bir oyuncunun profili; hiç vitrin eklenmemiş. */
  const played = async (more: Partial<ProfileView>, f: () => Promise<void>) => {
    const saved = empty;
    empty = { ...empty, achievementCount: 60, ...more };
    try {
      render(<ProfileScreen nav={nav} />);
      await screen.findByText("Yeni Oyuncu");
      await f();
    } finally {
      empty = saved;
    }
  };

  test("numbers, games and rarest are on every profile, nothing to add", () => played({ rarest: [card("Çok Nadir")] }, async () => {
    await screen.findByText("312");
    expect(screen.getByText("%41,2")).toBeTruthy();
    expect(screen.getByText("9.874")).toBeTruthy();
    expect(screen.getByText("1,5")).toBeTruthy();
    expect([...document.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Oyunların", "En nadirlerin"]);
    expect(document.body.textContent).not.toMatch(/puan/i);
    expect(screen.queryByText(/Profilin henüz boş/)).toBeNull();
  }));

  test("the games are the last ones played, at most ten, and only started ones", () => played({}, async () => {
    const first = await screen.findByRole("button", { name: /^Oyun 21/ });
    const rows = [...document.querySelectorAll(".pgame")];
    expect(rows).toHaveLength(10);
    expect(rows[0]).toBe(first);
    expect(first.textContent).toContain("5/10");
    expect(screen.queryByText("Başlanmamış")).toBeNull();
    expect(screen.queryByText("Gizlenmiş")).toBeNull();
    fireEvent.click(first);
    expect(nav.go).toHaveBeenCalledWith({ name: "game", gameId: "steam:21" });
  }));

  test("the rarest are not listed twice when they are also a showcase", () => played({ sections: ["rarest"], rarest: [card("Çok Nadir")] }, async () => {
    await screen.findByText("312");
    expect(screen.getAllByText("Çok Nadir")).toHaveLength(1);
    expect(document.querySelector(".pcols, aside")).toBeNull(); // sağda gösterecek bir şey yoksa boş sütun kalmaz
  }));

  test("platinum cards show the last note and open the whole card", () => played({
    sections: ["cards"],
    cards: [{ gameId: "steam:7", appId: 7, name: "Biten Oyun", headerUrl: null, platinumAt: "2026-05-01T10:00:00Z", startedAt: null, playtimeMinutes: 600, no: null, note: "Bir daha asla" }],
  }, async () => {
    expect(screen.getByText("Platin kartlarım")).toBeTruthy();
    expect(screen.getByText("Bir daha asla")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Biten Oyun platin kartı, Bir daha asla, 1 Mayıs 2026/ }));
    expect(await screen.findByRole("dialog", { name: "Platin kartı" })).toBeTruthy();
  }));

  test("an empty card showcase tells how to add one", () => played({ sections: ["cards"] }, async () => {
    expect(screen.getByText(/Henüz kart koymadın/)).toBeTruthy();
  }));

  test("numbers that could not load say so once and can be tried again; the rest stays", () => {
    extras.mockRejectedValueOnce("İnternet yok.");
    return played({}, async () => {
      await screen.findByText("İnternet yok.");
      expect(screen.getByText("Oyunların")).toBeTruthy();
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

test("the platinum shelf shows the chosen games in order, or the latest ones", async () => {
  const saved = empty;
  const platinums = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ gameId: `steam:${n}`, appId: n, name: `Raf ${n}`, adult: false, headerUrl: null }));
  const names = () => [...document.querySelectorAll(".shelf button[aria-label]")].map((b) => b.getAttribute("aria-label")!.split(",")[0]);
  empty = { ...empty, sections: ["platinums"], platinumCount: 7, platinums, shelf: ["steam:6", "steam:2", "steam:99"] };
  const first = render(<ProfileScreen nav={nav} />);
  await screen.findByText("5 platin daha");
  expect(names()).toEqual(["Raf 6", "Raf 2"]);
  first.unmount();
  empty = { ...empty, shelf: [] };
  render(<ProfileScreen nav={nav} />);
  await screen.findByText("2 platin daha");
  expect(names()).toEqual(["Raf 1", "Raf 2", "Raf 3", "Raf 4", "Raf 5"]);
  empty = saved;
});
