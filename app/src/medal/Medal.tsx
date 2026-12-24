import type { ReactNode } from "react";
import { framed, FRAME, medal, socket, type Facet, type MedalKind } from "./shapes";

export function Facets({ items }: { items: Facet[] }) {
  return items.map((x, i) => (
    <path key={i} d={x.d} fill={x.fill} stroke={x.stroke} strokeWidth={x.strokeWidth} opacity={x.opacity} transform={x.transform} />
  ));
}

const BOX = "-60 -60 120 120";
const a11y = (label?: string) => (label ? { role: "img", "aria-label": label } : { "aria-hidden": true });

/** Yuvasında duran madalya. `empty`: henüz kazanılmadı. `label` verilmezse ekran okuyucudan gizlenir. */
export function Medal(props: { kind: MedalKind; size: number; empty?: boolean; label?: string; className?: string }) {
  const small = props.size <= 24;
  return (
    <svg className={props.className} width={props.size} height={props.size} viewBox={BOX} {...a11y(props.label)}>
      {(!small || props.empty) && <Facets items={socket(props.kind)} />}
      {!props.empty && <Facets items={medal(props.kind, small)} />}
    </svg>
  );
}

const KINDS: MedalKind[] = ["bronze", "silver", "gold", "platinum"];

/** Ana pencerede bir kez çizilen kalıplar: listelerdeki yüzlerce madalya bunları gösterir (`MedalIcon`). */
export function MedalDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <defs>
        {KINDS.map((k) => (
          <g key={k}>
            <symbol id={`medal-${k}`} viewBox={BOX}><Facets items={medal(k)} /></symbol>
            <symbol id={`medal-${k}-small`} viewBox={BOX}><Facets items={medal(k, true)} /></symbol>
            <symbol id={`socket-${k}`} viewBox={BOX}><Facets items={socket(k)} /></symbol>
          </g>
        ))}
      </defs>
    </svg>
  );
}

const Use = ({ id }: { id: string }) => <use href={`#${id}`} x="-60" y="-60" width="120" height="120" />;

/** Kalıptan çizilen madalya; `MedalDefs` sayfada olmalı. `bare`: yuvasız. `engraved`: yüzeye kazınan sayı (platin). */
export function MedalIcon(props: { kind: MedalKind; size?: number; empty?: boolean; bare?: boolean; label?: string; className?: string; engraved?: string }) {
  const small = (props.size ?? 99) <= 24;
  return (
    <svg className={props.className} width={props.size} height={props.size} viewBox={BOX} {...a11y(props.label)}>
      {!props.bare && <Use id={`socket-${props.kind}`} />}
      {!props.empty && <Use id={`medal-${props.kind}${small ? "-small" : ""}`} />}
      {!props.empty && props.engraved && (
        <g className="engraved" fontSize="24" fontWeight="700" textAnchor="middle">
          <text x=".9" y="9.4" fill="#fff">{props.engraved}</text>
          <text y="8.3" fill="#2f454c">{props.engraved}</text>
        </g>
      )}
    </svg>
  );
}

/** Vitrin madalyası: `children` (başarımın kendi simgesi) madalyanın iç karesine oturur. */
export function FramedMedal(props: { kind: keyof typeof FRAME; label: string; children: ReactNode }) {
  const side = `${(FRAME[props.kind] / 60) * 100}%`;
  return (
    <span className="framed">
      <svg viewBox={BOX} {...a11y(props.label)}>
        <Facets items={socket(props.kind)} />
        <Facets items={framed(props.kind)} />
      </svg>
      <span className="framed-icon" style={{ width: side, height: side }}>{props.children}</span>
    </span>
  );
}
