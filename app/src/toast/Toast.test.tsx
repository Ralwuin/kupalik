import { describe, expect, test } from "vitest";
import { render } from "@testing-library/react";
import { Toast, type ToastPayload } from "./Toast";

const base: ToastPayload = { kind: "unlock", appId: 1, tier: "gold", title: "Nadir", description: "Açıklama", iconUrl: null, gameName: "Oyun", percent: 2, points: 101, levelUp: null, extraCount: null };
const show = (p: Partial<ToastPayload>) => render(<Toast p={{ ...base, ...p }} leaving={false} />).container.querySelector(".tk-lit")!;

describe("Toast", () => {
  test("the unlock toast does not show points", () => {
    const c = show({});
    expect(c.textContent).not.toContain("101");
    expect(c.textContent).toContain("Nadir");
  });

  test("a very rare achievement never reads as %0", () => {
    expect(show({ percent: 0.04 }).querySelector(".tk-percent")?.textContent).toBe("%0,04");
  });

  test("says the tier in words, or only that something was unlocked when the tier is unknown", () => {
    expect(show({}).querySelector(".tk-alt")?.textContent).toBe("Altın%2,0");
    const c = show({ tier: null, percent: null });
    expect(c.querySelector(".tk-alt")?.textContent).toBe("Başarım açıldı");
    expect(c.querySelector(".tk-cup")).toBeNull();
  });

  test("the achievement's own icon is shown when there is one", () => {
    expect(show({ iconUrl: "https://ornek.test/a.jpg" }).querySelector<HTMLImageElement>("img.tk-icon")?.src).toBe("https://ornek.test/a.jpg");
    expect(show({}).querySelector(".tk-icon")).toBeNull();
  });

  test("platinum shows the count, not a percentage: it would be the rarest achievement's, not the share of players who finished", () => {
    const c = show({ kind: "platinum", tier: "platinum", title: "ELDEN RING", description: "42/42 başarım", percent: 4.1 });
    expect(c.querySelector(".tk-percent")).toBeNull();
    expect(c.querySelector(".tk-alt")?.textContent).toBe("Platin42/42 başarım");
  });

  test("only the platinum toast carries the game's artwork", () => {
    expect(show({ kind: "platinum", tier: "platinum", appId: 1245620 }).querySelector<HTMLImageElement>(".tk-art img")?.src).toContain("/1245620/library_hero.jpg");
    expect(show({ appId: 1245620 }).querySelector(".tk-art")).toBeNull();
  });

  test("a level up is announced on the same toast", () => {
    expect(show({ levelUp: 144 }).querySelector(".tk-level")?.textContent).toBe("Seviye 144");
  });

  test("the summary counts every tier and has no big cup", () => {
    const c = show({ kind: "summary", tier: null, title: "+6 başarım daha", description: "", percent: null, tiers: ["gold", "silver", "bronze", "bronze", "bronze", "bronze"] });
    expect([...c.querySelectorAll(".tk-count")].map((x) => `${x.querySelector("svg")!.getAttribute("aria-label")} ${x.textContent}`)).toEqual(["Altın 1", "Gümüş 1", "Bronz 4"]);
    expect(c.querySelector(".tk-cup")).toBeNull();
    expect(show({ kind: "summary", tier: null, percent: null, tiers: undefined }).querySelector(".tk-alt")?.textContent).toBe("Hepsi profiline eklendi.");
  });

  test("the unlit copy under the light is hidden from screen readers", () => {
    const { container } = render(<Toast p={base} leaving={false} />);
    expect(container.querySelector(".tk-dim")?.getAttribute("aria-hidden")).toBe("true");
  });

  test("the session summary shows its two lines and no cup", () => {
    const c = show({ kind: "session", tier: null, title: "2 saat oynadın", description: "platine 5 kaldı" });
    expect([c.querySelector(".tk-name")?.textContent, c.querySelector(".tk-alt")?.textContent, c.querySelector(".tk-cup")]).toEqual(["2 saat oynadın", "platine 5 kaldı", null]);
  });
});
