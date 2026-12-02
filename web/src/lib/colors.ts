// Colour-blind-safe palettes. Cividis and viridis are perceptually uniform and readable with
// the common forms of colour-vision deficiency. Stops are sampled from the matplotlib tables.

export const CIVIDIS = ["#00204d", "#213d6b", "#555b6c", "#7b7a77", "#a59c74", "#d3c064", "#ffe945"];
// Plasma (matplotlib), truncated before its pale yellow end. Kept for reference/tests.
export const PLASMA = ["#0d0887", "#4c02a1", "#7e03a8", "#a82296", "#cc4778", "#e16462", "#f2844b", "#fca636"];
// ColorBrewer Blues (light to navy), the reference dashboard's scale. Single-hue sequential
// palettes are colour-blind safe; used for model outputs (score, probability, expected count).
// Inputs (shaking, deprivation, radar) use cividis so the two kinds are never confused.
export const BLUES = ["#eef5fb", "#d6eaf6", "#b3d3ec", "#84b8de", "#5598cc", "#2f78b8", "#1b5fa6", "#0f4487", "#0a2b66"];
export const VIRIDIS = ["#440154", "#443983", "#31688e", "#21918c", "#35b779", "#90d743", "#fde725"];
export const NO_DATA = "#d4d7dc";

// Categorical colours for point layers, adapted from Okabe–Ito and checked with the dataviz
// validator against the dark surface (#0b1020): lightness band, chroma, CVD ΔE ≥ 8 (worst
// tritan 8.6), normal-vision ΔE ≥ 15, contrast ≥ 3:1. The yellow and blue are darker than the
// Okabe–Ito originals so they do not vanish against the bright end of cividis. Grades are also
// encoded by point size, and Microsoft points are hollow rings, so colour is never the only cue.
// On the light map the grades are warm tones against blue cells (blue/orange is the safest
// contrast under every common colour-vision deficiency) and step down in lightness:
// dark red-orange, orange, taupe. Size encodes grade as well, so colour is never the only cue.
export const GRADE_COLORS = {
  Destroyed: "#b83a0e",
  Damaged: "#f0952e",
  "Possibly damaged": "#8a7a66",
} as const;
export const GRADE_RADIUS = { Destroyed: 6, Damaged: 5, "Possibly damaged": 4 } as const;
export const MICROSOFT_COLOR = "#111214";

export interface Scale {
  palette: string[];
  domain: [number, number];
}

function hexToRgb(h: string): [number, number, number] {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

/** Linear interpolation along the palette; null/NaN map to NO_DATA; values are clamped. */
export function colorAt(scale: Scale, v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return NO_DATA;
  const [lo, hi] = scale.domain;
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1)));
  const n = scale.palette.length - 1;
  const i = Math.min(n - 1, Math.floor(t * n));
  const f = t * n - i;
  const a = hexToRgb(scale.palette[i]!);
  const b = hexToRgb(scale.palette[i + 1]!);
  return rgbToHex([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
}

/** Relative luminance (WCAG), used in tests to check palettes are monotonic. */
export function luminance(hex: string): number {
  const c = hexToRgb(hex).map((x) => {
    const s = x / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

/** MapLibre `interpolate` expression for a numeric property, grey where the value is missing. */
export function fillExpression(prop: string, scale: Scale): unknown[] {
  const [lo, hi] = scale.domain;
  const n = scale.palette.length - 1;
  const stops = scale.palette.flatMap((c, i) => [lo + ((hi - lo) * i) / n, c]);
  return [
    "case",
    ["==", ["typeof", ["get", prop]], "number"],
    ["interpolate", ["linear"], ["get", prop], ...stops],
    NO_DATA,
  ];
}

// Conformal state is ordinal (no damage < uncertain < damage), so it uses a diverging scheme:
// two poles validated against the dark surface plus a neutral grey midpoint for "uncertain".
export const CONFORMAL_COLORS = {
  no_damage: "#1b5fa6",
  uncertain: "#b7bcc5",
  damage: "#e8801f",
  empty: NO_DATA,
} as const;
