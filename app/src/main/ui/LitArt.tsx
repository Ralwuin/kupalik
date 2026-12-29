import { useState, type CSSProperties, type SyntheticEvent } from "react";
import { Img } from "./Img";
import "./lit.css";

/** Kendisi çok karanlık olan görseller siyah zeminde kaybolmasın diye açılır. `light`: ortalama parlaklık (0-255). */
export const boost = (light: number | null): number => (light == null || light >= 48 ? 1 : Math.min(2.6, 60 / Math.max(light, 1)));

const measured = new Map<string, number | null>();
export function lightOf(img: HTMLImageElement): number | null {
  const known = measured.get(img.src);
  if (known !== undefined) return known;
  let light: number | null = null;
  try {
    const c = document.createElement("canvas");
    c.width = 32;
    c.height = 12;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, 32, 12);
    const d = g.getImageData(0, 0, 32, 12).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    light = sum / (d.length / 4);
  } catch {
    // ölçülemeyen görsel olduğu gibi kalır
  }
  measured.set(img.src, light);
  return light;
}

/** Sahne ışığı: görselin `lit` yüzdesi kadarı aydınlık, kalanı karanlıktır. Görsel açılmazsa yerine `name` yazar. */
export function LitArt(props: { src: string[]; name: string; lit: number; className?: string; lazy?: boolean }) {
  const [look, setLook] = useState({ boost: 1, soft: false });
  const onLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    const next = { boost: boost(lightOf(e.currentTarget)), soft: e.currentTarget.naturalWidth < 800 };
    setLook((l) => (l.boost === next.boost && l.soft === next.soft ? l : next));
  };
  const art = <Img src={props.src} fallback={props.name} onLoad={onLoad} crossOrigin="anonymous" lazy={props.lazy} />;
  const { lit } = props;
  return (
    <div className={`lit ${lit >= 100 ? "full" : ""} ${look.soft ? "soft" : ""} ${props.className ?? ""}`} style={{ "--p": lit / 100, "--boost": look.boost } as CSSProperties}>
      {lit < 100 && <div className="lit-off">{art}</div>}
      {lit > 0 && <div className="lit-on">{art}</div>}
      {lit > 0 && lit < 100 && <div className="lit-edge" />}
    </div>
  );
}
