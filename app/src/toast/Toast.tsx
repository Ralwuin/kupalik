import "@fontsource-variable/commissioner/full.css";
import "./toast.css";
import { fmtPercent } from "../main/format";
import { Facets, Medal } from "../medal/Medal";
import { SHAPE, edges, medal, path, polygon, scale, socket, type MedalKind } from "../medal/shapes";

export type ToastTier = "bronze" | "silver" | "gold" | "platinum";

export interface ToastPayload {
  kind: "unlock" | "platinum" | "summary";
  appId: number;
  tier: ToastTier | null;
  title: string;
  description: string;
  iconUrl: string | null;
  gameName: string;
  percent: number | null;
  points: number | null;
  levelUp: number | null;
  extraCount: number | null;
  /** Özet kutucuğunda gösterilecek madalyalar (en değerlisi önce, en çok 4). */
  tiers?: ToastTier[];
}

const LABEL: Record<ToastTier, string> = {
  bronze: "Bronz başarım",
  silver: "Gümüş başarım",
  gold: "Altın başarım",
  platinum: "Platin",
};
const RING: Partial<Record<MedalKind, string[]>> = {
  gold: [path(SHAPE.gold.points)],
  platinum: [path(polygon(4, 54)), path(polygon(4, 54, 45))],
};
/** Platinde üst üste vurulan üç biçim; hepsi yıldızın içine oturacak boya getirilir. */
const STRIKES: [ToastTier, number][] = [["bronze", SHAPE.platinum.ap / SHAPE.bronze.ap], ["silver", 54 / 56.6], ["gold", 1]];

function ToastMedal({ kind }: { kind: MedalKind }) {
  const lit = edges(kind);
  return (
    <svg viewBox="-60 -60 120 120" aria-hidden>
      <Facets items={socket(kind)} />
      {kind === "platinum" && STRIKES.map(([t, s], i) => (
        <g key={t} className="tk-strike" style={{ "--i": i } as React.CSSProperties}>
          <g transform={`scale(${s.toFixed(3)})`}><Facets items={medal(t)} /></g>
        </g>
      ))}
      <g className="tk-coin">
        <Facets items={medal(kind)} />
        {lit.map((e) => <path key={e.order} className="tk-edge" style={{ "--i": e.order } as React.CSSProperties} d={e.d} fill="#fff" />)}
        {(kind === "silver" || lit.length > 0) && (
          <g clipPath={`url(#tk-clip-${kind})`}>
            <g className="tk-band">
              <path fill="#fff" opacity=".62" d="M-6-70h9L-17 70h-9z" />
              <path fill="#fff" opacity=".4" d="M8-70h3L-9 70h-3z" />
            </g>
          </g>
        )}
      </g>
      {RING[kind]?.map((d, i) => <path key={i} className="tk-ring" style={{ "--i": i } as React.CSSProperties} d={d} fill="none" strokeWidth="1.2" />)}
      <clipPath id={`tk-clip-${kind}`}><path d={path(scale(SHAPE[kind].points, 1))} /></clipPath>
    </svg>
  );
}

export function Toast({ p, leaving }: { p: ToastPayload; leaving: boolean }) {
  const summary = p.kind === "summary";
  const kind: MedalKind = p.tier ?? "unknown";
  const label = summary ? "Hepsi profiline eklendi." : p.tier ? LABEL[p.tier] : "Başarım açıldı";
  // Platinde oran gösterilmez: elimizdeki, oyunu bitirenlerin değil en nadir başarımın oranı.
  const percent = summary || p.kind === "platinum" ? null : p.percent;
  return (
    <div className={`toast tk-${summary ? "summary" : kind}${leaving ? " leaving" : ""}`} role="status" aria-live="polite">
      <div className="tk-in">
        <div className="tk-shadow" />
        <div className="tk-body">
          <div className="tk-text">
            <div className="tk-name">{p.title}</div>
            <div className="tk-desc">
              {p.kind === "platinum" && p.description ? p.description : !summary && p.description ? <><span className="tk-sr">{label}. </span>{p.description}</> : label}
            </div>
          </div>
          {(percent != null || p.levelUp != null) && (
            <div className="tk-side">
              {percent != null && <div className="tk-percent">{fmtPercent(percent)}</div>}
              {p.levelUp != null && <div className="tk-level">Seviye {p.levelUp}</div>}
            </div>
          )}
          {summary && !!p.tiers?.length && (
            <div className="tk-pile">
              {p.tiers.slice(0, 4).map((t, i) => (
                <span key={i} style={{ "--i": i } as React.CSSProperties}><Medal kind={t} size={34} empty /><Medal kind={t} size={34} className="tk-drop" /></span>
              ))}
            </div>
          )}
        </div>
        {!summary && <div className="tk-medal"><ToastMedal kind={kind} /></div>}
      </div>
    </div>
  );
}
