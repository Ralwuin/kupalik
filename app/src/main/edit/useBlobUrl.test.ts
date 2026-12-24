import { expect, test, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useBlobUrl } from "./useBlobUrl";

test("a cropped picture is let go when it is replaced and when the screen closes", () => {
  const revoke = vi.fn();
  vi.stubGlobal("URL", Object.assign(URL, { revokeObjectURL: revoke }));
  const h = renderHook(({ url }: { url: string | null }) => useBlobUrl(url), { initialProps: { url: null as string | null } });
  h.rerender({ url: "blob:1" });
  expect(revoke).not.toHaveBeenCalled();
  h.rerender({ url: "blob:2" });
  expect(revoke.mock.calls).toEqual([["blob:1"]]);
  h.unmount();
  expect(revoke.mock.calls).toEqual([["blob:1"], ["blob:2"]]);
  vi.unstubAllGlobals();
});
