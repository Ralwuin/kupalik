import type { Tier } from "../api";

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
  return <div className="state"><span className="spinner" aria-label="Yükleniyor" /></div>;
}

export function TierDot(props: { tier: Tier | "platinum" }) {
  const c = { bronze: "b", silver: "s", gold: "g", platinum: "p" }[props.tier];
  return <i className={`d ${c}`} aria-hidden />;
}

export const tierColor: Record<Tier, string> = { bronze: "var(--br)", silver: "var(--si)", gold: "var(--go)" };
