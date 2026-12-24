import { useEffect, useRef, useState, type ReactNode } from "react";

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

/** Üst pencere: odak içeride döner, kapanınca açan düğmeye geri gelir; Esc yalnızca en üstteki pencereyi kapatır. */
export function Modal(props: { label: string; onClose: () => void; className?: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  // Çizim sırasında alınır: autoFocus çalışınca açan düğme artık odakta olmaz.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);

  useEffect(() => {
    const el = root.current!;
    const items = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!el.contains(document.activeElement)) (items()[0] ?? el).focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || [...document.querySelectorAll('[aria-modal="true"]')].pop() !== el) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose.current();
      } else if (e.key === "Tab") {
        const list = items();
        const at = list.indexOf(document.activeElement as HTMLElement);
        const edge = e.shiftKey ? at <= 0 : at === -1 || at === list.length - 1;
        if (!edge) return;
        e.preventDefault();
        (e.shiftKey ? list[list.length - 1] : list[0])?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, [opener]);

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={props.label} tabIndex={-1} ref={root}>
      <div className={`sheet ${props.className ?? ""}`}>{props.children}</div>
    </div>
  );
}
