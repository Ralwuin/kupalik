import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
const setAchievementNote = vi.fn();
const setGameReview = vi.fn();
const progress = vi.fn().mockResolvedValue({});
const openGuide = vi.fn().mockResolvedValue(undefined);
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), api: { game: () => Promise.resolve(detail), setGameHidden: (...a: unknown[]) => setGameHidden(...a), setAchievementNote: (...a: unknown[]) => setAchievementNote(...a), setGameReview: (...a: unknown[]) => setGameReview(...a), progress: (...a: unknown[]) => progress(...a), openGuide: (...a: unknown[]) => openGuide(...a) } }));

import { GameScreen } from "./GameScreen";

const nav = { screen: { name: "game" as const, gameId: "steam:5" }, canBack: true, go: vi.fn(), back: vi.fn() };
afterEach(() => { cleanup(); localStorage.clear(); });

describe("GameScreen", () => {
  test("a hidden locked achievement gives neither its name nor its description away until asked", async () => {
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("Gizli başarım");
    expect(screen.queryByText("Sır")).toBeNull();
    expect(screen.queryByText("Kötü adam aslında kardeşin.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Gizli başarımı göster" }));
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
    fireEvent.click(screen.getAllByRole("button", { name: "Gizli başarımı göster" })[1]);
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

  const locked = (apiName: string, name: string, hidden = false) => ({ ...detail.achievements[1], apiName, name, description: "", hidden });

  test("a locked achievement that Steam counts shows how far you are, an open or covered one does not", async () => {
    const saved = detail.achievements;
    detail.achievements = [...saved, locked("K", "Avcı"), locked("Z", "Sayısız")];
    progress.mockResolvedValueOnce({ K: { current: 1234.5, max: 50000 }, U: { current: 10, max: 10 }, H: { current: 3, max: 7 } });
    render(<GameScreen nav={nav} gameId="steam:5" />);
    const text = await screen.findByText("1.234,5/50.000");
    expect(progress).toHaveBeenLastCalledWith("steam:5");
    expect(text.closest(".aline")!.textContent).toContain("Avcı");
    expect(document.querySelectorAll(".aprog")).toHaveLength(1);
    expect(screen.queryByText("10/10")).toBeNull();
    expect(screen.queryByText("3/7")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Gizli başarımı göster" }));
    expect(screen.getByText("3/7")).toBeTruthy();
    detail.achievements = saved;
  });

  test("coming back from the game reads the count again; an unreadable file keeps the last one", async () => {
    const saved = detail.achievements;
    detail.achievements = [locked("K", "Avcı")];
    progress.mockResolvedValueOnce({ K: { current: 5, max: 9 } });
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("5/9");
    progress.mockResolvedValueOnce({ K: { current: 6, max: 9 } });
    fireEvent.focus(window);
    await screen.findByText("6/9");
    progress.mockResolvedValueOnce(null);
    fireEvent.focus(window);
    await Promise.resolve();
    expect(screen.getByText("6/9")).toBeTruthy();
    detail.achievements = saved;
  });

  test("a locked achievement can be looked up; an open or covered one cannot", async () => {
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    expect(screen.queryByRole("button", { name: /Nasıl açılır/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Gizli başarımı göster" }));
    openGuide.mockRejectedValueOnce("Tarayıcı açılamadı.");
    fireEvent.click(screen.getByRole("button", { name: /Nasıl açılır/ }));
    expect(openGuide).toHaveBeenLastCalledWith("Örnek Oyun", "Sır");
    expect((await screen.findByRole("alert")).textContent).toBe("Tarayıcı açılamadı.");
  });

  const names = () => [...document.querySelectorAll(".alist .aname, .alist h2")].map((e) => e.textContent);

  test("marked goals go to the top, stay there next time and leave when unmarked", async () => {
    const saved = detail.achievements;
    detail.achievements = [...saved, locked("K", "Avcı"), locked("Z", "Sayısız")];
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("Avcı");
    expect(names()).toEqual(["İlk Adım", "Gizli başarım", "Avcı", "Sayısız"]);
    fireEvent.click(screen.getByRole("button", { name: "Hedefim: Sayısız" }));
    const top = ["Hedeflerim", "Sayısız", "Diğerleri", "İlk Adım", "Gizli başarım", "Avcı"];
    expect(names()).toEqual(top);
    cleanup();
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("Avcı");
    expect(names()).toEqual(top);
    fireEvent.click(screen.getByRole("button", { name: "Hedefim: Sayısız", pressed: true }));
    expect(names()).toEqual(["İlk Adım", "Gizli başarım", "Avcı", "Sayısız"]);
    detail.achievements = saved;
  });

  test("a goal that was unlocked meanwhile is no longer listed as a goal; a broken store is ignored", async () => {
    localStorage.setItem("kupalik.hedefler", JSON.stringify({ "steam:5": ["U", "YOK"] }));
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    expect(screen.queryByText("Hedeflerim")).toBeNull();
    cleanup();
    localStorage.setItem("kupalik.hedefler", "{bozuk");
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
  });

  test("only a finished game offers its platinum card", async () => {
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    expect(screen.queryByRole("button", { name: "Platin kartı" })).toBeNull();
    cleanup();
    detail.game = { ...detail.game, isPlatinum: true };
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByRole("button", { name: "Platin kartı" });
    detail.game = { ...detail.game, isPlatinum: false };
  });

  test("a slow earlier reading does not replace a newer count", async () => {
    const saved = detail.achievements;
    detail.achievements = [locked("K", "Avcı")];
    let late: (v: unknown) => void = () => {};
    progress.mockImplementationOnce(() => new Promise((r) => { late = r; }));
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("Avcı");
    progress.mockResolvedValueOnce({ K: { current: 58, max: 100 } });
    fireEvent.focus(window);
    await screen.findByText("58/100");
    await act(async () => late({ K: { current: 57, max: 100 } }));
    expect(screen.getByText("58/100")).toBeTruthy();
    detail.achievements = saved;
  });

  test("a note is written on an unlocked achievement, and a refusal keeps what was typed", async () => {
    setAchievementNote.mockRejectedValueOnce("Olmadı").mockResolvedValue(undefined);
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    expect(screen.getAllByText("Not ekle")).toHaveLength(1); // kilitli başarıma not yazılmaz
    fireEvent.click(screen.getByText("Not ekle"));
    const input = screen.getByLabelText("Notun: İlk Adım") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "  Zordu  " } });
    await act(async () => { fireEvent.submit(input); });
    expect(screen.getByRole("alert").textContent).toBe("Olmadı");
    expect(input.value).toBe("  Zordu  ");
    await act(async () => { fireEvent.submit(input); });
    expect(setAchievementNote).toHaveBeenLastCalledWith("steam:5", "U", "Zordu");
    expect(screen.getByText("Zordu")).toBeTruthy();
  });

  test("stars and a review are saved together and can be deleted", async () => {
    setGameReview.mockResolvedValue(undefined);
    render(<GameScreen nav={nav} gameId="steam:5" />);
    await screen.findByText("İlk Adım");
    fireEvent.click(screen.getByLabelText("4,5 yıldız"));
    expect(setGameReview).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Yorumun"), { target: { value: "Güzel " } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Kaydet" })); });
    expect(setGameReview).toHaveBeenLastCalledWith("steam:5", 9, "Güzel");
    expect(screen.getByText("Güzel")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Düzenle" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Puanı ve yorumu sil" })); });
    expect(setGameReview).toHaveBeenLastCalledWith("steam:5", null, "");
    expect(screen.queryByText("Güzel")).toBeNull();
    expect(screen.getByRole("button", { name: "Yorum yaz" })).toBeTruthy();
  });
});
