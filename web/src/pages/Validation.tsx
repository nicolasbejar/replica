import { useEffect, useState } from "react";
import { SectionHeader } from "../components/SectionHeader";
import { DotIntervalRows, ReliabilityChart } from "../components/Charts";
import type { Index, M4Metrics, MetricCI, MulticityMetrics } from "../lib/data";
import { fetchJson } from "../lib/data";
import { fmt, fmtPct } from "../lib/format";
import { useI18n, type Key } from "../lib/i18n";
import { LearningCurveChart, type LearningCurveData } from "../components/LearningCurve";
import { REPO_URL } from "../components/Shell";

const AUDIT_METRICS: { key: string; domain: [number, number]; reference?: number }[] = [
  { key: "auc", domain: [0, 1], reference: 0.5 },
  { key: "calibration_in_the_large", domain: [-0.5, 0.5], reference: 0 },
  { key: "recall", domain: [0, 1] },
  { key: "count_interval_coverage", domain: [0.5, 1], reference: 0.9 },
];
const RANKINGS = ["model_expected_count", "model_count_x_(1+sdi)", "baseline_exposure_buildings", "baseline_shaking_mmi", "oracle_true_count"];

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="reveal space-y-3">
      <h3 className="text-lg font-semibold">{title}</h3>
      {note && <p className="text-sm text-muted">{note}</p>}
      {children}
    </section>
  );
}

const ci = (m: MetricCI | undefined, lang: "en" | "es", d = 2) =>
  !m || m.value === null ? "—" : m.ci95[0] === null ? fmt(m.value, d, lang) : `${fmt(m.value, d, lang)} [${fmt(m.ci95[0], d, lang)}, ${fmt(m.ci95[1], d, lang)}]`;
const signed = (m: MetricCI, lang: "en" | "es") =>
  `${m.value! >= 0 ? "+" : ""}${fmt(m.value, 2, lang)} [${fmt(m.ci95[0], 2, lang)}, ${fmt(m.ci95[1], 2, lang)}]`;

