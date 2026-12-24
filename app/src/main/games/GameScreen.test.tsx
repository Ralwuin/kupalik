import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GameDetail } from "../api";

const detail: GameDetail = {
  game: { gameId: "steam:5", appId: 5, name: "Örnek Oyun", unlocked: 1, total: 2, isPlatinum: false, lastPlayed: null, playtimeMinutes: 90, adult: false, headerUrl: null },
  tiers: { bronze: 1, silver: 0, gold: 0 },
  achievements: [
    { apiName: "U", name: "İlk Adım", description: "Oyuna başla.", hidden: false, iconUrl: null, iconGrayUrl: null, percent: 80, tier: "bronze", points: 15, unlockedAt: "2026-01-01T00:00:00Z" },
    { apiName: "H", name: "Sır", description: "Kötü adam aslında kardeşin.", hidden: true, iconUrl: null, iconGrayUrl: null, percent: 2, tier: "gold", points: 106, unlockedAt: null },
  ],
};
const setGameHidden = vi.fn();
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api: { game: () => Promise.resolve(detail), setGameHidden: (...a: unknown[]) => setGameHidden(...a) } }));

import { GameScreen } from "./GameScreen";

const nav = { screen: { name: "game" as const, gameId: "steam:5" }, canBack: true, go: vi.fn(), back: vi.fn() };
afterEach(cleanup);

describe("GameScreen", () => {
  test("a hidden locked achievement gives neither its name nor its description away until asked", async () => {
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("Gizli başarım");
    expect(screen.queryByText("Sır")).toBeNull();
    expect(screen.queryByText("Kötü adam aslında kardeşin.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Gizli başarım/ }));
    expect(screen.getByText("Sır")).toBeTruthy();
    expect(screen.getByText("Kötü adam aslında kardeşin.")).toBeTruthy();
  });

  test("the artwork is lit as far as the game is finished", async () => {
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    expect(document.querySelector<HTMLElement>(".scene .lit")!.style.getPropertyValue("--p")).toBe("0.5");
  });

  test("a hidden achievement without a description keeps its name covered too, and says so once shown", async () => {
    detail.achievements.push({ apiName: "E", name: "Boş Sır", description: "", hidden: true, iconUrl: null, iconGrayUrl: null, percent: 1, tier: "gold", points: 150, unlockedAt: null });
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    expect(screen.queryByText("Boş Sır")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: /Gizli başarım/ })[1]);
    expect(screen.getByText("Boş Sır")).toBeTruthy();
    expect(screen.getByText("Steam bu gizli başarımın açıklamasını paylaşmıyor.")).toBeTruthy();
    detail.achievements.pop();
  });

  test("achievement rows do not show points", async () => {
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    expect(document.body.textContent).not.toMatch(/puan/i);
  });

  test("the tier is said in words, not only by shape and colour", async () => {
    render(<GameScreen nav={nav} gameId="steam:5" />);
    const row = (n: string) => screen.getByText(n).closest(".aline")!;
    await screen.findByText("İlk Adım");
    expect(row("İlk Adım").querySelector('[aria-label="Bronz"]')).toBeTruthy();
    expect(row("Gizli başarım").querySelector('[aria-label="Altın, açılmadı"]')).toBeTruthy();
  });

  test("filters narrow the list", async () => {
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    fireEvent.click(screen.getByRole("button", { name: /Açtıklarım/, pressed: false }));
    expect(screen.queryByText("Gizli başarım")).toBeNull();
    expect(screen.getByText("İlk Adım")).toBeTruthy();
  });

  test("a locked achievement falls back to the coloured icon when the grey one does not open", async () => {
    detail.achievements.push({ apiName: "I", name: "Simgeli", description: "", hidden: false, iconUrl: "https://ornek.test/renkli.jpg", iconGrayUrl: "https://ornek.test/gri.jpg", percent: 5, tier: "silver", points: 1, unlockedAt: null });
    render(<GameScreen nav={nav} gameId="steam:5" />);
    const img = (await screen.findByText("Simgeli")).closest(".aline")!.querySelector("img")!;
    expect(img.src).toContain("gri");
    fireEvent.error(img);
    expect(document.querySelector<HTMLImageElement>(".aline img")?.src).toContain("renkli");
    detail.achievements.pop();
  });

  test("the game tells when you started and, with a platinum, how long it took", async () => {
    const saved = { ...detail, achievements: detail.achievements.map((a) => ({ ...a })) };
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    expect(screen.queryByText(/İlk başarım/)).toBeNull(); // tek başarımda aralık yok
    cleanup();
    detail.achievements[1] = { ...detail.achievements[1], unlockedAt: "2026-01-04T05:00:00Z" };
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText(/İlk başarım 1 Ocak 2026, son başarım 4 Ocak 2026/);
    cleanup();
    detail.game = { ...detail.game, unlocked: 2, isPlatinum: true, platinumAt: "2026-01-04T05:00:00Z" };
    // Platinden sonra açılan ek paket başarımı süreyi uzatmaz.
    detail.achievements.push({ ...detail.achievements[1], apiName: "DLC", name: "Ek paket", unlockedAt: "2026-06-04T05:00:00Z" });
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText(/İlk başarımdan platine 3 gün 5 saat/);
    Object.assign(detail, saved);
  });

  test("an unlock without a real date does not claim 1970", async () => {
    const saved = detail.achievements;
    detail.achievements = [{ ...saved[0], unlockedAt: "1970-01-01T00:00:00Z" }];
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("Tarihi bilinmiyor");
    expect(document.body.textContent).not.toMatch(/1970/);
    detail.achievements = saved;
  });

  test("the game can be hidden from the profile and shown again, and says that it is hidden", async () => {
    setGameHidden.mockResolvedValue(undefined);
    render(<GameScreen nav={nav} gameId="steam:5" />);
    fireEvent.click(await screen.findByRole("button", { name: "Profilden gizle" }));
    expect(setGameHidden).toHaveBeenLastCalledWith("steam:5", true);
    await screen.findByText(/Bu oyun profilinde gizli/);
    fireEvent.click(screen.getByRole("button", { name: "Profilde göster" }));
    expect(setGameHidden).toHaveBeenLastCalledWith("steam:5", false);
    await screen.findByRole("button", { name: "Profilden gizle" });
    expect(screen.queryByText(/Bu oyun profilinde gizli/)).toBeNull();
  });

  test("when hiding fails the game stays as it was and the reason is shown", async () => {
    setGameHidden.mockRejectedValue("İnternet bağlantısı yok.");
    render(<GameScreen nav={nav} gameId="steam:5" />);
    fireEvent.click(await screen.findByRole("button", { name: "Profilden gizle" }));
    expect((await screen.findByRole("alert")).textContent).toContain("İnternet bağlantısı yok.");
    expect(screen.queryByText(/Bu oyun profilinde gizli/)).toBeNull();
  });
});
