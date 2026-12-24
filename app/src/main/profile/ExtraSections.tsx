// İsteğe bağlı vitrinler: kilometre taşları, sırada ne var, sayılarla.
import type { ReactNode } from "react";
import { MedalIcon } from "../../medal/Medal";
import { api, type Extras, type Milestone } from "../api";
import { fmtDate, fmtDecimal, fmtInt, fmtPercent, fmtSpan } from "../format";
import type { Nav } from "../nav";
import { useRev } from "../rev";
import { useLoad, type Loaded } from "../useLoad";
import { AchLine } from "../ui/AchLine";
import { Img } from "../ui/Img";
import { EmptyState, Loading } from "../ui/States";

/** Vitrinin verisi gelmezse yalnızca o vitrin hata gösterir; profilin kalanı durur. */
function Part<T>({ l, children }: { l: Loaded<T>; children: (d: T) => ReactNode }) {
  if (l.error) return <div className="hist-err"><span>{l.error}</span><button className="btn" onClick={l.reload}>Yeniden dene</button></div>;
  return l.data ? children(l.data) : <Loading />;
}

const LABEL: Record<Milestone["kind"], (m: Milestone) => string> = {
  first: () => "İlk başarımın",
  nth: (m) => `${fmtInt(m.n ?? 0)}. başarımın`,
  first_platinum: () => "İlk platinin",
  latest_platinum: () => "Son platinin",
  fastest_platinum: () => "En hızlı platinin",
};

export function Milestones({ title, extras, nav }: { title: ReactNode; extras: Loaded<Extras>; nav: Nav }) {
  return (
    <section className="sect">
      <div className="hd">{title}</div>
      <Part l={extras}>
        {({ milestones }) => milestones.length === 0 ? <EmptyState>İlk başarımını açınca burada görünür.</EmptyState> : (
          <div className="miles">
            {milestones.map((m) => (
              <button className="mile" key={`${m.kind}${m.n ?? ""}`} onClick={() => nav.go({ name: "game", gameId: m.gameId })}>
                {m.name ? <Img src={m.iconUrl} /> : <span className="mcup"><MedalIcon kind="platinum" size={42} /></span>}
                <span className="m">
                  <strong>{LABEL[m.kind](m)}</strong>
                  <span>{m.name ?? m.gameName}</span>
                  <span className="t3">{[m.name && m.gameName, fmtDate(m.at), m.minutes != null && `${fmtSpan(m.minutes)} sürdü`].filter(Boolean).join(", ")}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </Part>
    </section>
  );
}

export function NextUp({ title, nav }: { title: ReactNode; nav: Nav }) {
  const next = useLoad(() => api.locked(true, 0), [useRev()]);
  return (
    <section className="sect">
      <div className="hd">{title}<button className="link" onClick={() => nav.go({ name: "log", tab: "locked" })}>Tümünü gör</button></div>
      <Part l={next}>
        {(rows) => rows.length === 0 ? <EmptyState>Şu an önerecek başarım yok. Yeni bir oyuna başlayınca burada görünür.</EmptyState> : (
          <div className="alist">
            {rows.map((a) => <AchLine key={`${a.gameId}/${a.apiName}`} a={a} game={{ name: a.gameName, onOpen: () => nav.go({ name: "game", gameId: a.gameId }) }} />)}
          </div>
        )}
      </Part>
    </section>
  );
}

export function Numbers({ title, extras }: { title: ReactNode; extras: Loaded<Extras> }) {
  return (
    <section className="sect">
      <div className="hd">{title}</div>
      <Part l={extras}>
        {({ stats: s }) => (
          <div className="nums">
            <span><b className="wide">{fmtInt(s.games)}</b><span className="t3">oyunda başarım açtın</span></span>
            <span><b className="wide">{fmtPercent(s.completion)}</b><span className="t3">ortalama tamamlama</span></span>
            <span><b className="wide">{fmtInt(s.remaining)}</b><span className="t3">başarım kaldı</span></span>
            <span><b className="wide">{fmtDecimal(s.perDay)}</b><span className="t3">başarım, günde ortalama</span></span>
          </div>
        )}
      </Part>
    </section>
  );
}
