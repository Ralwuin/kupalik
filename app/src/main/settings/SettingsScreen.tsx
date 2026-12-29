import { k, LANGS, setLang, t } from "../../i18n";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { api, errorText, type AppInfo, type SettingsView, type UpdateState } from "../api";
import type { Nav } from "../nav";
import { fmtWhole } from "../format";
import { loadProfile } from "../store";
import { useLoad } from "../useLoad";
import { Modal } from "../ui/Modal";
import { ErrorState, Loading } from "../ui/States";
import "./settings.css";

const UPDATE_TEXT: Record<UpdateState, string> = {
  checking: k("Denetleniyor…"),
  upToDate: k("Güncel"),
  downloading: k("Yeni sürüm indiriliyor"),
  readyAfterGame: k("Oyunu kapatınca kurulacak"),
  failed: k("Güncelleme denetlenemedi"),
  disabled: k("Geliştirici sürümü — güncelleme kapalı"),
};

// Kayıtlar sırayla gider. Sıra ekranlar arasında ortaktır: ekran yeniden açılınca ayarlar önceki kayıt bitmeden okunmaz.
let queue: Promise<unknown> = Promise.resolve();

export function SettingsScreen(_props: { nav: Nav }) {
  const { data, error, reload, setData } = useLoad(() => queue.then(() => Promise.all([api.settings(), api.appInfo()])));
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
  const [unsent, setUnsent] = useState<number | null>(null); // null: sayı henüz gelmedi
  const asked = useRef(0);
  const [volume, setVolume] = useState(Math.round(s.volume * 100));
  const volTimer = useRef<number | undefined>(undefined);
  const wanted = useRef({ volume: s.volume });

  const alive = useRef(true); // ekrandan çıkıldıysa örnek ses çalmaz
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (volTimer.current !== undefined) saveVolume(); // sürgü bırakılır bırakılmaz çıkıldı
    };
  }, []);

  // Değişiklik ekranda anında görünür ve sırayla kaydedilir. Başarısız kayıt yalnızca kendi alanını geri alır.
  const shown = useRef(s);
  const saved = useRef(s);
  const last = useRef<Partial<Record<keyof SettingsView, object>>>({}); // her alanın en son istenen değişikliği
  const show = (patch: Partial<SettingsView>) => {
    shown.current = { ...shown.current, ...patch };
    setLang(shown.current.language);
    onChange(shown.current);
  };
  const commit = async (patch: Partial<SettingsView>): Promise<boolean> => {
    try {
      await api.setSettings({ ...saved.current, ...patch });
      saved.current = { ...saved.current, ...patch };
      return true;
    } catch (e) {
      const mine = (Object.keys(patch) as (keyof SettingsView)[]).filter((k) => last.current[k] === patch);
      show(Object.fromEntries(mine.map((k) => [k, saved.current[k]])));
      // Sürgü o sırada yeniden oynatıldıysa yerinde kalır; yeni değer birazdan kaydedilecek.
      if (mine.includes("volume") && volTimer.current === undefined) setVolume(Math.round(saved.current.volume * 100));
      setErr(errorText(e));
      return false;
    }
  };
  const save = (patch: Partial<SettingsView>) => {
    show(patch);
    for (const key of Object.keys(patch) as (keyof SettingsView)[]) last.current[key] = patch;
    setErr(null);
    const done = queue.then(() => commit(patch));
    queue = done;
    return done;
  };

  const onVolume = (v: number) => {
    setVolume(v);
    wanted.current = { volume: v / 100 };
    window.clearTimeout(volTimer.current);
    volTimer.current = window.setTimeout(saveVolume, 300);
  };
  const saveVolume = () => {
    window.clearTimeout(volTimer.current);
    volTimer.current = undefined;
    const mine = wanted.current;
    save(mine).then((ok) => {
      // Örnek ses yalnızca sürgünün son yeri için çalar.
      if (ok && mine === wanted.current && shown.current.sound && shown.current.notifications && alive.current) api.previewSound("gold").catch(() => {});
    });
  };

  const askSignOut = () => {
    const mine = ++asked.current;
    const answer = (n: number) => mine === asked.current && setUnsent(n);
    setUnsent(null);
    setConfirm(true);
    api.unsentCount().then(answer, () => answer(0));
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
      <h1 className="wide">{t("Ayarlar")}</h1>
      {err && <p className="err" role="alert">{err}</p>}

      <section className="group">
        <h2 className="h3">{t("Genel")}</h2>
        <div>
          <Row title={t("Windows ile başlat")} hint={t("Bilgisayar açılınca Kupalık tepside sessizce başlar; başarımları kaçırmazsın.")}>
            <Switch label={t("Windows ile başlat")} on={s.autostart} onToggle={() => save({ autostart: !s.autostart })} />
          </Row>
          <Row title={t("Dil")} hint={t("Başarım adları ve açıklamaları da oyunun Steam'deki kendi metinleriyle bu dilde gelir.")}>
            <div className="langs" role="group" aria-label={t("Dil")}>
              {LANGS.map((l) => <button key={l.key} lang={l.key} className="pickable" aria-pressed={s.language === l.key} onClick={() => save({ language: l.key })}>{l.name}</button>)}
            </div>
          </Row>
        </div>
      </section>

      <section className="group">
        <h2 className="h3">{t("Bildirimler")}</h2>
        <div>
          <Row title={t("Başarım bildirimleri")} hint={t("Başarım açtığın an ekranın sağ üstünde küçük bir kutucuk.")}>
            <Switch label={t("Başarım bildirimleri")} on={s.notifications} onToggle={() => save({ notifications: !s.notifications })} />
          </Row>
          <Row title={t("Ses")} hint={t("Kupa seviyesine göre kısa bir ses.")}>
            <Switch label={t("Ses")} on={s.sound} disabled={!s.notifications} onToggle={() => save({ sound: !s.sound })} />
          </Row>
          <Row title={t("Ses seviyesi")}>
            <div className="vol">
              <input type="range" min={0} max={100} step={1} value={volume} style={{ "--v": `${volume}%` } as CSSProperties} disabled={!s.notifications || !s.sound} aria-label={t("Ses seviyesi")} onChange={(e) => onVolume(Number(e.target.value))} />
              <span>{fmtWhole(volume)}</span>
            </div>
          </Row>
        </div>
      </section>

      <section className="group">
        <h2 className="h3">{t("Hesap")}</h2>
        <div>
          <Row title={name ? `Steam: ${name}` : t("Steam hesabı")} hint={t("Bu bilgisayarda bağlı Steam hesabın.")}>
            <button className="btn" onClick={askSignOut}>{t("Çıkış yap")}</button>
          </Row>
        </div>
      </section>

      <section className="group">
        <h2 className="h3">{t("Hakkında")}</h2>
        <div>
          <Row title={`Kupalık ${info.version}`} hint={t(UPDATE_TEXT[info.update])}>
            <span />
          </Row>
          {/* CC BY 4.0 bu bilgilerin görünmesini ister. */}
          <Row title={t("Kupa odasındaki modeller")} hint={t("Kedi: Somali Cat Animated, DreamNoms. Muhabbet kuşu: Parakeet, 69.ash.lucas.69; kanatları: Parakeet bird, FAKlR. Üçü de Sketchfab’den, CC BY 4.0 lisansıyla, değiştirilerek kullanıldı.")}>
            <span />
          </Row>
        </div>
      </section>

      {confirm && (
        <Modal label={t("Çıkış yap")} className="confirm" onClose={() => !leaving && setConfirm(false)}>
            <h2 className="wide">{t("Çıkış yap")}</h2>
            <p className="t2">{t("Çıkış yaparsan bu bilgisayarda başarımların yakalanmaz. Emin misin?")}</p>
            {!!unsent && <p className="warn" role="status">{t("{n} başarım henüz gönderilmedi. Çıkarken bir kez daha denenir; olmazsa yeniden giriş yaptığında Steam’den alınır.", { n: unsent })}</p>}
            <div className="actions">
              <button className="btn" onClick={() => setConfirm(false)} disabled={leaving} autoFocus>{t("Vazgeç")}</button>
              <button className="btn accent" onClick={signOut} disabled={leaving || unsent == null}>{leaving ? t("Çıkış yapılıyor…") : t("Evet, çıkış yap")}</button>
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
