import { describe, expect, test } from "vitest";
import { coverCandidates, steamAlternates } from "./steamImg";

describe("Steam image hosts", () => {
  test("a shared Steam image is tried on fastly, akamai, then cloudflare", () => {
    expect(steamAlternates("https://shared.akamai.steamstatic.com/community_assets/images/apps/10/x.jpg")).toEqual([
      "https://shared.fastly.steamstatic.com/community_assets/images/apps/10/x.jpg",
      "https://shared.akamai.steamstatic.com/community_assets/images/apps/10/x.jpg",
      "https://shared.cloudflare.steamstatic.com/community_assets/images/apps/10/x.jpg",
    ]);
  });

  test("other addresses are left alone", () => {
    expect(steamAlternates("https://avatars.steamstatic.com/a_full.jpg")).toEqual(["https://avatars.steamstatic.com/a_full.jpg"]);
  });

  test("covers start with the reachable hosts and the old path", () => {
    expect(coverCandidates(570, "portrait")).toEqual([
      "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/570/library_600x900.jpg",
      "https://cdn.akamai.steamstatic.com/steam/apps/570/library_600x900.jpg",
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/570/library_600x900.jpg",
      "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/570/library_600x900.jpg",
    ]);
  });
});
