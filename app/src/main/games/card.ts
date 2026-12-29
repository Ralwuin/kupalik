// Platin kartı: 1080×1080 PNG. Tamamen bu bilgisayarda çizilir, hiçbir yere gönderilmez.
import { k, t } from "../../i18n";
import type { AchRow, GameRow, PlatinumCardView } from "../api";
import { fmtDate, fmtPlaytime, fmtSpan } from "../format";
import { hasRealDate } from "../profile/timeline";
import { boost, lightOf } from "../ui/LitArt";
import { heroSources } from "../ui/steamImg";
import { METAL, SHAPE } from "../../medal/Medal";

export const CARD = 1080;
const PAD = 72;
const ART = 640;

/** Bu oyun kullanıcının kaçıncı platini. Gizlenen oyunlar sayılmaz; tarihi bilinmeyen platin varsa sıra da bilinmez. */
export function platinumNo(gameId: string, games: GameRow[]): number | null {
  const at = games.filter((x) => x.isPlatinum && !x.hidden).map((x) => ({ id: x.gameId, at: x.platinumAt }));
  const mine = at.find((x) => x.id === gameId)?.at;
  if (!mine || at.some((x) => !x.at || !hasRealDate(x.at))) return null;
  return at.filter((x) => new Date(x.at!) < new Date(mine)).length + 1;
}

/** Oyun sayfasındaki verilerden kart. */
export const cardOf = (g: GameRow, list: AchRow[]): Omit<PlatinumCardView, "no" | "note"> => ({
  gameId: g.gameId, appId: g.appId, name: g.name, headerUrl: g.headerUrl, platinumAt: g.platinumAt ?? null, playtimeMinutes: g.playtimeMinutes,
  startedAt: list.flatMap((a) => (a.unlockedAt && hasRealDate(a.unlockedAt) ? [a.unlockedAt] : []))
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0] ?? null,
});

/** Karttaki bilgiler, [başlık, değer]; bilinmeyen (tarihi bozuk, süresi anlamsız) olan yazılmaz. */
export function cardFacts(c: Omit<PlatinumCardView, "note">): [string, string][] {
  const at = c.platinumAt && hasRealDate(c.platinumAt) ? c.platinumAt : null;
  const mins = at && c.startedAt ? Math.floor((new Date(at).getTime() - new Date(c.startedAt).getTime()) / 60000) : 0;
  const out: [string, string | false | null][] = [
    [t("Platin tarihi"), at && fmtDate(at)],
    // Hepsi birden açılan oyunlarda süre bir şey anlatmaz.
    [t("İlk başarımdan platine"), mins >= 60 && fmtSpan(mins)],
    [t("Oynama süresi"), c.playtimeMinutes > 0 && fmtPlaytime(c.playtimeMinutes)],
    [t("Kaçıncı platinim"), c.no != null && t("{n}. platin", { n: c.no })],
  ];
  return out.filter((f): f is [string, string] => !!f[1]);
}

/** Metni en çok `max` satıra böler; sığmazsa son satır "…" ile biter. */
export function wrap(text: string, width: number, max: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (cur && measure(`${cur} ${w}`) > width) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  const out = lines.length > max ? [...lines.slice(0, max - 1), lines.slice(max - 1).join(" ")] : lines;
  return out.map((l) => {
    if (measure(l) <= width) return l;
    const cs = [...l];
    while (cs.length && measure(`${cs.join("").trimEnd()}…`) > width) cs.pop();
    return `${cs.join("").trimEnd()}…`;
  });
}

const loadOne = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const img = new Image();
    const timer = setTimeout(no, 6000);
    img.crossOrigin = "anonymous";
    img.onload = () => { clearTimeout(timer); ok(img); };
    img.onerror = () => { clearTimeout(timer); no(); };
    img.src = src;
  });

async function loadFirst(sources: string[]): Promise<HTMLImageElement | null> {
  for (const s of sources) {
    const img = await loadOne(s).catch(() => null);
    if (img) return img;
  }
  return null;
}

