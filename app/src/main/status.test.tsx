import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { Status } from "./Setup";

const st = (lastSync: number): Status => ({ signedIn: true, steamFound: true, privacyOk: true, importing: null, lastSync, nowPlaying: null, error: null });
let answer: (s: Status) => void = () => {};
let emit: (e: { payload: Status }) => void = () => {};
vi.mock("@tauri-apps/api/core", () => ({ invoke: () => new Promise((r) => { answer = r; }) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: (_: string, f: typeof emit) => { emit = f; return Promise.resolve(() => {}); } }));

import { useStatus } from "./status";

function Probe() {
  return <p>{useStatus()?.lastSync ?? "yok"}</p>;
}
afterEach(cleanup);

test("a slow first answer never replaces a newer status event", async () => {
  render(<Probe />);
  await act(async () => emit({ payload: st(2) }));
  await act(async () => answer(st(1)));
  expect(screen.getByText("2")).toBeTruthy();
});
