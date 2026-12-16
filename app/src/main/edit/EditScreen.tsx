import { useRef, useState } from "react";
import { api, errorText, type AchCard, type MediaKind, type ProfileView } from "../api";
import type { Nav } from "../nav";
import { invalidate, loadProfile } from "../store";
import { useLoad } from "../useLoad";
import { fmtPercent } from "../format";
import { Img } from "../ui/Img";
import { ErrorState, Loading, tierColor } from "../ui/States";
import { Cropper } from "./Cropper";
import { openImage } from "./image";
import { cardKey, SHOWCASE_MAX, ShowcasePicker } from "./ShowcasePicker";
import "./edit.css";

const BIO_MAX = 160;
type Media = { kind: "keep" } | { kind: "set"; bytes: Uint8Array; url: string } | { kind: "remove" };

export function EditScreen({ nav }: { nav: Nav }) {
  const { data, error, reload } = useLoad(() => loadProfile());
  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  return <EditForm p={data} nav={nav} />;
}

function EditForm({ p, nav }: { p: ProfileView; nav: Nav }) {
  const [bio, setBio] = useState(p.bio ?? "");
  const [showcase, setShowcase] = useState<AchCard[]>(p.showcase);
  const [media, setMedia] = useState<Record<MediaKind, Media>>({ cover: { kind: "keep" }, avatar: { kind: "keep" } });
  const [crop, setCrop] = useState<{ kind: MediaKind; img: HTMLImageElement; src: string } | null>(null);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const files = { cover: useRef<HTMLInputElement>(null), avatar: useRef<HTMLInputElement>(null) };

  const shown = (kind: MediaKind) => {
    const m = media[kind];
    if (m.kind === "set") return m.url;
    if (m.kind === "remove") return null;
    return kind === "cover" ? p.coverUrl : p.avatarUrl;
  };

  const pick = (kind: MediaKind, file: File | undefined) => {
    if (!file) return;
    setErr(null);
    openImage(file, kind).then(({ img, url }) => setCrop({ kind, img, src: url })).catch((e) => setErr(errorText(e)));
  };

  const toggle = (a: AchCard) =>
    setShowcase((s) => (s.some((x) => cardKey(x) === cardKey(a)) ? s.filter((x) => cardKey(x) !== cardKey(a)) : s.length >= SHOWCASE_MAX ? s : [...s, a]));

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      for (const kind of ["cover", "avatar"] as MediaKind[]) {
        const m = media[kind];
        if (m.kind === "set") await api.uploadMedia(kind, m.bytes);
        if (m.kind === "remove") await api.removeMedia(kind);
      }
      await api.saveProfile({ bio, showcase: showcase.map((a) => ({ gameId: a.gameId, apiName: a.apiName })), showInLeaderboard: null });
      invalidate();
      nav.go({ name: "profile" });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const cover = shown("cover");
  const avatar = shown("avatar");
  return (
    <div className="edit-screen">
      <div className={`cover ${cover ? "" : "none"}`}>
        {cover && <Img src={cover} className="cv" />}
        <div className="cover-tools">
          <button className="btn glass" onClick={() => files.cover.current?.click()}>{cover ? "Kapağı değiştir" : "Kapak yükle"}</button>
          {cover && <button className="btn glass" onClick={() => setMedia((m) => ({ ...m, cover: { kind: "remove" } }))}>Kaldır</button>}
        </div>
      </div>
      <div className="pad edit-body">
        <div className="av-row">
          <Img className="av" src={avatar} fallback={p.personaName.slice(0, 1).toLocaleUpperCase("tr")} />
          <div className="av-tools">
            <h1 className="serif">{p.personaName}</h1>
            <div className="row-btns">
              <button className="btn" onClick={() => files.avatar.current?.click()}>{avatar ? "Fotoğrafı değiştir" : "Fotoğraf yükle"}</button>
              {media.avatar.kind !== "remove" && (p.avatarUrl || media.avatar.kind === "set") && (
                <button className="btn" onClick={() => setMedia((m) => ({ ...m, avatar: { kind: "remove" } }))}>Steam fotoğrafına dön</button>
              )}
            </div>
            <p className="t3 hint">JPEG, PNG ya da WebP · en fazla 5 MB · kapak en az 1200×400</p>
          </div>
        </div>

        <label className="field">
          <span className="lbl">Tanıtım</span>
          <textarea aria-label="Tanıtım" rows={3} value={bio} placeholder="Kendinden kısaca bahset" onChange={(e) => setBio(e.target.value.slice(0, BIO_MAX))} />
          <span className={`count mono ${bio.length >= BIO_MAX ? "max" : ""}`}>{bio.length} / {BIO_MAX}</span>
        </label>

        <div className="field">
          <span className="lbl">Vitrin <span className="t3">· profilinde öne çıkan en fazla 4 başarım</span></span>
          <div className="slots">
            {Array.from({ length: SHOWCASE_MAX }, (_, i) => {
              const a = showcase[i];
              if (a) {
                return (
                  <div className="slot" key={cardKey(a)}>
                    <Img src={a.iconUrl} className="sic" style={{ boxShadow: `0 0 0 1.5px ${tierColor[a.tier]}` }} />
                    <b>{a.name}</b>
                    <span style={{ color: tierColor[a.tier] }}>{fmtPercent(a.percent)}</span>
                    <button className="x" aria-label={`${a.name} vitrinden çıkar`} onClick={() => toggle(a)}>×</button>
                  </div>
                );
              }
              return i === showcase.length ? (
                <button className="slot add" key={`e${i}`} aria-label="Vitrine başarım ekle" onClick={() => setPicker(true)}>+<span>Ekle</span></button>
              ) : (
                <div className="slot empty" key={`e${i}`} />
              );
            })}
          </div>
        </div>

        {err && <p className="err" role="alert">{err}</p>}
        <div className="actions">
          <button className="btn" onClick={() => nav.back()} disabled={busy}>Vazgeç</button>
          <button className="btn accent" onClick={save} disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
        </div>
      </div>

      <input ref={files.cover} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { pick("cover", e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={files.avatar} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { pick("avatar", e.target.files?.[0]); e.target.value = ""; }} />

      {crop && (
        <Cropper
          kind={crop.kind}
          img={crop.img}
          src={crop.src}
          onCancel={() => { URL.revokeObjectURL(crop.src); setCrop(null); }}
          onDone={(bytes) => {
            const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: "image/webp" }));
            URL.revokeObjectURL(crop.src);
            setMedia((m) => ({ ...m, [crop.kind]: { kind: "set", bytes, url } }));
            setCrop(null);
          }}
        />
      )}
      {picker && <ShowcasePicker selected={showcase} onToggle={toggle} onClose={() => setPicker(false)} />}
    </div>
  );
}
