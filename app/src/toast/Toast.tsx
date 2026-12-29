import { t, type Lang } from "../i18n";
import "./toast.css";
import { fmtInt, fmtPercent } from "../main/format";
import { Img } from "../main/ui/Img";
import { tierName } from "../main/ui/States";
import { heroSources } from "../main/ui/steamImg";
import { MedalDefs, MedalIcon } from "../medal/Medal";

export type ToastTier = "bronze" | "silver" | "gold" | "platinum";

export interface ToastPayload {
  kind: "unlock" | "platinum" | "summary" | "session";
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
  /** Özete katılan başarımların seviyeleri. */
  tiers?: ToastTier[];
  lang?: Lang;
}

const TIERS: ToastTier[] = ["platinum", "gold", "silver", "bronze"];
const CUP: Record<ToastTier, number> = { bronze: 30, silver: 34, gold: 40, platinum: 52 };
/** Kupanın üstüne düşen huzmeler. */
const BEAMS: Partial<Record<ToastTier, string[]>> = { silver: ["tk-mid"], gold: ["tk-left", "tk-right"] };

/** İkinci satır: seviye ve oran; platinde oyunun başarım sayısı, özette seviye başına sayı. */
function Alt({ p }: { p: ToastPayload }) {
  if (p.kind === "session") return <span className="tk-line">{p.description}</span>;
  if (p.kind === "summary") {
    const counts = TIERS.map((x) => [x, p.tiers?.filter((y) => y === x).length ?? 0] as const).filter(([, n]) => n > 0);
    if (!counts.length && p.levelUp == null) return <span>{t("Hepsi profiline eklendi.")}</span>;
    return counts.map(([x, n]) => <span key={x} className="tk-count"><MedalIcon kind={x} size={16} label={tierName(x)} />{fmtInt(n)}</span>);
  }
  return (
    <>
      <span>{p.tier ? tierName(p.tier) : t("Başarım açıldı")}</span>
      {/* Platinde oran gösterilmez: elimizdeki, oyunu bitirenlerin değil en nadir başarımın oranı. */}
      {p.kind === "platinum" ? <span>{p.description}</span> : p.percent != null && <span className="tk-percent">{fmtPercent(p.percent)}</span>}
    </>
  );
}

export function Toast({ p, leaving }: { p: ToastPayload; leaving: boolean }) {
  const summary = p.kind === "summary" || p.kind === "session";
  const tier = summary ? null : p.tier;
  const art = p.kind === "platinum" ? heroSources(p.appId) : null;
  const face = (
    <>
      {tier && <MedalIcon kind={tier} size={CUP[tier]} className="tk-cup" />}
      <div className="tk-text">
        <div className="tk-name">{p.title}</div>
        <div className="tk-alt">
          <Alt p={p} />
          {p.levelUp != null && <span className="tk-level">{t("Seviye {n}", { n: p.levelUp })}</span>}
        </div>
      </div>
      {p.kind === "unlock" && p.iconUrl && <Img className="tk-icon" src={p.iconUrl} />}
    </>
  );
  return (
    <div className={`toast tk-${summary ? "summary" : (tier ?? "unknown")}${leaving ? " leaving" : ""}`} role="status" aria-live="polite">
      <MedalDefs />
      {art && <div className="tk-spill" aria-hidden><Img src={art} /></div>}
      <div className="tk-glow" />
      <div className="tk-box">
        <div className="tk-face tk-dim" aria-hidden>{face}</div>
        <div className="tk-lit">
          {art && <div className="tk-art"><Img src={art} /></div>}
          {tier && BEAMS[tier]?.map((b) => <div key={b} className={`tk-beam ${b}`} />)}
          <div className="tk-face">{face}</div>
        </div>
        <div className="tk-edge" />
      </div>
    </div>
  );
}
