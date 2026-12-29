import { t } from "../../i18n";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { MedalIcon } from "../../medal/Medal";
import type { Nav } from "../nav";
import { fmtDate, fmtPlaytime } from "../format";
import { hasRealDate } from "../profile/timeline";
import { useRev } from "../rev";
import { loadGames } from "../store";
import { useLoad } from "../useLoad";
import { GameCover } from "../ui/GameCover";
import { EmptyState, ErrorState, Loading } from "../ui/States";
import { useKept } from "../ui/useKept";
import { EYE, exhibits, facing, STEP, walk, type Camera, type Exhibit } from "./layout";
import "./room.css";

/** Aynı anda çizilen sıralar: arkada bir, önde dört. Ötesi karanlıkta kalır; her sergi kare hızını düşürür. */
const BEHIND = 1;
const AHEAD = 4;
const calm = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));

/** Platinlerin ışık altında durduğu karanlık koridor: tekerlek ya da ok tuşlarıyla yürünür, kapağa basınca karşısına geçilir. */
export function TrophyRoom({ nav }: { nav: Nav }) {
  const { data, error, reload } = useLoad(() => loadGames(), [useRev()]);
  const list = useMemo(() => exhibits(data ?? []), [data]);
  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  if (list.length === 0) return <div className="pad"><EmptyState>{t("Henüz platin yok. Bir oyunun bütün başarımlarını açınca burada görünür.")}</EmptyState></div>;
  return <Room list={list} nav={nav} />;
}

