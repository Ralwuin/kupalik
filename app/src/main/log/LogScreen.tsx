import { useLayoutEffect, useRef, useState } from "react";
import { MedalIcon } from "../../medal/Medal";
import { api, type LogRow, type Tier } from "../api";
import type { Nav } from "../nav";
import { useRev } from "../rev";
import { useLoad } from "../useLoad";
import { AchLine } from "../ui/AchLine";
import { EmptyState, ErrorState, Loading, StaleNote, tierName } from "../ui/States";
import { useKept, useKeptScroll } from "../ui/useKept";
import "../games/games.css";
import "./log.css";

/** Bir seferde gelen satır sayısı (Rust tarafındaki LOG_PAGE ile aynı). */
const PAGE = 50;
const TIERS: Tier[] = ["gold", "silver", "bronze"];
type Tab = "unlocked" | "locked";

/** Bütün oyunların başarımları tek yerde: açtıkların ve açabileceklerin. */
export function LogScreen({ nav }: { nav: Nav }) {
  const here = nav.screen;
  const [tab, setTab] = useKept<Tab>(here, "tab", here.name === "log" && here.tab === "locked" ? "locked" : "unlocked");
  const [tier, setTier] = useKept<Tier | null>(here, "tier", null);
  const [rarest, setRarest] = useKept(here, "rarest", false);
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useKeptScroll(here, root, ready);
  const choice = tab === "locked" ? "locked" : `unlocked/${tier ?? "all"}/${rarest}`;

  return (
    <div className="log" ref={root}>
      <div className="games-head">
        <h1 className="wide">Başarımlar</h1>
        <div className="games-tools log-tools">
          <div className="sorts" role="group" aria-label="Liste">
            <button className="pickable" aria-pressed={tab === "unlocked"} onClick={() => setTab("unlocked")}>Açtıklarım</button>
            <button className="pickable" aria-pressed={tab === "locked"} onClick={() => setTab("locked")}>Kalanlar</button>
          </div>
          {tab === "unlocked" ? (
            <div className="sorts" role="group" aria-label="Süz ve sırala">
              {TIERS.map((t) => (
                <button key={t} className="pickable" aria-pressed={tier === t} onClick={() => setTier(tier === t ? null : t)}><MedalIcon kind={t} size={16} />{tierName[t]}</button>
              ))}
              <button className="pickable" aria-pressed={rarest} onClick={() => setRarest(!rarest)}>En nadir</button>
            </div>
          ) : (
            <span className="t3">Başladığın oyunlarda açmadıkların, kolaydan zora</span>
          )}
        </div>
      </div>
      <LogList key={choice} nav={nav} id={choice} onReady={() => setReady(true)}
        page={(i) => (tab === "locked" ? api.locked(false, i) : api.unlockLog(tier, rarest, i))}
        empty={tab === "locked" ? "Başladığın oyunlarda kalan başarım yok." : tier ? `Henüz ${tierName[tier].toLocaleLowerCase("tr")} başarımın yok.` : "Henüz başarım açmadın."} />
    </div>
  );
}

function LogList({ nav, id, page, empty, onReady }: { nav: Nav; id: string; page: (i: number) => Promise<LogRow[]>; empty: string; onReady: () => void }) {
  const rev = useRev();
  const [pages, setPages] = useKept(nav.screen, `pages/${id}`, 1);
  // Gelen sayfalar bir daha istenmez; yeni başarım kaydedilince (rev) hepsi baştan alınır.
  const got = useRef({ rev, pages: new Map<number, Promise<LogRow[]>>() });
  const get = (i: number) => {
    const map = got.current.pages;
    let p = map.get(i);
    if (!p) {
      p = page(i);
      map.set(i, p);
      p.catch(() => map.delete(i));
    }
    return p;
  };
  const { data, error, stale, loading, reload } = useLoad(async () => {
    if (got.current.rev !== rev) got.current = { rev, pages: new Map() };
    return Promise.all(Array.from({ length: pages }, (_, i) => get(i)));
  }, [rev, pages]);
  // Kaydırma yeri ancak satırlar çizilince geri getirilebilir.
  useLayoutEffect(() => {
    if (data) onReady();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <Loading />;
  // Sayfalar arasında yeni başarım gelirse kayan satır iki sayfada birden görünebilir.
  const rows = [...new Map(data.flat().map((a) => [`${a.gameId}/${a.apiName}`, a])).values()];
  const more = data[data.length - 1].length === PAGE;
  return (
    <div className="under">
      {rows.length === 0 ? (
        <EmptyState>{empty}</EmptyState>
      ) : (
        <div className="alist">
          {rows.map((a) => <AchLine key={`${a.gameId}/${a.apiName}`} a={a} game={{ name: a.gameName, onOpen: () => nav.go({ name: "game", gameId: a.gameId }) }} />)}
        </div>
      )}
      <StaleNote show={stale} onRetry={reload} />
      {more && !stale && <button className="btn log-more" disabled={loading} onClick={() => setPages(data.length + 1)}>{loading ? "Getiriliyor…" : "Daha fazla göster"}</button>}
    </div>
  );
}
