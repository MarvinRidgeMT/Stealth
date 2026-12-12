import type { Key } from "./i18n-strings";

/**
 * Chart colours. Same values as the @theme tokens in app/globals.css; Recharts writes them into SVG attributes,
 * where CSS custom properties are not reliable, so they live here as named constants.
 */
export const CHART = {
  ink: "#10323a",
  slate: "#4a6168",
  line: "#cbd8d6",
  teal: "#0e6e66",
  mist: "#e3eeec",
  signal: "#e0a526",
  alert: "#a1341f",
  leftHand: "#9a6400", // TrendChart's left-hand series (3:1+ on white)
  font: 13,
} as const;

/** Plain-language names and formats for summary features. */
export const FEATURE: Record<string, { name: string; kind: "num" | "pct"; digits?: number; unit?: string }> = {
  rateHz: { name: "Tapping speed (taps a second)", kind: "num", digits: 2 },
  meanAmplitude: { name: "Tap size (× hand size)", kind: "num", digits: 2 },
  amplitudeCV: { name: "Variation in tap size", kind: "pct" },
  decrementRatio: { name: "Tap size kept by the end", kind: "pct" },
  itiCV: { name: "Rhythm variation", kind: "pct" },
  extraneousMotion: { name: "Extra hand movement", kind: "num", digits: 3 },
};

/** Translated plain-language name of a summary feature (falls back to the raw key). */
export function featureLabel(feature: string, t: (k: Key) => string): string {
  return FEATURE[feature] ? t(`feature.${feature}` as Key) : feature;
}

export function featureValue(feature: string, v: number | undefined | null, signed = false): string {
  if (v == null || !Number.isFinite(v)) return "–";
  const f = FEATURE[feature];
  const sign = signed && v > 0 ? "+" : "";
  if (f?.kind === "pct") return `${sign}${(v * 100).toFixed(1)}${signed ? " pts" : "%"}`;
  return `${sign}${v.toFixed(f?.digits ?? 2)}${f?.unit ? ` ${f.unit}` : ""}`;
}