function Room({ list, nav }: { list: Exhibit[]; nav: Nav }) {
  const { from, to } = walk(list);
  const [picked, setPicked] = useKept<string | null>(nav.screen, "picked", null);
  const [stood, setStood] = useKept(nav.screen, "z", from);
  const at = list.findIndex((e) => e.game.gameId === picked);
  const near = at >= 0 ? list[at] : null;
  const world = useRef<HTMLDivElement>(null);
  const goal = useRef<Camera>(near ? facing(near) : { x: 0, z: clamp(stood, from, to), yaw: 0 });
  const cam = useRef<Camera>({ ...goal.current });
  const sway = useRef(0);
  const frame = useRef(0);
  const rowOf = (z: number) => Math.round((from - z) / STEP);
  const [row, setRow] = useState(() => rowOf(cam.current.z));
  const [moved, setMoved] = useState(stood !== from || !!near);

  // Hız geçen süreye bağlı: 60 Hz ekranda da 144 Hz ekranda da aynı tempoda yürünür.
  const last = useRef(0);
  const draw = useCallback((now: number) => {
    const dt = last.current ? Math.min(0.1, (now - last.current) / 1000) : 1 / 60;
    frame.current = 0;
    const c = cam.current;
    const g = { ...goal.current, yaw: goal.current.yaw + sway.current };
    const pull = calm() ? 1 : 1 - Math.exp(-5.5 * dt);
    c.x += (g.x - c.x) * pull;
    c.z += (g.z - c.z) * pull;
    c.yaw += (g.yaw - c.yaw) * pull;
    if (world.current) world.current.style.transform = `translateZ(${EYE}px) rotateY(${c.yaw}deg) translate3d(${-c.x}px, 0, ${-c.z}px)`;
    setRow(rowOf(c.z));
    if (Math.abs(g.x - c.x) + Math.abs(g.z - c.z) + Math.abs(g.yaw - c.yaw) * 10 > 0.4) {
      last.current = now;
      frame.current = requestAnimationFrame(draw);
    } else last.current = 0;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const move = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);
  useEffect(() => {
    draw(0);
    return () => { cancelAnimationFrame(frame.current); frame.current = 0; };
  }, [draw]);

  // Yeni platin gelince sergiler kayar; karşısında durulan oyun yine karşıda kalır.
  useEffect(() => {
    goal.current = near ? facing(near) : { ...goal.current, z: clamp(goal.current.z, from, to) };
    move();
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (i: number) => {
    const e = list[clamp(i, 0, list.length - 1)];
    goal.current = facing(e);
    setPicked(e.game.gameId);
    setMoved(true);
    move();
  };
  const stepBack = () => {
    if (!near) return;
    const z = clamp(near.z + 560, from, to);
    goal.current = { x: 0, z, yaw: 0 };
    setPicked(null);
    setStood(z);
    move();
  };
  const stroll = (by: number) => {
    // Sergiden ayrılırken koridora, onun hizasına dönülür.
    const start = near ? near.z + 560 : goal.current.z;
    const z = clamp(start - by, from, to);
    goal.current = { x: 0, z, yaw: 0 };
    if (near) setPicked(null);
    setStood(z);
    setMoved(true);
    move();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
    const act: Record<string, () => void> = {
      ArrowUp: () => stroll(STEP / 2), w: () => stroll(STEP / 2), ArrowDown: () => stroll(-STEP / 2), s: () => stroll(-STEP / 2),
      ArrowRight: () => go(near ? at + 1 : first()), ArrowLeft: () => go(near ? at - 1 : first()),
      Home: () => stroll(-Infinity), End: () => stroll(Infinity),
      Escape: () => (near ? stepBack() : nav.back()),
    };
    const f = act[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!f || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    f();
  };
  /** Yürürken önündeki ilk sergi. */
  const first = () => Math.max(0, list.findIndex((e) => e.z < goal.current.z - 380));
  const key = useRef(onKey);
  key.current = onKey;
  useEffect(() => {
    const f = (e: KeyboardEvent) => key.current(e);
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  const rows = Array.from({ length: BEHIND + AHEAD + 1 }, (_, i) => row - BEHIND + i).filter((r) => r >= -2);
  // Sekme tuşu yalnızca karşıdaki ya da önündeki ilk sergide durur; ötekilere ok tuşlarıyla geçilir.
  const tab = near ? at : list.findIndex((e) => e.row >= Math.min(row, list[list.length - 1].row));
  const g = near?.game;
  const facts = near && g && [
    near.no != null && t("{n}. platin", { n: near.no }),
    g.platinumAt && hasRealDate(g.platinumAt) && fmtDate(g.platinumAt),
    g.playtimeMinutes > 0 && t("{time} oynandı", { time: fmtPlaytime(g.playtimeMinutes) }),
  ].filter((x): x is string => !!x);

  return (
    <div
      className={`room ${near ? "near" : ""} ${moved ? "moved" : ""}`}
      style={{ perspective: EYE }}
      onWheel={(e) => stroll(e.deltaY * (e.deltaMode ? 40 : 1) * 1.4)}
      onMouseMove={(e) => {
        if (calm()) return;
        sway.current = (e.clientX / window.innerWidth - 0.5) * (near ? 4 : 12);
        move();
      }}
      onClick={(e) => { if (!(e.target as Element).closest("button, .plaque")) stepBack(); }}
    >
      <div className="world" ref={world}>
        {rows.map((r) => <Bay key={r} z={-r * STEP} />)}
        {list.map((e, i) => (rows.includes(e.row) ? <Stand key={e.game.gameId} e={e} on={i === at} tab={i === tab} onPick={() => go(i)} /> : null))}
        {rows.includes(list[list.length - 1].row) && (
          <div className="endwall" style={{ transform: `translate3d(-50%, -50%, ${list[list.length - 1].z - STEP * 1.6}px)` }} aria-hidden>
            <MedalIcon kind="platinum" size={150} />
          </div>
        )}
      </div>
      <div className="haze" aria-hidden />
      <header className="room-head">
        <button className="back" onClick={() => nav.back()}><svg viewBox="0 0 8 14" aria-hidden><path d="M7 1 1 7l6 6" /></svg>{t("Geri")}</button>
        <h1 className="wide">{t("Kupa odası")}</h1>
        <p>{t("{n} platin", { n: list.length })}</p>
      </header>
      {!moved && <p className="room-hint">{t("Tekerlek ya da ok tuşlarıyla yürü. Yaklaşmak için bir oyuna bas.")}</p>}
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

/** Koridorun bir parçası: zemin, tavan ve iki duvar. */
const Bay = memo(function Bay({ z }: { z: number }) {
  const at = (s: string) => ({ width: s.includes("rotateX") ? undefined : STEP + 1, height: s.includes("rotateX") ? STEP + 1 : undefined, transform: `translate(-50%, -50%) ${s}` }) as CSSProperties;
  return (
    <>
      <i className="floor" style={at(`translate3d(0, 250px, ${z}px) rotateX(90deg)`)} />
      <i className="roof" style={at(`translate3d(0, -340px, ${z}px) rotateX(-90deg)`)} />
      <i className="wall-side" style={at(`translate3d(-470px, -45px, ${z}px) rotateY(90deg)`)} />
      <i className="wall-side" style={at(`translate3d(470px, -45px, ${z}px) rotateY(-90deg)`)} />
    </>
  );
});

const Stand = memo(function Stand({ e, on, tab, onPick }: { e: Exhibit; on: boolean; tab: boolean; onPick: () => void }) {
  const { game: g } = e;
  return (
    <button className="stand" style={{ transform: `translate(-50%, -50%) translate3d(${e.x}px, -45px, ${e.z}px) rotateY(${e.turn}deg)` }} tabIndex={tab ? 0 : -1} aria-pressed={on} aria-label={g.name} onClick={onPick}>
      <span className="lamp" aria-hidden />
      <span className="beam" aria-hidden />
      <span className="aura" aria-hidden><GameCover appId={g.appId} name="" headerUrl={g.headerUrl} /></span>
      <span className="art"><GameCover appId={g.appId} name={g.name} headerUrl={g.headerUrl} /></span>
      <span className="base" aria-hidden><MedalIcon kind="platinum" size={34} /></span>
    </button>
  );
}, (a, b) => a.e === b.e && a.on === b.on && a.tab === b.tab);
