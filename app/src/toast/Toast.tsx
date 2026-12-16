import "./toast.css";
import { Img } from "../main/ui/Img";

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
}

const LABEL: Record<ToastTier, string> = {
  bronze: "Bronz",
  silver: "Gümüş",
  gold: "Altın",
  platinum: "Platin",
};

const pct = (p: number) => "%" + p.toLocaleString("tr-TR", { maximumFractionDigits: 1 });

function kicker(p: ToastPayload): string {
  if (p.kind === "summary") return "Başarımlar açıldı";
  if (p.kind === "platinum") return "Platin · Oyun tamamlandı";
  if (!p.tier) return "Başarım açıldı";
  return p.tier === "gold" ? "Altın · Nadir başarım" : `${LABEL[p.tier]} · Başarım açıldı`;
}

export function Toast({ p, leaving }: { p: ToastPayload; leaving: boolean }) {
  const cls = ["toast", p.tier ? `t-${p.tier}` : "", leaving ? "leaving" : ""].join(" ");
  return (
    <div className={cls} role="status" aria-live="polite">
      <div className="ic">
        {p.iconUrl ? <Img src={p.iconUrl} fallback={<i />} className="tic" /> : <div className="gem"><i /></div>}
      </div>
      <div>
        <div className="k">{kicker(p)}</div>
        <div className="n">{p.title}</div>
        {p.description && <div className="d">{p.description}</div>}
        {p.kind === "summary" && <div className="d">Hepsi profiline eklendi.</div>}
        {p.levelUp != null && <div className="lv">Seviye {p.levelUp}</div>}
      </div>
      {p.tier && p.kind !== "summary" && (
        <div className="r">
          <div className="tr" />
          {p.percent != null && <div className="p">{pct(p.percent)}</div>}
          {p.points != null && <div className="pts">+{p.points}</div>}
        </div>
      )}
    </div>
  );
}
