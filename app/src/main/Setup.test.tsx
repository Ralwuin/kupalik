import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { Status } from "./Setup";

let status: Status;
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => status }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

import { Setup } from "./Setup";

const st = (p: Partial<Status>): Status => ({ signedIn: true, steamFound: true, privacyOk: null, importing: null, lastSync: null, nowPlaying: null, error: null, ...p });
afterEach(cleanup);

describe("Setup", () => {
  test("a private profile hides the import progress", async () => {
    status = st({ privacyOk: false, importing: 0 });
    render(<Setup />);
    expect(await screen.findByText("Steam profilin gizli")).toBeTruthy();
    expect(screen.queryByText("Başarımların aktarılıyor")).toBeNull();
  });

  test("no zero is shown while the library is still being read", async () => {
    status = st({ importing: 0 });
    render(<Setup />);
    expect(await screen.findByText("Kütüphanen okunuyor…")).toBeTruthy();
    expect(screen.queryByText(/Kalan oyun/)).toBeNull();
  });

  test("the running screen has no leftover 'next version' note and reads correctly", async () => {
    status = st({});
    render(<Setup />);
    await screen.findByText("Kupalık çalışıyor");
    expect(screen.queryByText(/bir sonraki sürümde/)).toBeNull();
    expect(screen.queryByText(/seni haber verir/)).toBeNull();
  });
});
