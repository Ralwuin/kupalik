import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MedalIcon, type MedalKind } from "./Medal";

const KINDS: MedalKind[] = ["bronze", "silver", "gold", "platinum"];
afterEach(cleanup);

describe("MedalIcon", () => {
  test("every tier has its own silhouette", () => {
    const { container } = render(<>{KINDS.map((k) => <MedalIcon key={k} kind={k} />)}</>);
    expect(new Set([...container.querySelectorAll("path")].map((p) => p.getAttribute("d"))).size).toBe(4);
  });

  test("one not won yet keeps its shape but not its metal", () => {
    const { container } = render(<><MedalIcon kind="gold" /><MedalIcon kind="gold" empty /></>);
    const [won, not] = [...container.querySelectorAll("path")];
    expect(not.getAttribute("d")).toBe(won.getAttribute("d"));
    expect(won.getAttribute("fill")).toContain("gold");
    expect(not.getAttribute("fill")).not.toContain("gold");
  });

  test("is read aloud only when it has a label", () => {
    const { container } = render(<><MedalIcon kind="silver" label="Gümüş" /><MedalIcon kind="bronze" /></>);
    expect(screen.getByRole("img", { name: "Gümüş" })).toBeTruthy();
    expect(container.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
  });
});
