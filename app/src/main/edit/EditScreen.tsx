import { locale, t } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import { api, errorText, type AchCard, type GameCard, type MediaKind, type ProfileView, type SectionType } from "../api";
import { SECTION_INFO, SECTION_TYPES } from "../sections";
import type { Nav } from "../nav";
import { invalidate, loadProfile } from "../store";
import { useLoad } from "../useLoad";
import { MedalIcon } from "../../medal/Medal";
import { fmtPercent } from "../format";
import { chosenShelf, SHELF } from "../profile/shelf";
import { GameCover } from "../ui/GameCover";
import { Img } from "../ui/Img";
import { LitArt } from "../ui/LitArt";
import { steamAlternates } from "../ui/steamImg";
import { ErrorState, Loading, tierName } from "../ui/States";
import { Cropper } from "./Cropper";
import { openImage } from "./image";
import { useBlobUrl } from "./useBlobUrl";
import { cardKey, SHOWCASE_MAX, ShowcasePicker } from "./ShowcasePicker";
import { ShelfPicker } from "./ShelfPicker";
import "../profile/profile.css";
import "./edit.css";

/** Kullanıcının kendi yüklediği görsel mi (Steam fotoğrafı değil)? */
const isOwnMedia = (url: string | null) => !!url && url.includes("/storage/v1/object/public/profile-media/");

const BIO_MAX = 160;
/** `saved`: sunucuya işlendi; sonraki adım başarısız olup yeniden kaydedilirse bir daha gönderilmez. */
type Media = { kind: "keep"; saved?: boolean } | { kind: "set"; bytes: Uint8Array; url: string; saved?: boolean } | { kind: "remove"; saved?: boolean };
const KINDS: MediaKind[] = ["cover", "avatar"];
const keys = (list: AchCard[]) => list.map(cardKey).join("|");

/** Düzenleme durumu: menüden çıkarken kaydedilmemiş değişiklik sorulur, kayıt sürerken beklenir. */
export type EditState = "clean" | "dirty" | "saving";
type OnState = (s: EditState) => void;

export function EditScreen({ nav, onState }: { nav: Nav; onState?: OnState }) {
  const { data, error, reload } = useLoad(() => loadProfile());
  if (error) return <ErrorState message={error} onRetry={() => reload()} />;
  if (!data) return <Loading />;
  return <EditForm p={data} nav={nav} onState={onState} />;
}

