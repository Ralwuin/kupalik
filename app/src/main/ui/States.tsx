import { k, t } from "../../i18n";
import type { Tier } from "../api";

const TIER: Record<Tier | "platinum", string> = { bronze: k("Bronz"), silver: k("Gümüş"), gold: k("Altın"), platinum: k("Platin") };
export const tierName = (x: Tier | "platinum"): string => t(TIER[x]);

export function ErrorState(props: { message: string; onRetry: () => void }) {
  return (
    <div className="state">
      <p>{props.message}</p>
      <button className="btn" onClick={props.onRetry}>{t("Yeniden dene")}</button>
    </div>
  );
}

export function EmptyState(props: { children: React.ReactNode }) {
  return <div className="state empty">{props.children}</div>;
}

export function Loading() {
  return <div className="state"><span className="spinner" role="img" aria-label={t("Yükleniyor…")} /></div>;
}

/** Yenileme başarısız olunca eldeki veri ekranda kalır; bunun eski olduğu burada söylenir. */
export function StaleNote(props: { show: boolean; onRetry: () => void }) {
  if (!props.show) return null;
  return (
    <div className="stale" role="status">
      <span>{t("Yenilenemedi. Son alınan bilgileri görüyorsun.")}</span>
      <button className="link" onClick={props.onRetry}>{t("Yeniden dene")}</button>
    </div>
  );
}
