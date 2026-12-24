import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { boost, LitArt } from "./LitArt";

const art = (lit: number) => render(<LitArt src={["https://ornek.test/a.jpg"]} name="Oyun" lit={lit} />).container;
afterEach(cleanup);

describe("LitArt", () => {
  test("a finished game is fully lit, an untouched one fully dark, one in between shows the edge of the light", () => {
    expect([".lit-off", ".lit-on", ".lit-edge"].map((s) => !!art(100).querySelector(s))).toEqual([false, true, false]);
    expect([".lit-off", ".lit-on", ".lit-edge"].map((s) => !!art(0).querySelector(s))).toEqual([true, false, false]);
    const half = art(54);
    expect([".lit-off", ".lit-on", ".lit-edge"].map((s) => !!half.querySelector(s))).toEqual([true, true, true]);
    expect(half.querySelector<HTMLElement>(".lit")!.style.getPropertyValue("--p")).toBe("0.54");
  });

  test("the game's name stands in when no artwork opens", () => {
    expect(render(<LitArt src={[]} name="Görselsiz Oyun" lit={100} />).container.textContent).toBe("Görselsiz Oyun");
  });

  test("only very dark artwork is brightened, and never beyond a limit", () => {
    expect(boost(null)).toBe(1);
    expect(boost(120)).toBe(1);
    expect(boost(25)).toBeGreaterThan(1.5);
    expect(boost(1)).toBe(2.6);
  });
});
