import { medal, socket, type Facet, type MedalKind } from "./shapes";

export function Facets({ items }: { items: Facet[] }) {
  return items.map((x, i) => (
    <path key={i} d={x.d} fill={x.fill} stroke={x.stroke} strokeWidth={x.strokeWidth} opacity={x.opacity} transform={x.transform} />
  ));
}

/** Yuvasında duran madalya. `empty`: henüz kazanılmadı. `label` verilmezse ekran okuyucudan gizlenir. */
export function Medal(props: { kind: MedalKind; size: number; empty?: boolean; label?: string; className?: string }) {
  const small = props.size <= 24;
  return (
    <svg
      className={props.className}
      width={props.size}
      height={props.size}
      viewBox="-60 -60 120 120"
      role={props.label ? "img" : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : true}
    >
      {(!small || props.empty) && <Facets items={socket(props.kind)} />}
      {!props.empty && <Facets items={medal(props.kind, small)} />}
    </svg>
  );
}
