import { afterEach, describe, expect, test } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { useLoad } from "./useLoad";

afterEach(cleanup);
type Req = { resolve: (v: string) => void; reject: (e: string) => void };
let reqs: Req[] = [];
function Probe({ rev }: { rev: number }) {
  const { data, error, stale } = useLoad(() => new Promise<string>((resolve, reject) => reqs.push({ resolve, reject })), [rev]);
  return <p>{error ? `HATA ${error}` : (data ?? "boş")}{stale && <b>eski veri</b>}</p>;
}

describe("useLoad", () => {
  test("a failed refresh keeps what is already on the screen", async () => {
    reqs = [];
    const { rerender } = render(<Probe rev={1} />);
    await act(async () => reqs[0].resolve("ilk"));
    rerender(<Probe rev={2} />);
    expect(screen.getByText("ilk")).toBeTruthy();
    await act(async () => reqs[1].reject("koptu"));
    expect(screen.getByText("ilk")).toBeTruthy();
    expect(screen.getByText("eski veri")).toBeTruthy();
    rerender(<Probe rev={3} />);
    await act(async () => reqs[2].resolve("yeni"));
    expect(screen.queryByText("eski veri")).toBeNull();
  });

  test("a slow older answer never replaces a newer one", async () => {
    reqs = [];
    const { rerender } = render(<Probe rev={1} />);
    rerender(<Probe rev={2} />);
    await act(async () => reqs[1].resolve("yeni"));
    await act(async () => reqs[0].resolve("eski"));
    expect(screen.getByText("yeni")).toBeTruthy();
  });
});
