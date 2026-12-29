// Dört kupa, dört ayrı siluet: bronz madalya, gümüş kalkan, altın kulplu kupa, platin taçlı kupa. Işık hep soldan gelir.
export type MedalKind = "bronze" | "silver" | "gold" | "platinum";

export const SHAPE: Record<MedalKind, string> = {
  bronze: "M3 .8h6.400L12 5.800 14.600.8H21l-4.100 8.400a7.700 7.700 0 1 1-9.800 0z",
  silver: "M12 1.800 21 4.600V12c0 5.200-3.600 8.700-9 10.400C6.600 20.700 3 17.200 3 12V4.600z",
  gold: "M6.200 2.500h11.600v1.600H22.600v3.200c0 3.100-2 5.200-5.300 5.500-.8 1.700-2.100 2.800-3.700 3.200v2.600h3.400v3.400H7v-3.400h3.400V16c-1.600-.4-2.900-1.500-3.700-3.200C3.400 12.500 1.400 10.400 1.400 7.300V4.100h4.800zM3.500 6.200v1.100c0 1.700.9 2.900 2.700 3.300V6.200zM20.500 6.200v1.100c0 1.700-.9 2.900-2.700 3.300V6.200z",
  platinum: "M1.800 3.200 7.200 7.400 12 .8l4.800 6.600 5.400-4.200-1.500 8.600c-.6 3-3 4.900-6.500 5.300v2h4.600v4.100H5.200v-4.100h4.600v-2c-3.500-.4-5.900-2.300-6.500-5.300z",
};
/** Işık alan ve gölgede kalan yarı. `mark`: uygulamanın kendi işareti. */
export const METAL = {
  bronze: ["#d58c5c", "#8f5430"],
  silver: ["#e2e6eb", "#8c95a0"],
  gold: ["#f4c24a", "#b27d17"],
  platinum: ["#d3f0fa", "#74b4cc"],
  mark: ["#f4f2ee", "#6f6f6f"],
} as const;

/** Kupaların iki tonlu boyası; her pencerede bir kez çizilir. */
export function MedalDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <defs>
        {Object.entries(METAL).map(([k, [lit, shade]]) => (
          <linearGradient key={k} id={`metal-${k}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="0">
            <stop offset=".5" stopColor={lit} />
            <stop offset=".5" stopColor={shade} />
          </linearGradient>
        ))}
      </defs>
    </svg>
  );
}

const Shape = (props: { kind: MedalKind; fill: string }) => <path d={SHAPE[props.kind]} fill={props.fill} fillRule="evenodd" />;

/** Kupa simgesi; `MedalDefs` sayfada olmalı. `empty`: henüz kazanılmadı. `label` verilmezse ekran okuyucudan gizlenir. */
export function MedalIcon(props: { kind: MedalKind; size?: number; empty?: boolean; label?: string; className?: string }) {
  const size = props.size ?? 20;
  return (
    <svg className={`cup ${props.className ?? ""}`} width={size} height={size} viewBox="0 0 24 24" {...(props.label ? { role: "img", "aria-label": props.label } : { "aria-hidden": true })}>
      <Shape kind={props.kind} fill={props.empty ? "var(--dim)" : `url(#metal-${props.kind})`} />
    </svg>
  );
}

/** Kupalık işareti: renksiz altın kupa. */
export const Mark = ({ size = 20 }: { size?: number }) => (
  <svg className="cup" width={size} height={size} viewBox="0 0 24 24" aria-hidden><Shape kind="gold" fill="url(#metal-mark)" /></svg>
);
