import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GameRow } from "../api";
import plan from "./assets/cabin.json";
import type { RoomEvents } from "./engine";
import { TrophyRoom } from "./TrophyRoom";

const room = vi.hoisted(() => ({ list: [] as unknown[], on: null as unknown, from: undefined as unknown, fail: false, wait: undefined as Promise<void> | undefined, view: { cat: true, show: vi.fn(), face: vi.fn(), pose: vi.fn(), dispose: vi.fn(), write: vi.fn(), use: vi.fn(), stand: vi.fn(), mute: vi.fn(), volume: vi.fn() }, volumes: undefined as unknown, data: null as unknown }));
vi.mock("../store", async (orig) => ({ ...(await orig<object>()), loadGames: async () => room.list }));
vi.mock("./pages", () => ({ notePage: (note: string) => note, cardPage: () => "kart" }));
vi.mock("../games/card", async (orig) => ({ ...(await orig<object>()), loadArt: async () => null }));
const save = vi.hoisted(() => ({ setRoomNote: vi.fn(), setRoomHero: vi.fn() }));
vi.mock("../api", async (orig) => {
  const m = await orig<{ api: object }>();
  return { ...m, api: { ...m.api, ...save, room: async () => { if (!room.data) throw "yok"; return room.data; }, game: async () => ({ achievements: [] }) } };
});
vi.mock("./engine", () => ({
  openRoom: async (_: HTMLElement, on: unknown, opts: { from?: unknown; volumes: unknown }) => {
    room.from = opts.from;
    room.volumes = opts.volumes;
    if (room.fail) throw new Error("WebGL yok");
    await room.wait;
    room.on = on;
    return room.view;
  },
}));

const g = (id: string, at: string): GameRow => ({ gameId: id, appId: 1, name: id, unlocked: 5, total: 5, isPlatinum: true, platinumAt: at, lastPlayed: null, playtimeMinutes: 120, adult: false, headerUrl: null });
const nav = () => ({ screen: { name: "room" as const }, go: vi.fn(), back: vi.fn() });
type P = Parameters<typeof TrophyRoom>[0]["nav"];
const open = async (n = nav()) => {
  const r = render(<TrophyRoom nav={n as unknown as P} />);
  await vi.waitFor(() => expect(room.view.show).toHaveBeenCalled());
  return { n, ...r };
};
const shown = () => { const c = room.view.show.mock.calls; return (c[c.length - 1][0] as GameRow[]).map((x) => x.gameId); };
const faced = () => { const c = room.view.face.mock.calls; return c[c.length - 1][0]; };

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  room.data = { hero: null, notes: {} };
  save.setRoomNote.mockResolvedValue(undefined);
  save.setRoomHero.mockResolvedValue(undefined);
  room.fail = false;
  room.wait = undefined;
  room.list = [g("Eski", "2020-01-01T00:00:00Z"), g("Yeni", "2026-01-01T00:00:00Z")];
});

test("stepping up to a platinum shows its plaque, arrows move on, Escape steps back and then leaves", async () => {
  const { n } = await open();
  expect(shown()).toEqual(["Yeni", "Eski"]);
  act(() => (room.on as RoomEvents).onPick(0));
  expect(screen.getByRole("status").textContent).toContain("2. platin");
  expect(faced()).toBe(0);
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(screen.getByRole("status").textContent).toContain("1. platin");
  expect(faced()).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Oyuna git" }));
  expect(n.go).toHaveBeenCalledWith({ name: "game", gameId: "Eski" });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("status")).toBeNull();
  expect(faced()).toBeNull();
  expect(n.back).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(n.back).toHaveBeenCalled();
});

test("the other games stand on the shelves; pointing at one names it and clicking opens its page", async () => {
  room.list = [g("Yeni", "2026-01-01T00:00:00Z"), { ...g("Portal", ""), isPlatinum: false, platinumAt: null, unlocked: 3 }, { ...g("Gizli", ""), isPlatinum: false, platinumAt: null, hidden: true }];
  const { n } = await open();
  const c = room.view.show.mock.calls;
  expect((c[c.length - 1][1] as GameRow[]).map((x) => x.gameId)).toEqual(["Portal"]);
  act(() => (room.on as RoomEvents).onSpine(0));
  expect(screen.getByText(/Portal/).textContent).toContain("3 / 5");
  act(() => (room.on as RoomEvents).onSpine(null));
  expect(screen.queryByText(/Portal/)).toBeNull();
  act(() => (room.on as RoomEvents).onOpen("Portal"));
  expect(n.go).toHaveBeenCalledWith({ name: "game", gameId: "Portal" });
});

test("every platinum can be reached without a mouse", async () => {
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Eski" }));
  expect(faced()).toBe(1);
});

