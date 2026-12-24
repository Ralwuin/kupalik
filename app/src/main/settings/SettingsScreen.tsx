import { useEffect, useRef, useState } from "react";
import { api, errorText, type AppInfo, type SettingsView, type UpdateState } from "../api";
import type { Nav } from "../nav";
import { loadProfile } from "../store";
import { useLoad } from "../useLoad";
import { Modal } from "../ui/Modal";
import { ErrorState, Loading } from "../ui/States";
import "./settings.css";

const UPDATE_TEXT: Record<UpdateState, string> = {
  checking: "Denetleniyor…",
  upToDate: "Güncel",
  downloading: "Yeni sürüm indiriliyor",
  readyAfterGame: "Oyunu kapatınca kurulacak",
  failed: "Güncelleme denetlenemedi",
  disabled: "Geliştirici sürümü — güncelleme kapalı",
};

export function SettingsScreen(_props: { nav: Nav }) {
  const { data, error, reload, setData } = useLoad(() => Promise.all([api.settings(), api.appInfo()]));
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    loadProfile().then((p) => setName(p.personaName)).catch(() => {});
  }, []);
  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  return <SettingsForm s={data[0]} info={data[1]} name={name} onChange={(s) => setData([s, data[1]])} />;
}

function SettingsForm({ s, info, name, onChange }: { s: SettingsView; info: AppInfo; name: string | null; onChange: (s: SettingsView) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [volume, setVolume] = useState(Math.round(s.volume * 100));
  const volTimer = useRef<number | undefined>(undefined);

  // Değişiklik ekranda anında görünür ve sırayla kaydedilir. Başarısız kayıt yalnızca kendi alanını geri alır.
  const shown = useRef(s);
  const saved = useRef(s);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const show = (patch: Partial<SettingsView>) => {
    shown.current = { ...shown.current, ...patch };
    onChange(shown.current);
  };
  const commit = async (patch: Partial<SettingsView>, send: (next: SettingsView) => Promise<void>): Promise<boolean> => {
    try {
      await send({ ...saved.current, ...patch });
      saved.current = { ...saved.current, ...patch };
      return true;
    } catch (e) {
      const mine = (Object.keys(patch) as (keyof SettingsView)[]).filter((k) => shown.current[k] === patch[k]);
      show(Object.fromEntries(mine.map((k) => [k, saved.current[k]])));
      // Sürgü o sırada yeniden oynatıldıysa yerinde kalır; yeni değer birazdan kaydedilecek.
      if (mine.includes("volume") && volTimer.current === undefined) setVolume(Math.round(saved.current.volume * 100));
      setErr(errorText(e));
      return false;
    }
  };
  const save = (patch: Partial<SettingsView>) => {
    show(patch);
    setErr(null);
    const done = queue.current.then(() => commit(patch, api.setSettings));
    queue.current = done;
    return done;
  };

  const setHidden = (hidden: boolean) => {
    const patch = { showInLeaderboard: !hidden };
    show(patch);
    setErr(null);
    queue.current = queue.current.then(() => commit(patch, () => api.setLeaderboardVisible(!hidden)));
  };

  const onVolume = (v: number) => {
    setVolume(v);
    window.clearTimeout(volTimer.current);
    volTimer.current = window.setTimeout(() => {
      volTimer.current = undefined;
      save({ volume: v / 100 }).then((ok) => {
        if (ok) api.previewSound("gold").catch(() => {});
      });
    }, 300);
  };

  const signOut = async () => {
    setLeaving(true);
    try {
      await api.signOut();
    } catch (e) {
      setErr(errorText(e));
      setLeaving(false);
    }
  };

  return (
    <div className="settings pad">
      <h1 className="serif">Ayarlar</h1>
      {err && <p className="err" role="alert">{err}</p>}

      <section className="group">
        <h2>Genel</h2>
        <Row title="Windows ile başlat" hint="Bilgisayar açılınca Kupalık tepside sessizce başlar; başarımları kaçırmazsın.">
          <Switch label="Windows ile başlat" on={s.autostart} onToggle={() => save({ autostart: !s.autostart })} />
        </Row>
      </section>

      <section className="group">
        <h2>Bildirimler</h2>
        <Row title="Başarım bildirimleri" hint="Başarım açtığın an ekranın altında küçük bir kutucuk.">
          <Switch label="Başarım bildirimleri" on={s.notifications} onToggle={() => save({ notifications: !s.notifications })} />
        </Row>
        <Row title="Ses" hint="Kupa seviyesine göre kısa bir ses.">
          <Switch label="Ses" on={s.sound} disabled={!s.notifications} onToggle={() => save({ sound: !s.sound })} />
        </Row>
        <Row title="Ses seviyesi">
          <div className="vol">
            <input type="range" min={0} max={100} step={1} value={volume} disabled={!s.notifications || !s.sound} aria-label="Ses seviyesi" onChange={(e) => onVolume(Number(e.target.value))} />
            <span className="mono">%{volume}</span>
          </div>
        </Row>
      </section>

      <section className="group">
        <h2>Gizlilik</h2>
        <Row title="Sıralamada görünme" hint="Açıkken sitedeki genel sıralamada yer almazsın. Profilin yine herkese açık kalır.">
          <Switch label="Sıralamada görünme" on={s.showInLeaderboard === false} disabled={s.showInLeaderboard == null} onToggle={() => setHidden(s.showInLeaderboard !== false)} />
        </Row>
      </section>

      <section className="group">
        <h2>Hesap</h2>
        <Row title={name ? `Steam: ${name}` : "Steam hesabı"} hint="Bu bilgisayarda bağlı Steam hesabın.">
          <button className="btn" onClick={() => setConfirm(true)}>Çıkış yap</button>
        </Row>
      </section>

      <section className="group">
        <h2>Hakkında</h2>
        <Row title={`Kupalık ${info.version}`} hint={UPDATE_TEXT[info.update]}>
          <span />
        </Row>
      </section>

      {confirm && (
        <Modal label="Çıkış yap" className="confirm" onClose={() => !leaving && setConfirm(false)}>
            <h2 className="serif">Çıkış yap</h2>
            <p className="t2">Çıkış yaparsan bu bilgisayarda başarımların yakalanmaz. Emin misin?</p>
            <div className="actions">
              <button className="btn" onClick={() => setConfirm(false)} disabled={leaving}>Vazgeç</button>
              <button className="btn accent" onClick={signOut} disabled={leaving} autoFocus>{leaving ? "Çıkış yapılıyor…" : "Evet, çıkış yap"}</button>
            </div>
        </Modal>
      )}
    </div>
  );
}

function Row(props: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="srow">
      <div>
        <div className="stitle">{props.title}</div>
        {props.hint && <div className="shint">{props.hint}</div>}
      </div>
      <div className="sctl">{props.children}</div>
    </div>
  );
}

function Switch(props: { label: string; on: boolean; disabled?: boolean; onToggle: () => void }) {
  return (
    <button role="switch" aria-checked={props.on} aria-label={props.label} className={`switch ${props.on ? "on" : ""}`} disabled={props.disabled} onClick={props.onToggle}>
      <i />
    </button>
  );
}
