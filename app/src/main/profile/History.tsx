import { getLang, locale, t } from "../../i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { MedalIcon } from "../../medal/Medal";
import type { Extras, MonthCount } from "../api";
import { dayNames, fmtInt, months, shortDays } from "../format";
import { StaleNote } from "../ui/States";
import { buildYears, chartScale, sinceYear, firstYear } from "./timeline";

/** "Başarım geçmişin": kapalı gelir; Göster ile yıl seçmeli aylık başarım sayısı grafiği açılır. */
export function History(props: { rows: MonthCount[] | null; error: string | null; stale?: boolean; total: number; onRetry: () => void; habits?: Pick<Extras, "hours" | "weekdays"> | null }) {
  const [open, setOpen] = useState(false);
  const now = new Date();
  const years = useMemo(() => buildYears(props.rows ?? [], now), [props.rows, now.getFullYear()]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState(now.getFullYear());
  const [picking, setPicking] = useState(false);
  const pickRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!picking) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !pickRef.current?.contains(e.target as Node)) setPicking(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [picking]);
  const year = years.find((y) => y.year === sel) ?? years[0];
  const first = props.rows ? firstYear(props.rows) : null;
  const scale = chartScale(year.months);
  const isThisYear = year.year === now.getFullYear();

  return (
    <div className="hist">
      <button className="hb" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>
          <b className="h3">{t("Başarım geçmişin")}</b>
          <span className="t3">{first ? t("{since} beri {n} başarım", { since: sinceYear(first), year: String(first), n: props.total }) : t("{n} başarım", { n: props.total })}</span>
        </span>
        <span className="yb">{open ? t("Gizle") : t("Göster")}<Chevron up={open} /></span>
      </button>
      {open && (
        <div className="yp">
          {props.error ? (
            <div className="hist-err">
              <span>{props.error}</span>
              <button className="btn" onClick={props.onRetry}>{t("Yeniden dene")}</button>
            </div>
          ) : !props.rows ? (
            <div className="chart skel" />
          ) : (
            <>
              <StaleNote show={!!props.stale} onRetry={props.onRetry} />
              <div className="ypick" ref={pickRef}>
                <button className="ysel" aria-label={`${t("Yıl seç")}: ${year.year}`} aria-haspopup="listbox" aria-expanded={picking} onClick={() => setPicking((v) => !v)}>
                  <b>{year.year}</b><span>{t("{n} başarım", { n: year.total })}</span><Chevron up={picking} />
                </button>
                {picking && (
                  <div className="ylist" role="listbox" aria-label={t("Yıllar")}>
                    {years.map((y) => (
                      <button key={y.year} role="option" aria-selected={y.year === year.year} className={y.year === year.year ? "on" : ""}
                        onClick={() => { setSel(y.year); setPicking(false); }}>
                        <b>{y.year}</b><span>{fmtInt(y.total)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="chart">
                {year.months.map((n, i) => {
                  const big = scale.outliers[i];
                  const h = n ? Math.max(3, (Math.min(n, scale.cap) / scale.cap) * 100) : 0;
                  const cur = isThisYear && i === now.getMonth();
                  return (
                    <div key={i} className={`col ${big ? "big" : ""} ${cur ? "cur" : ""}`} title={`${months()[i]} ${year.year}: ${t("{n} başarım", { n })}${year.platinumMonths[i] ? ` · ${t("Platin")}` : ""}`}>
                      <span className="top">{year.platinumMonths[i] && <MedalIcon kind="platinum" size={16} label={t("Platin")} />}{n ? `${big ? "↑ " : ""}${fmtInt(n)}` : ""}</span>
                      <i style={{ height: `${h}%` }} />
                    </div>
                  );
                })}
              </div>
              <div className="mon">{months().map((m) => <span key={m}>{m}</span>)}</div>
              {props.habits && props.habits.weekdays.some((n) => n > 0) && <Habits {...props.habits} />}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const clock = (h: number) => `${String(h % 24).padStart(2, "0")}${getLang() === "tr" ? "." : ":"}00`;

/** Bütün yıllarda başarımların günlere ve saatlere dağılımı; en yoğun olan parlak. */
function Habits({ hours, weekdays }: Pick<Extras, "hours" | "weekdays">) {
  const day = weekdays.indexOf(Math.max(...weekdays));
  const hour = hours.indexOf(Math.max(...hours));
  return (
    <div className="habits">
      <div>
        <p>{t("En çok {day} günü açıyorsun", { day: getLang() === "en" ? dayNames()[day] : dayNames()[day].toLocaleLowerCase(locale()) })}</p>
        <Bars values={weekdays} name={(i) => dayNames()[i]} mark={(i) => shortDays()[i]} />
      </div>
      <div>
        <p>{t("En çok {from} ile {to} arasında açıyorsun", { from: clock(hour), to: clock(hour + 1) })}</p>
        <Bars values={hours} name={clock} mark={(i) => (i % 6 === 0 ? clock(i) : "")} />
      </div>
    </div>
  );
}

function Bars({ values, name, mark }: { values: number[]; name: (i: number) => string; mark: (i: number) => string }) {
  const top = Math.max(...values);
  return (
    <div className="bars" style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}>
      {values.map((n, i) => (
        <div key={i} className={n === top ? "top" : ""} title={`${name(i)}: ${t("{n} başarım", { n })}`}>
          <i style={{ height: n ? `max(2px, calc((100% - 24px) * ${n / top}))` : 0 }} />
          <span>{mark(i)}</span>
        </div>
      ))}
    </div>
  );
}

const Chevron = ({ up }: { up: boolean }) => (
  <svg className={`chev ${up ? "up" : ""}`} viewBox="0 0 10 10" aria-hidden><path d="m1 3 4 4 4-4" /></svg>
);
