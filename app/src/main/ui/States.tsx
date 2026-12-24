import type { Tier } from "../api";

export const tierName: Record<Tier | "platinum", string> = { bronze: "Bronz", silver: "Gümüş", gold: "Altın", platinum: "Platin" };
export const tierColor: Record<Tier, string> = { bronze: "var(--bronze)", silver: "var(--silver)", gold: "var(--gold)" };

export function ErrorState(props: { message: string; onRetry: () => void }) {
  return (
    <div className="state">
      <p>{props.message}</p>
      <button className="btn" onClick={props.onRetry}>Yeniden dene</button>
    </div>
  );
}

export function EmptyState(props: { children: React.ReactNode }) {
  return <div className="state empty">{props.children}</div>;
}

export function Loading() {
  return <div className="state"><span className="spinner" role="img" aria-label="Yükleniyor" /></div>;
}

/** Yenileme başarısız olunca eldeki veri ekranda kalır; bunun eski olduğu burada söylenir. */
export function StaleNote(props: { show: boolean; onRetry: () => void }) {
  if (!props.show) return null;
  return (
    <div className="stale" role="status">
      <span>Yenilenemedi. Son alınan bilgileri görüyorsun.</span>
      <button className="link" onClick={props.onRetry}>Yeniden dene</button>
    </div>
  );
}
