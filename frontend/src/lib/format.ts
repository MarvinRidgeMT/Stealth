import type { Analysis, TapFeatures, TremorFeatures } from "@motorprint/core";

export function isTap(f: TapFeatures | TremorFeatures): f is TapFeatures {
  return typeof (f as TapFeatures).tapCount === "number";
}

export function tapFeatures(a: Analysis | undefined): TapFeatures | null {
  return a && isTap(a.features) ? a.features : null;
}

const finite = (n: number) => Number.isFinite(n);

export const fmt = {
  num(n: number, digits = 1) {
    return finite(n) ? n.toFixed(digits) : "–";
  },
  pct(n: number, digits = 0) {
    return finite(n) ? `${(n * 100).toFixed(digits)}%` : "–";
  },
  signedPct(n: number, digits = 1) {
    if (!finite(n)) return "–";
    const s = n.toFixed(digits);
    return n > 0 ? `+${s}%` : `${s}%`;
  },
  date(iso: string) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  },
  dateTime(iso: string) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  },
};
