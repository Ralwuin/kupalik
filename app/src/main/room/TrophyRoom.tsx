import { t } from "../../i18n";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Nav } from "../nav";
import { fmtDate, fmtPlaytime } from "../format";
import { hasRealDate } from "../profile/timeline";
import { useRev } from "../rev";
import { loadGames } from "../store";
import { useLoad } from "../useLoad";
import { EmptyState, ErrorState, Loading } from "../ui/States";
import { useKept } from "../ui/useKept";
import plan from "./assets/cabin.json";
import type { RoomView } from "./engine";
import { exhibits, type Exhibit, type Pose } from "./layout";
import "./room.css";

const PLACES = plan.slots.length;
const still = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Platinlerin raflarda durduğu, birinci şahıstan gezilen dağ evi. */
export function TrophyRoom({ nav }: { nav: Nav }) {
  const { data, error, reload } = useLoad(() => loadGames(), [useRev()]);
  const list = useMemo(() => exhibits(data ?? []), [data]);
  if (data && list.length > 0) return <Room list={list} nav={nav} />;
  return (
    <Outside nav={nav}>
      {error ? <ErrorState message={error} onRetry={() => reload()} /> : !data ? <Loading /> : <EmptyState>{t("Henüz platin yok. Bir oyunun bütün başarımlarını açınca burada görünür.")}</EmptyState>}
    </Outside>
  );
}

/** Oda açılamadan önceki ekranlar. Menü burada gizli olduğu için çıkış hep durur. */
function Outside({ nav, children }: { nav: Nav; children: ReactNode }) {
  useKeys((e) => { if (e.key === "Escape" && !e.repeat) { e.preventDefault(); nav.back(); } });
  return <div className="room-out"><Back nav={nav} />{children}</div>;
}

const Back = ({ nav }: { nav: Nav }) => <button className="back" onClick={() => nav.back()}><svg viewBox="0 0 8 14" aria-hidden><path d="M7 1 1 7l6 6" /></svg>{t("Geri")}</button>;

/** Pencere açıkken basılan, başka bir şeyin karşılamadığı tuşlar. */
function useKeys(f: (e: KeyboardEvent) => void) {
  const on = useRef(f);
  on.current = f;
  useEffect(() => {
    const g = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && !e.ctrlKey && !e.altKey && !e.metaKey && !document.querySelector('[aria-modal="true"]')) on.current(e);
    };
    window.addEventListener("keydown", g);
    return () => window.removeEventListener("keydown", g);
  }, []);
}