test("platinums that do not fit wait on the next shelves; stepping past the last one turns the shelves", async () => {
  const n = plan.slots.length;
  room.list = Array.from({ length: n + 2 }, (_, i) => g(`o${i}`, new Date(Date.UTC(2020, 0, 1 + n - i)).toISOString()));
  await open();
  expect(shown()).toHaveLength(n);
  fireEvent.click(screen.getByRole("button", { name: `o${n - 1}` }));
  fireEvent.keyDown(window, { key: "ArrowRight" });
  // Baş köşedeki oyun raflar değişse de yerinde kalır.
  expect(shown()).toEqual(["o0", `o${n}`, `o${n + 1}`]);
  expect(faced()).toBe(1);
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Önceki raflar" }));
  expect(shown()).toHaveLength(n);
});

test("coming back from a game returns to the same place, and leaving closes the room", async () => {
  const n = nav();
  const a = await open(n);
  act(() => (room.on as RoomEvents).onPick(1));
  a.unmount();
  expect(room.view.dispose).toHaveBeenCalledTimes(1);
  room.view.face.mockClear();
  await open(n);
  await vi.waitFor(() => expect(room.view.face).toHaveBeenCalledWith(1, true));
});

test("coming back from a game on the shelf, the visitor stands where they left", async () => {
  const n = nav(), left = { x: 1, y: 4.6, z: -5, yaw: 0.4, pitch: 0, floor: 3.05 };
  const a = await open(n);
  room.view.pose.mockReturnValue(left);
  a.unmount();
  room.from = undefined;
  await open(n);
  await vi.waitFor(() => expect(room.from).toEqual(left));
});

test("when the graphics card gives up while walking, the room says so", async () => {
  await open();
  act(() => (room.on as RoomEvents).onFail());
  expect(screen.getByText(/Oda bu bilgisayarda açılamadı/)).toBeTruthy();
});

