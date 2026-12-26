import { useId } from "react";

type Tap = { t: number; amplitude: number };

/** Ring outline: a circle pushed slightly out of round, the same way for every ring, so the set reads as one print. */
function ring(r: number): string {
  let d = "";
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const k = r * (1 + 0.055 * Math.sin(2 * a + 0.6) + 0.022 * Math.sin(3 * a - 0.9)) + 0.9 * Math.min(1, r / 40) * Math.sin(5 * a + r * 0.05);
    d += `${i ? "L" : "M"}${(100 + k * 0.93 * Math.cos(a)).toFixed(2)},${(100 + k * Math.sin(a)).toFixed(2)}`;
  }
  return `${d}Z`;
}

/**
 * A test drawn as a print. Time runs from the centre (start) to the edge (end), with one ring for each tap:
 * a wider opening makes a thicker ring, a longer wait leaves a bigger gap.
 */
export function MovementPrint({ taps, durationMs = 10_000, label, className = "", full = 1.1 }: { taps: Tap[]; durationMs?: number; label: string; className?: string; full?: number }) {
  const id = useId();
  const R0 = 7;
  const R1 = 90;
  const thick = ((R1 - R0) / Math.max(24, taps.length)) * 0.86;
  return (
    <svg viewBox="0 0 200 200" role="img" aria-labelledby={id} className={className}>
      <title id={id}>{label}</title>
      {taps.map((e, i) => (
        <path
          key={i}
          d={ring(R0 + (Math.min(e.t, durationMs) / durationMs) * (R1 - R0))}
          fill="none"
          stroke="currentColor"
          strokeWidth={Math.max(0.35, thick * Math.min(1, e.amplitude / full))}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