function Room({ list, nav }: { list: Exhibit[]; nav: Nav }) {
  const [picked, setPicked] = useKept<string | null>(nav.screen, "picked", null);
  const [pose, setPose] = useKept<Pose | undefined>(nav.screen, "pose", undefined);
  const at = list.findIndex((e) => e.game.gameId === picked);
  const near = at >= 0 ? list[at] : null;
  const pages = Math.ceil(list.length / PLACES);
  const [turned, setPage] = useKept(nav.screen, "page", 0);
  const page = near ? Math.floor(at / PLACES) : Math.min(turned, pages - 1);
  const here = useMemo(() => list.slice(page * PLACES, (page + 1) * PLACES), [list, page]);

  const host = useRef<HTMLDivElement>(null);
  const view = useRef<RoomView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [hover, setHover] = useState<number | null>(null);
  const [locked, setLocked] = useState(false);
  const [moved, setMoved] = useState(!!pose || !!near);

  const go = (i: number) => {
    setPage(Math.floor(i / PLACES));
    setPicked(list[i].game.gameId);
    setMoved(true);
  };
  const leave = useCallback(() => setPicked(null), [setPicked]);
  const pick = useRef(go);
  pick.current = (slot) => go(page * PLACES + slot);
  const start = useRef(pose);

  useEffect(() => {
    let live = true;
    // three.js yalnızca odaya girilince yüklenir.
    import("./engine")
      .then((m) => live && host.current ? m.openRoom(host.current, { onHover: setHover, onPick: (s) => pick.current(s), onLeave: leave, onLock: setLocked, onMove: () => setMoved(true) }, { still: still(), from: start.current }) : null)
      .then((v) => {
        if (!v) return;
        if (!live) return v.dispose();
        view.current = v;
        setState("ready");
      })
      .catch((e: unknown) => {
        console.error("room", e);
        if (live) setState("failed");
      });
    return () => {
      live = false;
      if (view.current) setPose(view.current.pose());
      view.current?.dispose();
      view.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (state === "ready") view.current?.show(here.map((e) => e.game));
  }, [state, here]);
  const first = useRef(true);
  const slot = near ? at % PLACES : null;
  useEffect(() => {
    if (state !== "ready") return;
    // Oyundan geri dönünce yeniden yürünmez, bırakılan yerde durulur.
    view.current?.face(slot, first.current);
    first.current = false;
  }, [state, slot, page]);

  useKeys((e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      // Basılı tutulunca önce künye kapanıp ardından odadan çıkılmasın.
      if (e.repeat) return;
      if (near) leave();
      else nav.back();
    } else if (near && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      const next = at + (e.key === "ArrowRight" ? 1 : -1);
      if (list[next]) go(next);
    }
  });

  const g = near?.game;
  const facts = near && g && [
    near.no != null && t("{n}. platin", { n: near.no }),
    g.platinumAt && hasRealDate(g.platinumAt) && fmtDate(g.platinumAt),
    g.playtimeMinutes > 0 && t("{time} oynandı", { time: fmtPlaytime(g.playtimeMinutes) }),
  ].filter((x): x is string => !!x);
  const pointed = !near && hover !== null ? here[hover]?.game : undefined;

  return (
    <div className={`room ${near ? "near" : ""} ${moved ? "moved" : ""} ${state}`}>
      <div className="view" ref={host} aria-hidden />
      <div className="shade" aria-hidden />
      {state === "loading" && <Loading />}
      {state === "failed" && <div className="pad"><EmptyState>{t("Oda bu bilgisayarda açılamadı. Ekran kartı sürücüsünü güncellemek çözebilir.")}</EmptyState></div>}
      <header className="room-head">
        <Back nav={nav} />
        <h1 className="wide">{t("Kupa odası")}</h1>
        <p>{t("{n} platin", { n: list.length })}</p>
      </header>
      {/* Fareyle gösterilen kutuların klavye ve ekran okuyucu karşılığı. */}
      <ul className="room-list" aria-label={t("Raftaki oyunlar")}>
        {here.map((e, i) => <li key={e.game.gameId}><button aria-pressed={e === near} onClick={() => go(page * PLACES + i)}>{e.game.name}</button></li>)}
      </ul>
      {locked && <i className={`cross ${pointed ? "on" : ""}`} aria-hidden />}
      {pointed && <p className="pointed" aria-hidden>{pointed.name}</p>}
      {state === "ready" && !near && !pointed && (!moved || locked) && (
        <p className="room-hint">{locked ? t("İmleci geri almak için Esc'e bas.") : t("W A S D ya da ok tuşlarıyla yürü. Fareyle bakmak için odaya, yaklaşmak için bir oyuna bas.")}</p>
      )}
      {pages > 1 && !near && (
        <div className="shelf-turn">
          <button className="pstep" aria-label={t("Önceki raflar")} disabled={page === 0} onClick={() => setPage(page - 1)}><svg viewBox="0 0 8 14" aria-hidden><path d="M7 1 1 7l6 6" /></svg></button>
          <span>{t("Raflar {n} / {all}", { n: page + 1, all: pages })}</span>
          <button className="pstep" aria-label={t("Sonraki raflar")} disabled={page === pages - 1} onClick={() => setPage(page + 1)}><svg viewBox="0 0 8 14" aria-hidden><path d="m1 1 6 6-6 6" /></svg></button>
        </div>
      )}
      {near && g && (
        <div className="plaque">
          <button className="pstep" aria-label={t("Önceki platin")} disabled={at === 0} onClick={() => go(at - 1)}><svg viewBox="0 0 8 14" aria-hidden><path d="M7 1 1 7l6 6" /></svg></button>
          <div role="status">
            <h2 className="wide">{g.name}</h2>
            <p>{facts!.map((f) => <span key={f}>{f}</span>)}</p>
          </div>
          <button className="btn" onClick={() => nav.go({ name: "game", gameId: g.gameId })}>{t("Oyuna git")}</button>
          <button className="pstep" aria-label={t("Sonraki platin")} disabled={at === list.length - 1} onClick={() => go(at + 1)}><svg viewBox="0 0 8 14" aria-hidden><path d="m1 1 6 6-6 6" /></svg></button>
        </div>
      )}
    </div>
  );
}
