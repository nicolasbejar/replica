import type { Interval, Lang } from "./data";

export function fmt(v: number | null | undefined, digits = 2, lang: Lang = "en"): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return v.toLocaleString(lang === "es" ? "es-CO" : "en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtInt(v: number | null | undefined, lang: Lang = "en"): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return Math.round(v).toLocaleString(lang === "es" ? "es-CO" : "en-US");
}

export function fmtPct(v: number | null | undefined, lang: Lang = "en"): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return `${fmt(v * 100, 0, lang)}%`;
}

export function fmtInterval(x: Interval, digits = 2, lang: Lang = "en"): string {
  return `${fmt(x.value, digits, lang)} [${fmt(x.ci95[0], digits, lang)}–${fmt(x.ci95[1], digits, lang)}]`;
}

/** 1-based rank of `value` among `values` (descending), ignoring nulls. */
export function rankOf(value: number | null, values: (number | null)[]): { rank: number; of: number } | null {
  const vs = values.filter((v): v is number => v !== null && !Number.isNaN(v));
  if (value === null || Number.isNaN(value)) return null;
  return { rank: vs.filter((v) => v > value).length + 1, of: vs.length };
}

/** Roman numerals for Modified Mercalli Intensity, as seismologists report it. */
export function mmiRoman(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const r = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
  return r[Math.min(11, Math.max(0, Math.round(v) - 1))]!;
}

/** Probability for display: values at the calibration extremes are not shown as certainty. */
export function fmtProb(v: number | null | undefined, lang: Lang = "en"): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (v > 0.99) return `> ${fmt(0.99, 2, lang)}`;
  if (v < 0.01) return `< ${fmt(0.01, 2, lang)}`;
  return fmt(v, 2, lang);
}
