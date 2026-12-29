import { k, t } from "../i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { screenKey, useNav, type Screen } from "./nav";
import type { Status } from "./Setup";
import { loadGames, loadProfile, invalidate } from "./store";
import { timeAgo } from "./format";
import { RevContext } from "./rev";
import { Modal } from "./ui/Modal";
import { TitleBar } from "./ui/TitleBar";
import { ProfileScreen } from "./profile/ProfileScreen";
import { GamesScreen } from "./games/GamesScreen";
import { GameScreen } from "./games/GameScreen";
import { EditScreen, type EditState } from "./edit/EditScreen";
import { TrophyRoom } from "./room/TrophyRoom";
import { SettingsScreen } from "./settings/SettingsScreen";
import "./shell.css";

const MENU: { key: "profile" | "games" | "settings"; label: string }[] = [
  { key: "profile", label: k("Profilim") },
  { key: "games", label: k("Oyunlar") },
  { key: "settings", label: k("Ayarlar") },
];

const section = (s: Screen) => (s.name === "game" ? "games" : s.name === "edit" || s.name === "room" ? "profile" : s.name);

export function Shell(props: { status: Status }) {
  const nav = useNav();
  const st = props.status;
  const [counts, setCounts] = useState<{ achievements: number; games: number } | null>(null);
  const [named, setNamed] = useState<{ appId: number; name: string } | null>(null);
  const [leaving, setLeaving] = useState<Screen | "close" | null>(null);
  const [rev, setRev] = useState(0);
  const [edit, setEdit] = useState<EditState>("clean");

  // Eşitleme bitince ya da yeni başarım kaydedilince önbellek atılır; açık ekran ve alt bilgi yeniden ister.
  const refresh = useCallback(() => {
    invalidate();
    setRev((r) => r + 1);
  }, []);
  const seenSync = useRef(st.lastSync);
  useEffect(() => {
    if (seenSync.current === st.lastSync) return;
    seenSync.current = st.lastSync;
    refresh();
  }, [st.lastSync, refresh]);
  useEffect(() => {
    const off = listen("data:changed", refresh);
    return () => {
      off.then((f) => f());
    };
  }, [refresh]);

  useEffect(() => {
    let live = true;
    Promise.all([loadProfile(), loadGames()])
      .then(([p, g]) => live && setCounts({ achievements: p.achievementCount, games: g.filter((x) => !x.hidden).length }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [rev]);

  useEffect(() => {
    const appId = st.nowPlaying;
    if (!appId) return;
    let live = true;
    loadGames()
      .then((g) => {
        const name = g.find((x) => x.appId === appId)?.name;
        if (live && name) setNamed({ appId, name });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [st.nowPlaying, rev]);
  const playing = named && named.appId === st.nowPlaying ? named.name : null;

  // Alt+F4 ve görev çubuğundan kapatma da sorar. Dinleyici varken pencereyi Tauri kendisi kapatmaz.
  // Kayıt sürerken pencere kapanmaz: yarım kalmasın.
  const askClose = edit === "clean" ? undefined : () => { if (edit === "dirty") setLeaving("close"); };
  useEffect(() => {
    if (!askClose) return;
    const off = getCurrentWindow().onCloseRequested((e) => {
      e.preventDefault();
      askClose();
    });
    return () => {
      off.then((f) => f());
    };
  }, [edit]); // eslint-disable-line react-hooks/exhaustive-deps

  // Kayıt sürerken menü bekler; kaydedilmemiş değişiklik varsa önce sorulur.
  const leaveTo = (to: Screen) => {
    if (edit === "saving") return;
    if (edit === "dirty") setLeaving(to);
    else nav.go(to);
  };

  const s = nav.screen;
  // Kaydırınca üst şerit kararır; yazılar altından geçen içerikle karışmaz.
  const main = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => setScrolled((main.current?.scrollTop ?? 0) > 24), [s]);

  return (
    <div className={`app ${scrolled ? "scrolled" : ""} ${s.name === "room" ? "in-room" : ""}`}>
      <TitleBar status={st} playing={playing} onClose={askClose} />
      <nav className="side" aria-label={t("Menü")}>
        {MENU.map((m) => (
          <button key={m.key} className="nv" aria-current={section(s) === m.key ? "page" : undefined} disabled={edit === "saving"} onClick={() => leaveTo({ name: m.key })}>
            {t(m.label)}
          </button>
        ))}
        <div className="sync">
          {t("Son eşitleme")}: {st.lastSync ? timeAgo(new Date(st.lastSync * 1000).toISOString()) : "—"}
          {counts && (
            <>
              <br />
              <span>{t("{n} başarım", { n: counts.achievements })} ·</span> <span>{t("{n} oyun", { n: counts.games })}</span>
            </>
          )}
        </div>
      </nav>
      <main className="main" key={screenKey(s)} ref={main} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}>
        <RevContext.Provider value={rev}>
          {s.name === "profile" && <ProfileScreen nav={nav} />}
          {s.name === "games" && <GamesScreen nav={nav} />}
          {s.name === "game" && <GameScreen nav={nav} gameId={s.gameId} />}
          {s.name === "room" && <TrophyRoom nav={nav} />}
          {s.name === "edit" && <EditScreen nav={nav} onState={setEdit} />}
          {s.name === "settings" && <SettingsScreen nav={nav} />}
        </RevContext.Provider>
      </main>
      {leaving && (
        <Modal label={t("Kaydedilmemiş değişiklikler")} className="confirm" onClose={() => setLeaving(null)}>
          <h2 className="wide">{t("Değişikliklerin kaydedilmedi")}</h2>
          <p className="t2">{t("Şimdi çıkarsan profilinde yaptığın değişiklikler kaybolur.")}</p>
          <div className="actions">
            <button className="btn" onClick={() => { setLeaving(null); if (leaving === "close") getCurrentWindow().destroy(); else nav.go(leaving); }}>{t("Kaydetmeden çık")}</button>
            <button className="btn accent" autoFocus onClick={() => setLeaving(null)}>{t("Düzenlemeye dön")}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
