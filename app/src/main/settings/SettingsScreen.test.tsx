import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SettingsView } from "../api";

const base: SettingsView = { notifications: true, sound: true, volume: 0.7, autostart: true, language: "tr" };
let unsent = 0;
let unsentReply = () => Promise.resolve(unsent);
const calls = { settings: vi.fn(), setSettings: vi.fn(), signOut: vi.fn(), previewSound: vi.fn() };
vi.mock("../store", () => ({ loadProfile: () => Promise.resolve({ personaName: "Oyuncu" }) }));
vi.mock("../api", async (orig) => ({
  ...(await orig<typeof import("../api")>()),
  api: {
    settings: () => { calls.settings(); return Promise.resolve({ ...base }); },
    appInfo: () => Promise.resolve({ version: "0.2.0", update: "upToDate" }),
    setSettings: (v: SettingsView) => calls.setSettings(v),
    signOut: () => calls.signOut(),
    unsentCount: () => unsentReply(),
    previewSound: () => { calls.previewSound(); return Promise.resolve(); },
  },
}));

import { getLang, setLang, useLang } from "../../i18n";
import { SettingsScreen } from "./SettingsScreen";

const nav = { screen: { name: "settings" as const }, canBack: false, go: vi.fn(), back: vi.fn() };
beforeEach(() => {
  calls.setSettings.mockReset().mockResolvedValue(undefined);
  calls.signOut.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); setLang("tr"); });

