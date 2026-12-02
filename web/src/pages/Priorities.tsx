import { useEffect, useMemo, useState } from "react";
import { SectionHeader } from "../components/SectionHeader";
import { CONFORMAL_COLORS } from "../lib/colors";
import type { CellCollection, Index, M4Metrics } from "../lib/data";
import { checkCells, fetchJson } from "../lib/data";
import { priorityRows, toCsv } from "../lib/explorer";
import { fmt, fmtPct } from "../lib/format";
import { useI18n, type Key } from "../lib/i18n";
import { navigate } from "../lib/router";

const PAGE = 20;
const WEIGHTS = [0, 0.5, 1, 1.5, 2];

export default function Priorities({ index, params }: { index: Index; params: Record<string, string> }) {
  const { t, lang } = useI18n();
  // Filters live in component state (so scrolling to another section keeps them) and are
  // mirrored into the URL so a filtered list can be shared.
  const readW = (p: Record<string, string>) => (WEIGHTS.includes(Number(p.w)) ? Number(p.w) : 1);
  const readCity = (p: Record<string, string>) => (index.cities.some((c) => c.id === p.city) ? p.city! : "all");
  const [w, setW] = useState(() => readW(params));
  const [city, setCity] = useState(() => readCity(params));
  const paramsKey = JSON.stringify(params);
  useEffect(() => {
    const p = JSON.parse(paramsKey) as Record<string, string>;
    if ("w" in p) setW(readW(p));
    if ("city" in p) setCity(readCity(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramsKey]);
  const [cells, setCells] = useState<Record<string, CellCollection> | null>(null);
  const [m4, setM4] = useState<M4Metrics | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all(index.cities.map((c) => fetchJson(`${c.id}/cells.geojson`, checkCells).then((x) => [c.id, x] as const)))
      .then((pairs) => setCells(Object.fromEntries(pairs)))
      .catch((e: Error) => setError(e.message));
    fetchJson<{ metrics: M4Metrics }>("m4/metrics.json").then((x) => setM4(x.metrics)).catch(() => setM4(null));
  }, [index]);

  const rows = useMemo(() => {
    if (!cells) return [];
    const all = Object.entries(cells)
      .filter(([id]) => city === "all" || id === city)
      .flatMap(([id, fc]) => fc.features.map((f) => ({ city: id, props: f.properties })));
    return priorityRows(all, w);
  }, [cells, city, w]);

  const set = (patch: { w?: number; city?: string }) => {
    const next = { w: patch.w ?? w, city: patch.city ?? city };
    setW(next.w);
    setCity(next.city);
    setShown(PAGE);
    navigate({ page: "priorities", params: { w: String(next.w), city: next.city } }, true, { scroll: false });
  };

  const download = () => {
    const blob = new Blob([toCsv(rows, w, t("banner.prototype"))], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `replica_priorities_${city}_w${w}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const cityName = (id: string) => index.cities.find((c) => c.id === id)?.name ?? id;
  const pr = m4?.prioritization;
  const worst = pr
    ? Object.entries(pr.per_city).sort((a, b) => (a[1].model_expected_count!.value ?? 1) - (b[1].model_expected_count!.value ?? 1))[0]
    : null;

  return (
    <section id="priorities" aria-labelledby="priorities-title" className="mx-auto max-w-6xl scroll-mt-20 space-y-6 px-6 py-16">
      <SectionHeader id="priorities-title" kicker={t("sec.priorities")} title={t("prio.title")} intro={t("prio.intro")} />

      {pr && worst && (
        <div className="card reveal space-y-2 border-l-4 !border-l-warn p-5 text-sm">
          <p>
            {t("prio.evidence", {
              share: fmtPct(pr.share_of_cells, lang),
              model: fmtPct(pr.macro.model_expected_count, lang),
              random: fmtPct(pr.random_expectation, lang),
              exposure: fmtPct(pr.macro.baseline_exposure_buildings, lang),
              shaking: fmtPct(pr.macro.baseline_shaking_mmi, lang),
            })}
          </p>
          <p className="font-semibold text-warn">
            {t("prio.worst", {
              city: cityName(worst[0]),
              share: fmtPct(pr.share_of_cells, lang),
              value: fmtPct(worst[1].model_expected_count!.value, lang),
            })}
          </p>
          <p className="text-muted">{t("prio.intervalNote")}</p>
        </div>
      )}

      <div className="card reveal flex flex-wrap items-end gap-4 p-5 text-sm" style={{ ["--d" as string]: "100ms" }}>
        <label>
          <span className="mb-1 block text-xs uppercase tracking-wide text-muted">{t("prio.city")}</span>
          <select className="rounded-lg border border-line bg-panel-2 px-2.5 py-1.5" value={city} onChange={(e) => set({ city: e.target.value })}>
            <option value="all">{t("prio.all")}</option>
            {index.cities.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend className="mb-1 text-xs uppercase tracking-wide text-muted">{t("prio.weight")}</legend>
          <div className="flex gap-1" role="radiogroup" aria-label={t("prio.weight")}>
            {WEIGHTS.map((x) => (
              <button
                key={x}
                type="button"
                role="radio"
                aria-checked={w === x}
                onClick={() => set({ w: x })}
                className={`num rounded-full border px-3 py-1 transition-colors ${w === x ? "border-accent bg-accent text-bg" : "border-line hover:bg-panel-2"}`}
              >
                {fmt(x, 1, lang)}
              </button>
            ))}
          </div>
        </fieldset>
        <button type="button" onClick={download} disabled={!rows.length} className="btn-gradient ml-auto rounded-xl px-4 py-2 font-semibold disabled:opacity-50">
          {t("prio.download")}
        </button>
        <p className="w-full text-xs text-muted">{t("prio.weightHelp")}</p>
      </div>

      {error && <p role="alert" className="text-danger">{t("explorer.error")} {error}</p>}
      {!cells && !error && <p className="text-muted">{t("explorer.loading")}</p>}

      {rows.length > 0 && (
        <>
          <p className="text-sm text-muted">{t("prio.show", { n: Math.min(shown, rows.length), total: rows.length })}</p>
          <div className="card reveal overflow-x-auto">
            <table className="w-full min-w-[46rem] text-left text-sm">
              <thead className="bg-panel-2 text-xs uppercase tracking-wide text-muted">
                <tr>
                  {(["rank", "city", "cell", "priority", "expected", "sdi", "state", "graded"] as const).map((c) => (
                    <th key={c} scope="col" className="p-2">{t(`prio.col.${c}` as Key)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, shown).map((r, i) => (
                  <tr key={`${r.h3}-${city}-${w}`} className="row-in border-t border-line hover:bg-panel-2/60" style={{ ["--d" as string]: `${Math.min(i % PAGE, 20) * 30}ms` }}>
                    <td className="num p-2 text-muted">{r.rank}</td>
                    <td className="p-2">{cityName(r.city)}</td>
                    <td className="p-2">
                      <a className="num text-xs text-accent underline" href={`#/explorer?city=${r.city}&layer=count&cell=${r.h3}`}>
                        {r.h3}
                      </a>
                    </td>
                    <td className="num p-2">
                      {fmt(r.priority, 1, lang)} <span className="text-xs text-muted">[{fmt(r.lo, 1, lang)}–{fmt(r.hi, 1, lang)}]</span>
                    </td>
                    <td className="num p-2">{fmt(r.expected, 1, lang)}</td>
                    <td className="num p-2">{fmt(r.sdi, 2, lang)}</td>
                    <td className="p-2">
                      {r.state && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: CONFORMAL_COLORS[r.state as keyof typeof CONFORMAL_COLORS] }} aria-hidden />
                          {t(`prio.state.${r.state}` as Key)}
                        </span>
                      )}
                    </td>
                    <td className="num p-2">{r.labelled ? r.graded : <span className="text-xs text-muted">{t("prio.unlabelled")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown < rows.length && (
            <button type="button" onClick={() => setShown((n) => n + PAGE)} className="rounded-xl border border-line bg-panel px-4 py-2 text-sm font-semibold hover:bg-panel-2">
              {t("prio.more")}
            </button>
          )}
        </>
      )}
    </section>
  );
}
