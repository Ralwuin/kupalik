import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GameRow } from "../api";

const row = (appId: number, name: string, unlocked: number, total: number): GameRow => ({
  gameId: `steam:${appId}`, appId, name, unlocked, total, isPlatinum: total > 0 && unlocked === total, lastPlayed: null, playtimeMinutes: 0, adult: false, headerUrl: null,
});
let load: () => Promise<GameRow[]> = () => Promise.resolve([row(1, "Bitmiş Oyun", 4, 4), row(2, "Yarım Oyun", 2, 10), row(3, "Başarımsız Oyun", 0, 0)]);
vi.mock("../store", () => ({ loadGames: () => load() }));

import { GamesScreen } from "./GamesScreen";
import type { Nav, Screen } from "../nav";

const nav = (s: Screen): Nav => ({ screen: s, canBack: false, go: vi.fn(), back: vi.fn() });
afterEach(cleanup);

describe("GamesScreen", () => {
  test("the platinum cup and the full light are only for a finished game", async () => {
    render(<GamesScreen nav={nav({ name: "games" })} />);
    const done = (await screen.findByText("Bitmiş Oyun")).closest("button")!;
    expect(done.querySelector('[aria-label="Platin alındı"]')).toBeTruthy();
    const half = screen.getByText("Yarım Oyun").closest("button")!;
    expect(half.querySelector('[aria-label="Platin alındı"]')).toBeNull();
    expect(half.textContent).toContain("2/10");
    expect(half.textContent).toContain("8 başarım kaldı");
    const lit = (b: HTMLElement) => b.querySelector<HTMLElement>(".lit")!.style.getPropertyValue("--p");
    expect([lit(done), lit(half)]).toEqual(["1", "0.2"]);
    expect(screen.getByText("Başarımsız Oyun").closest("button")!.textContent).toContain("Başarımı yok");
  });

  test("search, sorting and filter are kept when coming back from a game, and fresh from the menu", async () => {
    const s: Screen = { name: "games" };
    const first = render(<GamesScreen nav={nav(s)} />);
    fireEvent.change(await screen.findByLabelText("Oyun ara"), { target: { value: "oyun" } });
    fireEvent.click(screen.getByRole("button", { name: "Ad" }));
    fireEvent.click(screen.getByRole("button", { name: "Platinler" }));
    first.unmount();
    const again = render(<GamesScreen nav={nav(s)} />);
    expect(((await screen.findByLabelText("Oyun ara")) as HTMLInputElement).value).toBe("oyun");
    expect(screen.getByRole("button", { name: "Ad" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Yarım Oyun")).toBeNull();
    again.unmount();
    render(<GamesScreen nav={nav({ name: "games" })} />);
    expect(((await screen.findByLabelText("Oyun ara")) as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Yarım Oyun")).toBeTruthy();
  });
});
