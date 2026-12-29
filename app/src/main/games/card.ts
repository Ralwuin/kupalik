// Platin kartı: 1080×1080 PNG. Tamamen bu bilgisayarda çizilir, hiçbir yere gönderilmez.
import type { AchRow, GameRow } from "../api";
import { fmtDate, fmtPercent, fmtSpan } from "../format";
import { hasRealDate } from "../profile/timeline";
import { boost, lightOf } from "../ui/LitArt";
import { heroSources, steamAlternates } from "../ui/steamImg";
import { METAL, SHAPE } from "../../medal/Medal";
import { unlockSpan } from "./games";

export const CARD = 1080;
const PAD = 72;
const ART = 640;

export interface CardFacts { date: string | null; took: string | null; rarest: AchRow | null }

/** Karttaki bilgiler; bilinmeyen (tarihi bozuk, süresi anlamsız) olan yazılmaz. */
export function cardFacts(g: GameRow, list: AchRow[]): CardFacts {
  const at = g.platinumAt && hasRealDate(g.platinumAt) ? g.platinumAt : null;
  const mins = unlockSpan(list, at)?.toPlatinum;
  const rare = list.filter((a) => a.unlockedAt && a.percent != null).sort((a, b) => a.percent! - b.percent!);
  return { date: at && fmtDate(at), took: mins != null && mins >= 60 ? fmtSpan(mins) : null, rarest: rare[0] ?? null };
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
    const t = setTimeout(no, 6000);
    img.crossOrigin = "anonymous";
    img.onload = () => { clearTimeout(t); ok(img); };
    img.onerror = () => { clearTimeout(t); no(); };
    img.src = src;
  });

async function loadFirst(sources: string[]): Promise<HTMLImageElement | null> {
  for (const s of sources) {
    const img = await loadOne(s).catch(() => null);
    if (img) return img;
  }
  return null;
}

function cover(c: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const [sw, sh] = [w / k, h / k];
  c.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

function cup(c: CanvasRenderingContext2D, kind: "platinum" | "mark", x: number, y: number, size: number) {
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

export async function drawCard(g: GameRow, list: AchRow[], player: string): Promise<Blob> {
  const f = cardFacts(g, list);
  const face = '"Mona Sans Variable", "Segoe UI", sans-serif';
  const [art, icon] = await Promise.all([
    loadFirst(heroSources(g.appId, g.headerUrl)),
    f.rarest?.iconUrl ? loadFirst(steamAlternates(f.rarest.iconUrl)) : null,
    ...["300", "500", "600"].map((w) => document.fonts.load(`${w} 40px ${face}`, "ağışİ").catch(() => [])),
  ]) as [HTMLImageElement | null, HTMLImageElement | null];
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
  if (f.rarest) {
    const x = icon ? PAD + 100 : PAD;
    if (icon) cover(c, icon, PAD, y - 76, 80, 80);
    text(`En nadir başarım (${fmtPercent(f.rarest.percent)})`, x, y - 48, 24, 400, "#a6a6a6");
    c.font = `500 32px ${face}`;
    text(wrap(f.rarest.name, CARD - PAD - x, 1, (s) => c.measureText(s).width)[0], x, y - 6, 32, 500, "#f4f2ee");
    y -= 132;
  }
  const cols = [["Platin", f.date], ["İlk başarımdan platine", f.took]].filter((k): k is [string, string] => !!k[1]);
  cols.forEach(([label, value], i) => {
    const x = PAD + (i * inner) / 2;
    text(label, x, y - 44, 24, 400, "#a6a6a6");
    text(value, x, y, 36, 500, "#f4f2ee", "semi-expanded");
  });
  if (cols.length) y -= 118;

  const size = g.name.length > 34 ? 60 : g.name.length > 17 ? 78 : 104;
  c.font = `300 ${size}px ${face}`;
  c.fontStretch = "semi-expanded";
  c.letterSpacing = `${-0.02 * size}px`;
  const name = wrap(g.name, inner, 3, (s) => c.measureText(s).width);
  name.reverse().forEach((l, i) => text(l, PAD - size * 0.05, y - i * size * 1.06, size, 300, "#f4f2ee", "semi-expanded"));
  cup(c, "platinum", PAD, y - (name.length - 1) * size * 1.06 - size * 0.8 - 114, 84);

  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) throw "Kart hazırlanamadı. Yeniden dene.";
  return blob;
}