test("when 3D cannot open the room says so and the list still works", async () => {
  room.fail = true;
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  render(<TrophyRoom nav={nav() as unknown as P} />);
  expect(await screen.findByText(/Oda bu bilgisayarda açılamadı/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Yeni" }));
  expect(screen.getByRole("status").textContent).toContain("Yeni");
  log.mockRestore();
});

test("without a platinum the room says so and can still be left", async () => {
  room.list = [];
  const n = nav();
  render(<TrophyRoom nav={n as unknown as P} />);
  expect(await screen.findByText(/Henüz platin yok/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Geri" }));
  fireEvent.keyDown(window, { key: "Escape" });
  expect(n.back).toHaveBeenCalledTimes(2);
});

test("holding Escape only steps back", async () => {
  const { n } = await open();
  act(() => (room.on as RoomEvents).onPick(0));
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.keyDown(window, { key: "Escape", repeat: true });
  expect(n.back).not.toHaveBeenCalled();
});

test("leaving while the room is still loading closes it as soon as it opens", async () => {
  let opened = () => {};
  room.wait = new Promise<void>((f) => { opened = f; });
  const r = render(<TrophyRoom nav={nav() as unknown as P} />);
  await screen.findByRole("button", { name: "Yeni" });
  r.unmount();
  opened();
  await vi.waitFor(() => expect(room.view.dispose).toHaveBeenCalledTimes(1));
  expect(room.view.show).not.toHaveBeenCalled();
});

const field = () => screen.getByRole("textbox", { name: "Kitaptaki notun" }) as HTMLTextAreaElement;
const written = () => { const c = room.view.write.mock.calls; return c[c.length - 1]; };

test("the open book shows the saved note, writes along while typing and saves it", async () => {
  room.data = { hero: null, notes: { Yeni: "Uzun gece" } };
  await open();
  act(() => (room.on as RoomEvents).onPick(0));
  await vi.waitFor(() => expect(written()).toEqual([0, { left: "Uzun gece", right: "kart" }]));
  const keep = screen.getByRole("button", { name: "Kaydet" }) as HTMLButtonElement;
  expect(keep.disabled).toBe(true);
  fireEvent.change(field(), { target: { value: "Çok uzun gece " } });
  expect(written()[1].left).toBe("Çok uzun gece ");
  await act(async () => fireEvent.click(keep));
  expect(save.setRoomNote).toHaveBeenCalledWith("Yeni", "Çok uzun gece");
  expect(field().value).toBe("Çok uzun gece");
  expect(keep.disabled).toBe(true);
});

test("a note that could not be saved stays on the page, even after visiting another game", async () => {
  save.setRoomNote.mockRejectedValue("Bağlantı yok.");
  await open();
  act(() => (room.on as RoomEvents).onPick(0));
  fireEvent.change(field(), { target: { value: "Taslak" } });
  await act(async () => fireEvent.keyDown(field(), { key: "Enter" }));
  await act(async () => fireEvent.submit(field().form!));
  expect(screen.getByRole("alert").textContent).toBe("Bağlantı yok.");
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(field().value).toBe("");
  fireEvent.keyDown(window, { key: "ArrowLeft" });
  expect(field().value).toBe("Taslak");
});

test("a second save waits for the first, and what comes back late does not pull the visitor away", async () => {
  let done = () => {};
  save.setRoomHero.mockReturnValue(new Promise<void>((f) => { done = f; }));
  await open();
  act(() => (room.on as RoomEvents).onPick(1));
  fireEvent.click(screen.getByRole("button", { name: "Baş köşeye koy" }));
  fireEvent.keyDown(window, { key: "ArrowLeft" });
  fireEvent.change(field(), { target: { value: "x" } });
  fireEvent.submit(field().form!);
  expect(save.setRoomNote).not.toHaveBeenCalled();
  await act(async () => done());
  expect(screen.getByRole("status").textContent).toContain("Yeni");
  expect(shown()).toEqual(["Eski", "Yeni"]);
});

test("arrows and Escape belong to the note while it is being written", async () => {
  await open();
  act(() => (room.on as RoomEvents).onPick(0));
  field().focus();
  fireEvent.keyDown(field(), { key: "ArrowRight" });
  expect(faced()).toBe(0);
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(document.activeElement).not.toBe(field());
  expect(screen.getByRole("status")).toBeTruthy();
});

test("any platinum can be put above the fireplace, and the place can go back to the newest one", async () => {
  await open();
  act(() => (room.on as RoomEvents).onPick(1));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Baş köşeye koy" })));
  expect(save.setRoomHero).toHaveBeenCalledWith("Eski");
  expect(shown()).toEqual(["Eski", "Yeni"]);
  expect(faced()).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Baş köşeyi değiştir" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /En yeni platin/ })));
  expect(save.setRoomHero).toHaveBeenLastCalledWith(null);
  expect(shown()).toEqual(["Yeni", "Eski"]);
});

test("without notes from the server the room still opens and the book still shows the card", async () => {
  room.data = null;
  await open();
  act(() => (room.on as RoomEvents).onPick(0));
  await vi.waitFor(() => expect(written()[1].right).toBe("kart"));
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Baş köşeyi değiştir" })).toBeNull();
});

test("Escape stands up from a seat before it leaves the room", async () => {
  const { n } = await open();
  act(() => (room.on as RoomEvents).onSeat("sofa"));
  fireEvent.keyDown(window, { key: "Escape" });
  expect(room.view.stand).toHaveBeenCalled();
  expect(n.back).not.toHaveBeenCalled();
});

test("the room remembers that it was muted", async () => {
  const a = await open();
  const panel = async () => fireEvent.click(await screen.findByRole("button", { name: "Ses ayarları" }));
  await panel();
  fireEvent.click(screen.getByRole("button", { name: "Sesi kapat" }));
  expect(room.view.mute).toHaveBeenCalledWith(true);
  a.unmount();
  await open();
  await panel();
  expect(screen.getByRole("button", { name: "Sesi aç" })).toBeTruthy();
});

test("fire, rain and music are turned down separately, remembered, and moving a slider ends the silence", async () => {
  const a = await open();
  fireEvent.click(await screen.findByRole("button", { name: "Ses ayarları" }));
  fireEvent.change(screen.getByLabelText("Yağmur"), { target: { value: "30" } });
  expect(room.view.volume).toHaveBeenLastCalledWith({ all: 100, fire: 100, rain: 30, music: 100 });
  fireEvent.click(screen.getByRole("button", { name: "Sesi kapat" }));
  fireEvent.change(screen.getByLabelText("Bütün sesler"), { target: { value: "50" } });
  expect(room.view.mute).toHaveBeenLastCalledWith(false);
  // Esc önce paneli kapatır, odadan çıkarmaz.
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByLabelText("Yağmur")).toBeNull();
  expect(a.n.back).not.toHaveBeenCalled();
  a.unmount();
  await open();
  await vi.waitFor(() => expect(room.volumes).toEqual({ all: 50, fire: 100, rain: 30, music: 100 }));
});

test("broken volume settings count as full volume", async () => {
  localStorage.setItem("kupalik.oda.sesler", '{"all":"x","rain":-4,"music":20}');
  await open();
  expect(room.volumes).toEqual({ all: 100, fire: 100, rain: 100, music: 20 });
});

test("without the cat model there is no button for the cat", async () => {
  room.view.cat = false;
  try {
    await open();
    expect(await screen.findByRole("button", { name: "Kanepeye otur" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kediyi sev" })).toBeNull();
  } finally { room.view.cat = true; }
});

test("the cat can be petted from the keyboard list too", async () => {
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Kediyi sev" }));
  expect(room.view.use).toHaveBeenCalledWith(plan.spots.length);
  act(() => (room.on as RoomEvents).onSeat("cat"));
  expect(screen.getByText("Bırakmak için yürü ya da Esc'e bas.")).toBeTruthy();
});
