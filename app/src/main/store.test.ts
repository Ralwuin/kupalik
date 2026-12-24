import { expect, test, vi } from "vitest";

vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), api: { profile: () => Promise.resolve({ sections: ["recent", "yeni-tur", "platinums"] }) } }));
import { loadProfile } from "./store";

test("a showcase type this version does not know is skipped but remembered, so saving does not delete it", async () => {
  const p = await loadProfile();
  expect(p.sections).toEqual(["recent", "platinums"]);
  expect(p.newerSections).toEqual(["yeni-tur"]);
});
