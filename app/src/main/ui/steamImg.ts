// Steam görselleri birkaç dağıtım sunucusunda aynı yolla durur; bazı ağlar (ör. Türkiye'deki bazı servis sağlayıcılar)
// bunlardan birine erişemez. Görsel önce erişimi en geniş sunucudan, açılmazsa sıradakinden denenir.

const SHARED_HOSTS = ["shared.fastly.steamstatic.com", "shared.akamai.steamstatic.com", "shared.cloudflare.steamstatic.com"];
const SHARED_RE = /^https:\/\/shared\.(?:fastly|akamai|cloudflare)\.steamstatic\.com(\/.*)$/;

export function steamAlternates(url: string): string[] {
  const m = url.match(SHARED_RE);
  return m ? SHARED_HOSTS.map((h) => `https://${h}${m[1]}`) : [url];
}

export type CoverKind = "portrait" | "hero" | "header";
const FILE: Record<CoverKind, string> = { portrait: "library_600x900.jpg", hero: "library_hero.jpg", header: "header.jpg" };

/** Oyun kapağı adayları: yeni yol fastly'de, eski yol akamai cdn'de, sonra diğer sunucular. */
export function coverCandidates(appId: number, kind: CoverKind): string[] {
  const f = FILE[kind];
  const [fastly, ...rest] = SHARED_HOSTS.map((h) => `https://${h}/store_item_assets/steam/apps/${appId}/${f}`);
  return [fastly, `https://cdn.akamai.steamstatic.com/steam/apps/${appId}/${f}`, ...rest];
}

/** Oyunun geniş görseli; yeni oyunlarda standart adresler açılmaz, mağazanın verdiği başlık görseli son çaredir. */
export const heroSources = (appId: number, headerUrl?: string | null): string[] =>
  appId ? [...coverCandidates(appId, "hero"), ...(headerUrl ? steamAlternates(headerUrl) : [])] : [];