function EditForm({ p, nav, onState }: { p: ProfileView; nav: Nav; onState?: OnState }) {
  const [bio, setBio] = useState(p.bio ?? "");
  const bioLen = [...bio].length; // emoji tek karakter sayılır (sunucudaki sınır da böyle)
  const [showcase, setShowcase] = useState<AchCard[]>(p.showcase);
  const [sections, setSections] = useState<SectionType[]>(p.sections);
  const [adding, setAdding] = useState(false);
  const addWrap = useRef<HTMLDivElement>(null);
  // "Vitrin ekle" menüsü dışarı tıklayınca ya da Esc ile kapanır.
  useEffect(() => {
    if (!adding) return;
    const onDown = (e: PointerEvent) => {
      if (!addWrap.current?.contains(e.target as Node)) setAdding(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAdding(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [adding]);
  const move = (i: number, d: -1 | 1) =>
    setSections((s) => {
      const j = i + d;
      if (j < 0 || j >= s.length) return s;
      const n = [...s];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  const [media, setMedia] = useState<Record<MediaKind, Media>>({ cover: { kind: "keep" }, avatar: { kind: "keep" } });
  useBlobUrl(media.cover.kind === "set" ? media.cover.url : null);
  useBlobUrl(media.avatar.kind === "set" ? media.avatar.url : null);
  const [crop, setCrop] = useState<{ kind: MediaKind; img: HTMLImageElement; src: string } | null>(null);
  const [picker, setPicker] = useState(false);
  const [shelf, setShelf] = useState<GameCard[]>(() => chosenShelf(p));
  const [shelfPicker, setShelfPicker] = useState(false);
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

  const toggleShelf = (g: GameCard) =>
    setShelf((s) => (s.some((x) => x.gameId === g.gameId) ? s.filter((x) => x.gameId !== g.gameId) : s.length >= SHELF ? s : [...s, g]));
  const shelfIds = shelf.map((g) => g.gameId);
  const shelfChanged = shelfIds.join() !== chosenShelf(p).map((g) => g.gameId).join();

  const sectionsChanged = sections.join() !== p.sections.join();
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      for (const kind of KINDS) {
        const m = media[kind];
        if (m.kind === "keep" || m.saved) continue;
        if (m.kind === "set") await api.uploadMedia(kind, m.bytes);
        else await api.removeMedia(kind);
        invalidate();
        setMedia((all) => ({ ...all, [kind]: { ...m, saved: true } }));
        if (!open.current) return; // oturum düştü: kalan adımlar başka bir oturumla gönderilmesin
      }
      await api.saveProfile({ bio, showcase: showcase.map((a) => ({ gameId: a.gameId, apiName: a.apiName })), showInLeaderboard: null,
        // Dokunulmadıysa gönderilmez: bu arada eklenen kart vitrininin üstüne eski liste yazılmasın.
        sections: sectionsChanged ? [...sections, ...(p.newerSections ?? [])] : undefined,
        shelf: shelfChanged ? shelfIds : undefined });
      invalidate();
      if (open.current) nav.go({ name: "profile" });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const dirty =
    bio !== (p.bio ?? "") || keys(showcase) !== keys(p.showcase) || sectionsChanged || shelfChanged || KINDS.some((k) => media[k].kind !== "keep" && !media[k].saved);
  const state: EditState = busy ? "saving" : dirty ? "dirty" : "clean";
  useEffect(() => onState?.(state), [state, onState]);
  // Ekrandan çıkıldıysa geç biten kayıt kullanıcıyı başka ekrandan profile çekmez.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      onState?.("clean");
    };
  }, [onState]);

  const cover = shown("cover");
  const avatar = shown("avatar");
  return (
    <fieldset className="edit-screen" disabled={busy}>
      <header className={`scene ehead ${cover ? "" : "bare"}`}>
        {cover && <div className="curtain"><LitArt key={cover} src={steamAlternates(cover)} name="" lit={100} /></div>}
        <div className="cover-tools">
          <button className="btn" onClick={() => files.cover.current?.click()}>{cover ? t("Kapağı değiştir") : t("Kapak yükle")}</button>
          {cover && <button className="btn" onClick={() => setMedia((m) => ({ ...m, cover: { kind: "remove" } }))}>{t("Kaldır")}</button>}
        </div>
        <div className="av-row">
          <Img className="av" src={avatar} fallback={p.personaName.slice(0, 1).toLocaleUpperCase(locale())} />
          <div>
            <h1 className="wide">{p.personaName}</h1>
            <div className="row-btns">
              <button className="btn" onClick={() => files.avatar.current?.click()}>{avatar ? t("Fotoğrafı değiştir") : t("Fotoğraf yükle")}</button>
              {media.avatar.kind !== "remove" && (isOwnMedia(p.avatarUrl) || media.avatar.kind === "set") && (
                <button className="btn" onClick={() => setMedia((m) => ({ ...m, avatar: { kind: "remove" } }))}>{t("Steam fotoğrafına dön")}</button>
              )}
            </div>
          </div>
        </div>
      </header>
      <div className="under edit-body">
        <p className="t3 hint">{t("Görseller JPEG, PNG ya da WebP olabilir; en fazla 5 MB. Kapak en az 1200×400.")}</p>

        <label className="field">
          <span className="lbl">{t("Tanıtım")}</span>
          <textarea aria-label={t("Tanıtım")} rows={3} value={bio} placeholder={t("Kendinden kısaca bahset")} onChange={(e) => setBio([...e.target.value].slice(0, BIO_MAX).join(""))} />
          <span className={`count ${bioLen >= BIO_MAX ? "max" : ""}`}>{bioLen} / {BIO_MAX}</span>
        </label>

        <div className="field">
          <span className="lbl">{t("Vitrinler")}</span>
          <p className="t3 sect-note">{t("Eklediklerin profilinde bu sırayla, oyunlarının üstünde görünür.")}</p>
          {sections.length === 0 && <p className="t3 sect-none">{t("Henüz vitrin eklemedin.")}</p>}
          <div className="sect-list">
            {sections.map((s, i) => (
              <div className="sect-row" key={s}>
                <div className="sect-head">
                  <div>
                    <b>{t(SECTION_INFO[s].title)}</b>
                    <span className="t3">{t(SECTION_INFO[s].hint)}</span>
                  </div>
                  <div className="sect-tools">
                    <button className="icon-btn" aria-label={t("{name} yukarı taşı", { name: t(SECTION_INFO[s].title) })} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                    <button className="icon-btn" aria-label={t("{name} aşağı taşı", { name: t(SECTION_INFO[s].title) })} disabled={i === sections.length - 1} onClick={() => move(i, 1)}>↓</button>
                    <button className="icon-btn" aria-label={t("{name} vitrinini kaldır", { name: t(SECTION_INFO[s].title) })} onClick={() => setSections((x) => x.filter((y) => y !== s))}>×</button>
                  </div>
                </div>
                {s === "featured" && (
                <div className="slots">
                  {Array.from({ length: SHOWCASE_MAX }, (_, i) => {
                    const a = showcase[i];
                    if (a) {
                      return (
                        <div className="slot" key={cardKey(a)}>
                          <Img src={a.iconUrl} className="vic" />
                          <span className="vpct wide"><MedalIcon kind={a.tier} size={18} label={tierName(a.tier)} />{fmtPercent(a.percent)}</span>
                          <b>{a.name}</b>
                          <button className="x" aria-label={t("{name} vitrinden çıkar", { name: a.name })} onClick={() => toggle(a)}>×</button>
                        </div>
                      );
                    }
                    return i === showcase.length ? (
                      <button className="slot add" key={`e${i}`} aria-label={t("Vitrine başarım ekle")} onClick={() => setPicker(true)}>+<span>{t("Ekle")}</span></button>
                    ) : (
                      <div className="slot empty" key={`e${i}`} />
                    );
                  })}
                </div>
                )}
                {s === "platinums" && p.platinums.length > 0 && (
                  <>
                    {shelf.length === 0 && <p className="t3 shelf-note">{t("Oyun seçmedin; en son platinlerin görünüyor.")}</p>}
                    <div className="slots five">
                      {Array.from({ length: SHELF }, (_, i) => {
                        const g = shelf[i];
                        if (g) {
                          return (
                            <div className="slot" key={g.gameId} title={g.name}>
                              <GameCover appId={g.appId} name={g.name} headerUrl={g.headerUrl} />
                              <button className="x" aria-label={t("{name} raftan çıkar", { name: g.name })} onClick={() => toggleShelf(g)}>×</button>
                            </div>
                          );
                        }
                        return i === shelf.length ? (
                          <button className="slot add" key={`e${i}`} aria-label={t("Rafa oyun ekle")} onClick={() => setShelfPicker(true)}>+<span>{t("Ekle")}</span></button>
                        ) : (
                          <div className="slot empty" key={`e${i}`} />
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          {sections.length < SECTION_TYPES.length && (
            <div className="add-wrap" ref={addWrap}>
              <button className="btn" aria-haspopup="menu" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>{t("Vitrin ekle")}</button>
              {adding && (
                <div className="add-menu" role="menu">
                  {SECTION_TYPES.filter((x) => !sections.includes(x)).map((x) => (
                    <button key={x} role="menuitem" onClick={() => { setSections((all) => [...all, x]); setAdding(false); }}>
                      <b>{t(SECTION_INFO[x].title)}</b>
                      <span>{t(SECTION_INFO[x].hint)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {err && <p className="err" role="alert">{err}</p>}
        <div className="actions">
          <button className="btn" onClick={() => nav.back()} disabled={busy}>{t("Vazgeç")}</button>
          <button className="btn accent" onClick={save} disabled={busy}>{busy ? t("Kaydediliyor…") : t("Kaydet")}</button>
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
      {shelfPicker && <ShelfPicker games={p.platinums} selected={shelf} onToggle={toggleShelf} onClose={() => setShelfPicker(false)} />}
    </fieldset>
  );
}