describe("SettingsScreen", () => {
  test("there is no ranking setting, and the toast is said to be where it appears", async () => {
    render(<SettingsScreen nav={nav} />);
    await screen.findByRole("switch", { name: "Ses" });
    expect(document.body.textContent).not.toMatch(/sıralama/i);
    expect(screen.getByText(/sağ üstünde/)).toBeTruthy();
  });

  test("a failed save leaves a switch changed meanwhile alone, and saves go one after the other", async () => {
    let fail: (e: string) => void = () => {};
    calls.setSettings.mockReturnValueOnce(new Promise((_, no) => { fail = no; }));
    render(<SettingsScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("switch", { name: "Windows ile başlat" }));
    fireEvent.click(screen.getByRole("switch", { name: "Ses" }));
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(1));
    fail("Olmadı.");
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(2));
    expect(calls.setSettings.mock.calls[1][0]).toMatchObject({ autostart: true, sound: false });
    expect(screen.getByRole("switch", { name: "Ses" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "Windows ile başlat" }).getAttribute("aria-checked")).toBe("true");
  });

  test("a failed save puts the switch back and says why", async () => {
    calls.setSettings.mockRejectedValueOnce("Ayar kaydedilemedi.");
    render(<SettingsScreen nav={nav} />);
    const sw = await screen.findByRole("switch", { name: "Ses" });
    fireEvent.click(sw);
    await waitFor(() => expect(screen.getByText("Ayar kaydedilemedi.")).toBeTruthy());
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });

  test("signing out asks first", async () => {
    render(<SettingsScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Çıkış yap" }));
    expect(calls.signOut).not.toHaveBeenCalled();
    expect(screen.getByText(/Emin misin\?/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(calls.signOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Çıkış yap" }));
    const yes = screen.getByRole("button", { name: "Evet, çıkış yap" }) as HTMLButtonElement;
    await waitFor(() => expect(yes.disabled).toBe(false));
    fireEvent.click(yes);
    await waitFor(() => expect(calls.signOut).toHaveBeenCalledTimes(1));
  });

  test("the sign-out question starts on the safe answer", async () => {
    render(<SettingsScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Çıkış yap" }));
    expect(document.activeElement?.textContent).toBe("Vazgeç");
  });

  test("signing out warns about achievements that were not sent yet", async () => {
    unsent = 3;
    render(<SettingsScreen nav={nav} />);
    fireEvent.click(await screen.findByRole("button", { name: "Çıkış yap" }));
    expect(await screen.findByText(/3 başarım henüz gönderilmedi/)).toBeTruthy();
    unsent = 0;
  });

  test("sign-out waits for the unsent count and ignores an older answer", async () => {
    const answers: ((n: number) => void)[] = [];
    const normal = unsentReply;
    unsentReply = () => new Promise<number>((ok) => answers.push(ok));
    render(<SettingsScreen nav={nav} />);
    const ask = await screen.findByRole("button", { name: "Çıkış yap" });
    fireEvent.click(ask);
    expect((screen.getByRole("button", { name: "Evet, çıkış yap" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    fireEvent.click(ask);
    answers[1](2);
    await screen.findByText(/2 başarım henüz gönderilmedi/);
    answers[0](7);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/7 başarım/)).toBeNull();
    unsentReply = normal;
  });

  test("leaving right after moving the slider saves it before the screen is read again", async () => {
    let finish: () => void = () => {};
    calls.setSettings.mockReturnValueOnce(new Promise<void>((ok) => { finish = ok; }));
    const first = render(<SettingsScreen nav={nav} />);
    fireEvent.change(await screen.findByLabelText("Ses seviyesi"), { target: { value: "20" } });
    first.unmount();
    calls.settings.mockClear();
    render(<SettingsScreen nav={nav} />);
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(1));
    expect(calls.setSettings.mock.calls[0][0]).toMatchObject({ volume: 0.2 });
    expect(calls.settings).not.toHaveBeenCalled();
    finish();
    await screen.findByLabelText("Ses seviyesi");
    await new Promise((r) => setTimeout(r, 350));
    expect(calls.setSettings).toHaveBeenCalledTimes(1);
  });

  test("only the last slider position plays a sample", async () => {
    calls.previewSound.mockReset();
    let finish: () => void = () => {};
    calls.setSettings.mockReturnValueOnce(new Promise<void>((ok) => { finish = ok; }));
    render(<SettingsScreen nav={nav} />);
    const slider = await screen.findByLabelText("Ses seviyesi");
    fireEvent.change(slider, { target: { value: "25" } });
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(1));
    fireEvent.change(slider, { target: { value: "80" } });
    finish();
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(calls.previewSound).toHaveBeenCalled());
    expect(calls.previewSound).toHaveBeenCalledTimes(1);
  });

  test("no sample sound after the sound was switched off", async () => {
    calls.previewSound.mockReset();
    render(<SettingsScreen nav={nav} />);
    fireEvent.change(await screen.findByLabelText("Ses seviyesi"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("switch", { name: "Ses" }));
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.previewSound).not.toHaveBeenCalled();
  });

  test("a delayed volume save does not undo a switch changed meanwhile", async () => {
    render(<SettingsScreen nav={nav} />);
    fireEvent.change(await screen.findByLabelText("Ses seviyesi"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("switch", { name: "Windows ile başlat" }));
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(2));
    expect(calls.setSettings.mock.calls[1][0]).toMatchObject({ volume: 0.2, autostart: false });
  });

  test("an old failed volume save does not pull the slider back while it is moving", async () => {
    let fail: (e: string) => void = () => {};
    calls.setSettings.mockReturnValueOnce(new Promise((_, no) => { fail = no; }));
    render(<SettingsScreen nav={nav} />);
    const slider = (await screen.findByLabelText("Ses seviyesi")) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "20" } });
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(1));
    fireEvent.change(slider, { target: { value: "60" } });
    fail("Olmadı.");
    await screen.findByText("Olmadı.");
    expect(slider.value).toBe("60");
  });
});

describe("language", () => {
  function Root() {
    useLang();
    return <SettingsScreen nav={nav} />;
  }

  test("choosing a language changes the whole screen at once and is saved", async () => {
    render(<Root />);
    fireEvent.click(await screen.findByRole("button", { name: "Español" }));
    expect(screen.getByRole("heading", { name: "Ajustes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Español" }).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledWith({ ...base, language: "es" }));
  });

  test("an earlier failed save does not undo the same choice made again", async () => {
    calls.setSettings.mockRejectedValueOnce("Ayar kaydedilemedi.");
    render(<Root />);
    fireEvent.click(await screen.findByRole("button", { name: "English" }));
    fireEvent.click(screen.getByRole("button", { name: "Español" }));
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    await waitFor(() => expect(calls.setSettings).toHaveBeenCalledTimes(3));
    expect(getLang()).toBe("en");
  });

  test("a language that could not be saved goes back", async () => {
    calls.setSettings.mockRejectedValueOnce("Ayar kaydedilemedi.");
    render(<Root />);
    fireEvent.click(await screen.findByRole("button", { name: "English" }));
    expect(await screen.findByText("Ayar kaydedilemedi.")).toBeTruthy();
    expect(getLang()).toBe("tr");
    expect(screen.getByRole("heading", { name: "Ayarlar" })).toBeTruthy();
  });
});
