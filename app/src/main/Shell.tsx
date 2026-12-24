import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useNav, type Screen } from "./nav";
import type { Status } from "./Setup";
import { loadGames, loadProfile, invalidate } from "./store";
import { fmtInt, timeAgoTr } from "./format";
import { RevContext } from "./rev";
import { Modal } from "./ui/Modal";
import { TitleBar } from "./ui/TitleBar";
import { ProfileScreen } from "./profile/ProfileScreen";
import { GamesScreen } from "./games/GamesScreen";
import { GameScreen } from "./games/GameScreen";
import { EditScreen, type EditState } from "./edit/EditScreen";
import { SettingsScreen } from "./settings/SettingsScreen";
import "./shell.css";

const ICONS = {
  profile: <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6" /></svg>,
  games: <svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="3" /><path d="M8 12h3M9.5 10.5v3M15 11h.01M17 13h.01" /></svg>,
  settings: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>,
};

const MENU: { key: "profile" | "games" | "settings"; label: string }[] = [
  { key: "profile", label: "Profilim" },
  { key: "games", label: "Oyunlar" },
  { key: "settings", label: "Ayarlar" },
];

const section = (s: Screen) => (s.name === "game" ? "games" : s.name === "edit" ? "profile" : s.name);

export function Shell(props: { status: Status }) {
  const nav = useNav();
  const st = props.status;
  const [counts, setCounts] = useState<{ achievements: number; games: number } | null>(null);
  const [named, setNamed] = useState<{ appId: number; name: string } | null>(null);
  const [leaving, setLeaving] = useState<Screen | null>(null);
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
      .then(([p, g]) => live && setCounts({ achievements: p.achievementCount, games: g.length }))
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

  // Kayıt sürerken menü bekler; kaydedilmemiş değişiklik varsa önce sorulur.
  const leaveTo = (to: Screen) => {
    if (edit === "saving") return;
    if (edit === "dirty") setLeaving(to);
    else nav.go(to);
  };

  const s = nav.screen;
  return (
    <div className="app">
      <TitleBar status={st} playing={playing} />
      <div className="body">
        <nav className="side">
          {MENU.map((m) => (
            <button key={m.key} className={`nv ${section(s) === m.key ? "on" : ""}`} disabled={edit === "saving"} onClick={() => leaveTo({ name: m.key })}>
              {ICONS[m.key]}
              {m.label}
            </button>
          ))}
          <div className="sync">
            Son eşitleme: {st.lastSync ? timeAgoTr(new Date(st.lastSync * 1000).toISOString()) : "—"}
            {counts && (
              <>
                <br />
                {fmtInt(counts.achievements)} başarım · {fmtInt(counts.games)} oyun
              </>
            )}
          </div>
        </nav>
        <main className="main" key={JSON.stringify(s)}>
          <RevContext.Provider value={rev}>
            {s.name === "profile" && <ProfileScreen nav={nav} />}
            {s.name === "games" && <GamesScreen nav={nav} />}
            {s.name === "game" && <GameScreen nav={nav} gameId={s.gameId} />}
            {s.name === "edit" && <EditScreen nav={nav} onState={setEdit} />}
            {s.name === "settings" && <SettingsScreen nav={nav} />}
          </RevContext.Provider>
        </main>
      </div>
      {leaving && (
        <Modal label="Kaydedilmemiş değişiklikler" className="confirm" onClose={() => setLeaving(null)}>
          <h2 className="serif">Değişikliklerin kaydedilmedi</h2>
          <p className="t2">Şimdi çıkarsan profilinde yaptığın değişiklikler kaybolur.</p>
          <div className="actions">
            <button className="btn" onClick={() => { setLeaving(null); nav.go(leaving); }}>Kaydetmeden çık</button>
            <button className="btn accent" autoFocus onClick={() => setLeaving(null)}>Düzenlemeye dön</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
