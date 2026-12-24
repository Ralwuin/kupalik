import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { Status } from "./Setup";

let status: Status | null = null;
const invalidate = vi.fn();
vi.mock("./status", () => ({ useStatus: () => status }));
vi.mock("./store", () => ({ invalidate: () => invalidate() }));
vi.mock("./Shell", () => ({ Shell: () => <div>SHELL</div> }));
vi.mock("./Setup", () => ({ Setup: () => <div>SETUP</div> }));
vi.mock("./ui/TitleBar", () => ({ TitleBar: () => null }));

import { MainRoot } from "./MainRoot";

const st = (p: Partial<Status>): Status => ({ signedIn: true, steamFound: true, privacyOk: null, importing: null, lastSync: null, nowPlaying: null, error: null, ...p });
afterEach(cleanup);

describe("MainRoot", () => {
  test("the shell waits until the first import is over", () => {
    status = st({ importing: 0 });
    render(<MainRoot />);
    expect(screen.getByText("SETUP")).toBeTruthy();
  });

  test("entering the shell clears data cached for an earlier session", () => {
    invalidate.mockClear();
    status = st({ signedIn: false });
    const { rerender } = render(<MainRoot />);
    expect(invalidate).not.toHaveBeenCalled();
    status = st({});
    rerender(<MainRoot />);
    expect(screen.getByText("SHELL")).toBeTruthy();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