export default function Validation({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const [m4, setM4] = useState<M4Metrics | null>(null);
  const [mc, setMc] = useState<MulticityMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lc, setLc] = useState<LearningCurveData | null>(null);
  useEffect(() => {
    // Optional: the page still renders if this experiment's export is missing.
    fetchJson<LearningCurveData>("transfer/learning_curve.json").then(setLc).catch(() => setLc(null));
    fetchJson<{ metrics: M4Metrics }>("m4/metrics.json").then((x) => setM4(x.metrics)).catch((e: Error) => setError(e.message));
    fetchJson<{ metrics: MulticityMetrics }>("multicity/metrics.json").then((x) => setMc(x.metrics)).catch((e: Error) => setError(e.message));
  }, []);
  const cityName = (id: string) => index.cities.find((c) => c.id === id)?.name ?? id;
  const groupLabel = (grouping: string, g: string) => (grouping === "city" ? cityName(g) : t(`val.tercile.${g}` as Key));

  if (error || !m4 || !mc)
    return (
      <section id="validation" aria-labelledby="validation-title" className="min-h-[60vh] mx-auto max-w-6xl scroll-mt-28 space-y-6 px-6 py-16">
        <SectionHeader id="validation-title" kicker={t("sec.validation")} title={t("val.title")} intro={t("val.intro")} />
        {error ? <p role="alert" className="text-danger">{t("explorer.error")} {error}</p> : <p className="text-muted">{t("explorer.loading")}</p>}
      </section>
    );

  const conf = mc.labels.y_confirmed;
  const lf = mc.labels.y_any.label_filtering;
  const share = fmtPct(m4.prioritization.share_of_cells, lang);

  return (
    <section id="validation" aria-labelledby="validation-title" className="mx-auto max-w-6xl scroll-mt-28 space-y-10 px-6 py-16">
      <SectionHeader id="validation-title" kicker={t("sec.validation")} title={t("val.title")} intro={t("val.intro")} />

      <Section title={t("val.card")}>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink/90">
          <li><strong>{t("val.card.notuse")}</strong></li>
          <li>{t("val.card.use")}</li>
          <li>{t("val.card.model")}</li>
          <li>{t("val.card.data")}</li>
        </ul>
      </Section>

      <Section title={t("val.loco")} note={t("val.locoNote")}>
        <DotIntervalRows
          title="LightGBM"
          domain={[0, 1]}
          reference={0.5}
          rows={[
            { label: "Macro", m: conf.loco.lgbm_all!.macro_auc },
            ...Object.entries(conf.loco.lgbm_all!.per_city).map(([c, v]) => ({ label: cityName(c), m: v.auc })),
          ]}
        />
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-xs">
            <thead className="bg-panel-2 text-muted">
              <tr>
                <th className="p-2" scope="col">{t("val.model")}</th>
                <th className="p-2" scope="col">Macro</th>
                {Object.keys(mc.cities).map((c) => <th key={c} className="p-2" scope="col">{cityName(c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {Object.entries(conf.loco).map(([name, e]) => (
                <tr key={name} className="border-t border-line">
                  <td className="p-2">{t(`val.m.${name}` as Key)}</td>
                  <td className="num p-2">{ci(e.macro_auc, lang)}</td>
                  {Object.keys(mc.cities).map((c) => <td key={c} className="num p-2">{ci(e.per_city[c]?.auc, lang)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={t("val.calibration")} note={t("val.calibrationNote")}>
        <div className="grid gap-4 md:grid-cols-2">
          <ReliabilityChart
            calibrated={m4.reliability.calibrated}
            uncalibrated={m4.reliability.uncalibrated}
            labels={{ a: t("val.calibrated"), b: t("val.uncalibrated"), x: t("val.predicted"), y: t("val.observed") }}
          />
          <div className="space-y-2">
            <DotIntervalRows
              title={t("val.gap")}
              domain={[-0.5, 0.5]}
              reference={0}
              rows={Object.entries(m4.audit.city).map(([c, g]) => ({ label: cityName(c), m: g.calibration_in_the_large! }))}
            />
            <p className="text-xs text-muted">{t("val.gapNote")}</p>
          </div>
        </div>
      </Section>

      <Section title={t("val.conformal")} note={t("val.conformalNote")}>
        <div className="max-w-xl card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-panel-2 text-xs text-muted">
              <tr>
                {(["confidence", "coverage", "decisive", "both", "empty"] as const).map((k) => (
                  <th key={k} className="p-2" scope="col">{t(`val.col.${k}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {m4.conformal_sweep.map((s) => (
                <tr key={s.confidence} className={`border-t border-line ${s.confidence === m4.confidence ? "bg-panel-2" : ""}`}>
                  <td className="num p-2">{fmtPct(s.confidence, lang)}</td>
                  <td className="num p-2">{fmtPct(s.coverage, lang)}</td>
                  <td className="num p-2">{fmtPct(s.decisive_share, lang)}</td>
                  <td className="num p-2">{fmtPct(s.both_share, lang)}</td>
                  <td className="num p-2">{fmtPct(s.empty_share, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={t("val.fairness")} note={t("val.fairnessNote")}>
        {(["city", "sdi_within", "sdi_global"] as const).map((grouping) => (
          <div key={grouping} className="space-y-2">
            <h3 className="font-semibold">{t(`val.group.${grouping}`)}</h3>
            <div className="grid gap-3 md:grid-cols-2">
              {AUDIT_METRICS.map(({ key, domain, reference }) => (
                <DotIntervalRows
                  key={key}
                  title={t(`val.metric.${key}` as Key)}
                  domain={domain}
                  reference={reference}
                  rows={Object.entries(m4.audit[grouping])
                    .filter(([g]) => g !== "unknown")
                    .map(([g, v]) => ({ label: `${groupLabel(grouping, g)} · n=${v.n!.value}`, m: v[key]! }))}
                />
              ))}
            </div>
          </div>
        ))}
      </Section>

      <Section title={t("val.prio", { share })} note={t("val.prioNote")}>
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-xs">
            <thead className="bg-panel-2 text-muted">
              <tr>
                <th className="p-2" scope="col">{t("val.model")}</th>
                <th className="p-2" scope="col">Macro</th>
                {Object.keys(m4.prioritization.per_city).map((c) => <th key={c} className="p-2" scope="col">{cityName(c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {RANKINGS.map((r) => (
                <tr key={r} className="border-t border-line">
                  <td className="p-2">{t(`val.rank.${r}` as Key)}</td>
                  <td className="num p-2">{fmtPct(m4.prioritization.macro[r], lang)}</td>
                  {Object.entries(m4.prioritization.per_city).map(([c, v]) => <td key={c} className="num p-2">{ci(v[r], lang)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={t("val.labels")}>
        <p className="text-sm text-ink/90">
          {t("val.labelsText", {
            n: lf.n_disagreeing_cells,
            total: lf.n_training_cells_with_microsoft_coverage,
            diff: signed(lf.differences.filtered_minus_all!, lang),
            vsr: signed(lf.differences.filtered_minus_random!, lang),
          })}
        </p>
      </Section>

      <Section title={t("val.controls")}>
        <p className="text-sm text-ink/90">
          {t("val.controlsText", {
            placebo: ci(conf.loco.control_sar_placebo!.macro_auc, lang),
            real: ci(conf.loco.change!.macro_auc, lang),
            diff: signed(conf.loco_differences.change_minus_placebo!, lang),
          })}
        </p>
      </Section>

      {lc && (
        <Section title={t("val.lowlabel")} note={t("val.lowlabelNote")}>
          <figure className="card space-y-4 p-4">
            <LearningCurveChart
              data={lc}
              conditions={["B0", "B1", "PA", "PB", "Cxy"]}
              names={Object.fromEntries(["B0", "B1", "PA", "PB", "Cxy"].map((c) => [c, t(`val.cond.${c}` as Key)]))}
              lang={lang}
              ariaLabel={t("val.lowlabelAria")}
              xLabel={t("val.lowlabelX")}
              yLabel={t("val.lowlabelY")}
              chanceLabel={t("val.lowlabelChance")}
            />
            <figcaption className="text-sm text-ink/90">{t("val.lowlabelCaption", { seeds: lc.n_seeds, boot: lc.n_boot })}</figcaption>
          </figure>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <caption className="p-2 text-left text-xs text-muted">{t("val.lowlabelRule")}</caption>
              <thead className="bg-panel-2 text-muted">
                <tr>
                  <th className="p-2" scope="col">{t("val.lowlabelTest")}</th>
                  {[0.05, 0.1].map((f) => (
                    <th key={f} className="p-2" scope="col">{t("val.lowlabelAt", { pct: fmtPct(f, lang) })}</th>
                  ))}
                  <th className="p-2" scope="col">{t("val.lowlabelSupported")}</th>
                </tr>
              </thead>
              <tbody>
                {(["PA-B1", "PB-B1", "B0+PA-B0", "B0+PB-B0"] as const).map((k) => {
                  const cells = [0.05, 0.1].map((f) => lc.tests[`${k}@${f}`]);
                  const ok = cells.some((c) => c && c.ci95[0] > 0);
                  return (
                    <tr key={k} className="border-t border-line">
                      <th className="p-2 font-normal" scope="row">{t(`val.test.${k}` as Key)}</th>
                      {cells.map((c, i) => (
                        <td key={i} className="num p-2">
                          {c ? `${c.mean >= 0 ? "+" : ""}${fmt(c.mean, 3, lang)} [${fmt(c.ci95[0], 3, lang)}, ${fmt(c.ci95[1], 3, lang)}]` : "—"}
                        </td>
                      ))}
                      <td className="p-2">{ok ? t("val.lowlabelYes") : t("val.lowlabelNo")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-sm">
            <a className="text-accent underline" href={`${REPO_URL}/blob/main/results/transfer_experiment.md`}>
              {t("val.lowlabelLink")}
            </a>
          </p>
        </Section>
      )}

      <Section title={t("val.ms")}>
        <p className="text-sm text-ink/90">{t("val.msText")}</p>
      </Section>
    </section>
  );
}
