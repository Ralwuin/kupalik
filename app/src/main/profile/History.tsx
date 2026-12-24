import { useEffect, useMemo, useRef, useState } from "react";
import { MedalIcon } from "../../medal/Medal";
import type { MonthCount } from "../api";
import { fmtInt, monthsTr } from "../format";
import { StaleNote } from "../ui/States";
import { buildYears, chartScale, sinceYear, firstYear } from "./timeline";

/** "Başarım geçmişin": kapalı gelir; Göster ile yıl seçmeli aylık başarım sayısı grafiği açılır. */
export function History(props: { rows: MonthCount[] | null; error: string | null; stale?: boolean; total: number; onRetry: () => void }) {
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
          <b className="carved">Başarım geçmişin</b>
          <span className="t3">{first ? `${sinceYear(first)} beri ` : ""}{fmtInt(props.total)} başarım</span>
        </span>
        <span className="yb">{open ? "Gizle" : "Göster"}<Chevron up={open} /></span>
      </button>
      {open && (
        <div className="yp">
          {props.error ? (
            <div className="hist-err">
              <span>{props.error}</span>
              <button className="btn" onClick={props.onRetry}>Yeniden dene</button>
            </div>
          ) : !props.rows ? (
            <div className="chart skel" />
          ) : (
            <>
              <StaleNote show={!!props.stale} onRetry={props.onRetry} />
              <div className="ypick" ref={pickRef}>
                <button className="ysel" aria-label={`Yıl seç: ${year.year}`} aria-haspopup="listbox" aria-expanded={picking} onClick={() => setPicking((v) => !v)}>
                  <b>{year.year}</b><span>{fmtInt(year.total)} başarım</span><Chevron up={picking} />
                </button>
                {picking && (
                  <div className="ylist" role="listbox" aria-label="Yıllar">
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
                    <div key={i} className={`col ${big ? "big" : ""} ${cur ? "cur" : ""}`} title={`${monthsTr[i]} ${year.year}: ${fmtInt(n)} başarım${year.platinumMonths[i] ? " · platin" : ""}`}>
                      <span className="top">{year.platinumMonths[i] && <MedalIcon kind="platinum" size={20} bare label="Platin" />}{n ? `${big ? "↑ " : ""}${fmtInt(n)}` : ""}</span>
                      <i style={{ height: `${h}%` }} />
                    </div>
                  );
                })}
              </div>
              <div className="mon">{monthsTr.map((m) => <span key={m}>{m}</span>)}</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const Chevron = ({ up }: { up: boolean }) => (
  <svg className={`chev ${up ? "up" : ""}`} viewBox="0 0 10 10" aria-hidden><path d="m1 3 4 4 4-4" /></svg>
);