export function cover(c: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const [sw, sh] = [w / k, h / k];
  c.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

export function cup(c: CanvasRenderingContext2D, kind: "platinum" | "mark", x: number, y: number, size: number) {
  c.save();
  c.translate(x, y);
  c.scale(size / 24, size / 24);
  const g = c.createLinearGradient(0, 0, 24, 0);
  g.addColorStop(0.5, METAL[kind][0]);
  g.addColorStop(0.5, METAL[kind][1]);
  c.fillStyle = g;
  c.fill(new Path2D(SHAPE[kind === "mark" ? "gold" : kind]), "evenodd");
  c.restore();
}

export const face = '"Mona Sans Variable", "Segoe UI", sans-serif';

type Game = Pick<PlatinumCardView, "appId" | "name" | "headerUrl">;

/** Oyunun görseli ve yazı tipi; not değiştikçe kart yeniden çizilir ama bunlar bir kez yüklenir. */
export async function loadArt(g: Game): Promise<HTMLImageElement | null> {
  const fonts = ["300", "400", "500"].map((w) => document.fonts.load(`${w} 40px ${face}`, "ağışİñ¿").catch(() => []));
  const [art] = await Promise.all([loadFirst(heroSources(g.appId, g.headerUrl)), ...fonts]);
  return art as HTMLImageElement | null;
}

export async function drawCard(g: Game, art: HTMLImageElement | null, facts: [string, string][], player: string, note: string): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = CARD;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#000";
  c.fillRect(0, 0, CARD, CARD);
  if (art) {
    c.filter = `brightness(${boost(lightOf(art))})`;
    cover(c, art, 0, 0, CARD, ART);
    c.filter = "none";
    const fade = c.createLinearGradient(0, ART * 0.3, 0, ART + 1);
    fade.addColorStop(0, "rgba(0,0,0,0)");
    fade.addColorStop(1, "#000");
    c.fillStyle = fade;
    c.fillRect(0, 0, CARD, ART + 1);
  }
  const text = (s: string, x: number, y: number, size: number, weight: number, color: string, stretch: CanvasFontStretch = "normal") => {
    c.font = `${weight} ${size}px ${face}`;
    c.fontStretch = stretch;
    c.letterSpacing = stretch === "normal" ? "0px" : `${-0.02 * size}px`;
    c.fillStyle = color;
    c.fillText(s, x, y);
  };
  const inner = CARD - 2 * PAD;

  // Alttan yukarı: imza, bilgiler, ad, kupa. Ad uzadıkça görselin üstüne çıkar.
  text(player, PAD, CARD - PAD, 26, 500, "#cfcfcf");
  c.textAlign = "right";
  text("Kupalık", CARD - PAD, CARD - PAD, 26, 500, "#cfcfcf");
  const w = c.measureText("Kupalık").width;
  c.textAlign = "left";
  cup(c, "mark", CARD - PAD - w - 38, CARD - PAD - 23, 27);

  let y = CARD - PAD - 84;
  // İki sütun; son satır en altta.
  const rows = Math.ceil(facts.length / 2);
  facts.forEach(([label, value], i) => {
    const x = PAD + ((i % 2) * inner) / 2;
    const at = y - (rows - 1 - Math.floor(i / 2)) * 116;
    text(label, x, at - 44, 24, 400, "#a6a6a6");
    text(value, x, at, 36, 500, "#f4f2ee", "semi-expanded");
  });
  if (rows) y -= (rows - 1) * 116 + 118;

  // Kullanıcının notu: adın hemen altında, en çok iki satır.
  if (note) {
    c.font = `400 34px ${face}`;
    c.fontStretch = "normal";
    c.letterSpacing = "0px";
    const lines = wrap(note, inner, 2, (s) => c.measureText(s).width);
    lines.forEach((l, i) => text(l, PAD, y - (lines.length - 1 - i) * 44, 34, 400, "#cfcfcf"));
    y -= (lines.length - 1) * 44 + 66;
  }

  const size = g.name.length > 34 ? 60 : g.name.length > 17 ? 78 : 104;
  c.font = `300 ${size}px ${face}`;
  c.fontStretch = "semi-expanded";
  c.letterSpacing = `${-0.02 * size}px`;
  const name = wrap(g.name, inner, 3, (s) => c.measureText(s).width);
  name.reverse().forEach((l, i) => text(l, PAD - size * 0.05, y - i * size * 1.06, size, 300, "#f4f2ee", "semi-expanded"));
  cup(c, "platinum", PAD, y - (name.length - 1) * size * 1.06 - size * 0.8 - 114, 84);

  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) throw k("Kart hazırlanamadı. Yeniden dene.");
  return blob;
}
