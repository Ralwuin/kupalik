import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GameRow, ProfileView } from "./api";
import type { Status } from "./Setup";

const listeners: Record<string, () => void> = {};
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, f: () => void) => {
    listeners[name] = f;
    return Promise.resolve(() => { delete listeners[name]; });
  },
}));
let count = 5;
let gameList: GameRow[] = [];
const profile = vi.fn();
const view = (): ProfileView => ({
  personaName: "Oyuncu", avatarUrl: null, coverUrl: null, bio: null, level: 1, levelInto: 0, levelNext: 100, totalPoints: 0,
  achievementCount: count, platinumCount: 0, tiers: { bronze: count, silver: 0, gold: 0 }, showcase: [], recent: [], platinums: [], shelf: [],
  showInLeaderboard: true, sections: [], rarest: [], cards: [],
});
vi.mock("./api", async (orig) => ({
  ...(await orig<typeof import("./api")>()),
  api: { profile: () => { profile(); return Promise.resolve(view()); }, games: () => Promise.resolve(gameList), timeline: () => Promise.resolve([]), extras: () => new Promise(() => {}), saveProfile: () => new Promise(() => {}) },
}));
const closeWindow = vi.fn();
let asked: ((e: { preventDefault: () => void }) => void) | null = null;
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ close: closeWindow, destroy: closeWindow, onCloseRequested: (f: typeof asked) => { asked = f; return Promise.resolve(() => { asked = null; }); }, minimize: vi.fn(), toggleMaximize: vi.fn() }) }));

import { Shell } from "./Shell";
import { invalidate } from "./store";

const st = (p: Partial<Status>): Status => ({ signedIn: true, steamFound: true, privacyOk: true, importing: null, lastSync: 100, nowPlaying: null, error: null, ...p });
const game = (appId: number, name: string): GameRow => ({ gameId: `steam:${appId}`, appId, name, unlocked: 0, total: 1, isPlatinum: false, lastPlayed: null, playtimeMinutes: 0, adult: false, headerUrl: null });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => { invalidate(); profile.mockClear(); count = 5; gameList = [game(1, "Birinci")]; });
afterEach(cleanup);

describe("Shell", () => {
  test("opening the window asks for the profile once", async () => {
    render(<Shell status={st({})} />);
    await flush();
    expect(profile).toHaveBeenCalledTimes(1);
  });

  test("pressing Oyunlar again starts the list afresh", async () => {
    render(<Shell status={st({})} />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Oyunlar" }));
    await flush();
    fireEvent.change(screen.getByLabelText("Oyun ara"), { target: { value: "yok" } });
    fireEvent.click(screen.getByRole("button", { name: "Oyunlar" }));
    await flush();
    expect((screen.getByLabelText("Oyun ara") as HTMLInputElement).value).toBe("");
  });

  test("the open screen refreshes after a sync", async () => {
    const { rerender } = render(<Shell status={st({})} />);
    await flush();
    expect(document.querySelector(".stt")?.textContent).toContain("5");
    count = 9;
    rerender(<Shell status={st({ lastSync: 200 })} />);
    await flush();
    expect(document.querySelector(".stt")?.textContent).toContain("9");
  });

  test("the open screen refreshes when a new achievement is saved", async () => {
    render(<Shell status={st({})} />);
    await flush();
    count = 6;
    await act(async () => listeners["data:changed"]?.());
    await flush();
    expect(document.querySelector(".stt")?.textContent).toContain("6");
  });

  test("a hidden game is not counted under the menu", async () => {
    gameList = [game(1, "Birinci"), { ...game(2, "Gizli"), hidden: true }];
    render(<Shell status={st({})} />);
    await flush();
    expect(document.querySelector(".sync")?.textContent).toContain("1 oyun");
  });

  test("the previous game's name does not stay when an unknown game starts", async () => {
    const { rerender } = render(<Shell status={st({ nowPlaying: 1 })} />);
    await flush();
    expect(screen.getByText("Steam'e bağlı · Birinci oynuyorsun")).toBeTruthy();
    rerender(<Shell status={st({ nowPlaying: 2 })} />);
    expect(screen.getByText("Steam'e bağlı")).toBeTruthy();
    gameList = [game(1, "Birinci"), game(2, "İkinci")];
    await act(async () => listeners["data:changed"]?.());
    await flush();
    expect(screen.getByText("Steam'e bağlı · İkinci oynuyorsun")).toBeTruthy();
  });

  test("leaving the editor with unsaved changes asks first", async () => {
    render(<Shell status={st({})} />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Profili düzenle" }));
    await flush();
    fireEvent.change(screen.getByLabelText("Tanıtım"), { target: { value: "Taslak" } });
    fireEvent.click(screen.getByRole("button", { name: "Oyunlar" }));
    expect((screen.getByLabelText("Tanıtım") as HTMLTextAreaElement).value).toBe("Taslak");
    fireEvent.click(screen.getByRole("button", { name: "Düzenlemeye dön" }));
    expect((screen.getByLabelText("Tanıtım") as HTMLTextAreaElement).value).toBe("Taslak");
    fireEvent.click(screen.getByRole("button", { name: "Oyunlar" }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydetmeden çık" }));
    await flush();
    expect(screen.queryByLabelText("Tanıtım")).toBeNull();
    expect(screen.getByRole("heading", { name: "Oyunlar" })).toBeTruthy();
  });

  test("closing the window with unsaved changes asks first", async () => {
    render(<Shell status={st({})} />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Profili düzenle" }));
    await flush();
    fireEvent.change(screen.getByLabelText("Tanıtım"), { target: { value: "Taslak" } });
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    expect(closeWindow).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Düzenlemeye dön" }));
    expect((screen.getByLabelText("Tanıtım") as HTMLTextAreaElement).value).toBe("Taslak");
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydetmeden çık" }));
    expect(closeWindow).toHaveBeenCalledTimes(1);
  });

  test("Alt+F4 with unsaved changes asks first, and closes freely otherwise", async () => {
    render(<Shell status={st({})} />);
    await flush();
    expect(asked).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Profili düzenle" }));
    await flush();
    fireEvent.change(screen.getByLabelText("Tanıtım"), { target: { value: "Taslak" } });
    await flush();
    const preventDefault = vi.fn();
    act(() => asked!({ preventDefault }));
    expect(preventDefault).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Düzenlemeye dön" }));
    fireEvent.change(screen.getByLabelText("Tanıtım"), { target: { value: "" } });
    await flush();
    expect(asked).toBeNull();
  });

  test("the menu waits while the profile is being saved", async () => {
    render(<Shell status={st({})} />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Profili düzenle" }));
    await flush();
    fireEvent.change(screen.getByLabelText("Tanıtım"), { target: { value: "Yeni" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    fireEvent.click(screen.getByRole("button", { name: "Oyunlar" }));
    await flush();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("Tanıtım")).toBeTruthy();
  });
});
