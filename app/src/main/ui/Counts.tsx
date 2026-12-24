import { MedalIcon, type MedalKind } from "../../medal/Medal";
import { fmtInt } from "../format";
import { tierName } from "./States";

const ORDER: MedalKind[] = ["platinum", "gold", "silver", "bronze"];

/** Dört seviyenin sayıları. `total` verilirse "3/7" yazar; toplamı sıfır olan seviye hiç gösterilmez. */
export function Counts(props: { done: Record<MedalKind, number>; total?: Record<MedalKind, number> }) {
  return (
    <div className="counts">
      {ORDER.filter((k) => !props.total || props.total[k] > 0).map((k) => (
        <span key={k} title={tierName[k]}>
          <MedalIcon kind={k} size={22} empty={props.done[k] === 0} label={tierName[k]} />
          <span>{fmtInt(props.done[k])}{props.total && k !== "platinum" && props.done[k] < props.total[k] && <small>/{fmtInt(props.total[k])}</small>}</span>
        </span>
      ))}
    </div>
  );
}
