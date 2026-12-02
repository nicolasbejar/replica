import type { ReactNode } from "react";
import type { CellProps, Driver, Index } from "../lib/data";
import { cellSources } from "../lib/explorer";
import { fmt, fmtInt, fmtPct, fmtProb, mmiRoman, rankOf } from "../lib/format";
import { useI18n, type Key } from "../lib/i18n";

function Row({ label, children, help }: { label: string; children: ReactNode; help?: string }) {
  return (
    <div className="border-t border-line py-2">
      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm">
        {children}
        {help && <p className="mt-0.5 text-xs text-muted">{help}</p>}
      </dd>
    </div>
  );
}

function DriverList({ drivers }: { drivers: Driver[] }) {
  const { t, lang } = useI18n();
  const max = Math.max(...drivers.map((d) => Math.abs(d.shap)), 1e-9);
  return (
    <ul className="space-y-1.5">
      {drivers.map((d) => {
        const up = d.shap > 0;
        return (
          <li key={d.feature}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span>{t(`feat.${d.feature}` as Key)}</span>
              <span className="num text-xs text-muted">
                {d.value === null ? t("cell.missing") : fmt(d.value, 2, lang)}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
              <span className="relative h-1.5 flex-1 rounded bg-panel-2" aria-hidden>
                <span
                  className={`absolute top-0 h-1.5 rounded ${up ? "left-1/2 bg-accent" : "right-1/2 bg-muted"}`}
                  style={{ width: `${(Math.abs(d.shap) / max) * 50}%` }}
                />
              </span>
              <span className="num w-24 text-right">
                {up ? "▲" : "▼"} {up ? t("cell.raises") : t("cell.lowers")} {fmt(Math.abs(d.shap), 2, lang)}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

interface Props {
  drivers: Driver[] | null;
  cell: CellProps;
  cityName: string;
  allScores: (number | null)[];
  index: Index;
  onClose: () => void;
}

export function CellPanel({ cell: c, drivers, cityName, allScores, index, onClose }: Props) {
  const { t, lang } = useI18n();
  const r = rankOf(c.p_loco_lgbm, allScores);
  const sources = cellSources(c);
  return (
    <section aria-labelledby="cell-title" className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-2 border-b border-line p-3">
        <div>
          <h2 id="cell-title" className="text-base font-semibold">
            {t("cell.title")} · {cityName}
          </h2>
          <p className="num text-xs text-muted">
            {t("cell.id")} {c.h3}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label={t("cell.close")} className="rounded px-2 py-1 text-lg leading-none hover:bg-panel-2">
          ×
        </button>
      </div>
      <dl className="flex-1 overflow-y-auto px-3 pb-3">
        <Row label={t("cell.score")} help={t("cell.scoreNote")}>
          <span className="num text-2xl font-semibold text-accent">{fmt(c.p_loco_lgbm, 2, lang)}</span>
          {r && <span className="ml-2 text-xs text-muted">{t("cell.scoreRank", { rank: r.rank, of: r.of, city: cityName })}</span>}
        </Row>
        {typeof c.p_cal === "number" && (
          <Row label={t("cell.prob")} help={index.calibration_note?.[lang]}>
            <span className="num text-lg font-semibold">{fmtProb(c.p_cal, lang)}</span>
            {c.conformal_state && <p className="mt-0.5 text-sm">{t(`cell.set.${c.conformal_state}` as Key)}</p>}
          </Row>
        )}
        {typeof c.count_pred === "number" && (
          <Row label={t("cell.count")}>
            <span className="num">
              {t("cell.countValue", { n: fmt(c.count_pred, 1, lang), lo: fmt(c.count_lo, 1, lang), hi: fmt(c.count_hi, 1, lang) })}
            </span>
          </Row>
        )}
        <Row label={t("cell.labels")}>
          {c.labelled ? (
            c.n_possibly_damaged + c.n_damaged + c.n_destroyed > 0 ? (
              t("cell.graded", { d: c.n_destroyed, g: c.n_damaged, p: c.n_possibly_damaged })
            ) : (
              t("cell.noneGraded")
            )
          ) : (
            <span className="text-muted">{t("cell.unlabelled")}</span>
          )}
          <div className="mt-0.5 text-xs text-muted">
            {t("cell.buildings")}: <span className="num">{fmtInt(c.n_buildings_analysed, lang)}</span>
          </div>
        </Row>
        <Row label={t("cell.microsoft")}>
          {(c.ms_frac_valid ?? 0) > 0
            ? t("cell.msCoverage", {
                n: fmtInt(c.ms_n_damaged, lang),
                total: fmtInt(c.ms_n_buildings, lang),
                pct: fmtPct(c.ms_frac_valid, lang),
              })
            : <span className="text-muted">{t("cell.msNone")}</span>}
        </Row>
        <Row label={t("cell.shaking")}>
          {t("cell.shakingValue", {
            roman: mmiRoman(c.mmi),
            mmi: fmt(c.mmi, 1, lang),
            sd: fmt(c.mmi_std, 2, lang),
            pga: fmt(c.pga_pctg, 0, lang),
          })}
        </Row>
        <Row label={t("cell.sdi")} help={t("cell.sdiHelp")}>
          <span className="num">{fmt(c.sdi, 2, lang)}</span>
        </Row>
        <Row label={t("cell.s1")}>{t("cell.s1Value", { lr: fmt(c.s1_vv_lr_mean, 2, lang), z: fmt(c.s1_vv_absz_mean, 2, lang) })}</Row>
        <Row label={t("cell.s2")}>{t("cell.s2Value", { pct: fmtPct(c.s2_valid_frac, lang) })}</Row>
        <Row label={t("cell.drivers")} help={drivers ? t("cell.driversNote") : undefined}>
          {drivers ? <DriverList drivers={drivers} /> : <span className="text-muted">{t("cell.driversPending")}</span>}
        </Row>
        <Row label={t("cell.sources")}>
          <ul className="space-y-0.5">
            {sources.map((id) => {
              const s = index.sources.find((x) => x.id === id);
              return s ? (
                <li key={id}>
                  <a href={s.url} className="text-accent underline">
                    {s.name}
                  </a>{" "}
                  <span className="text-xs text-muted">({s.license})</span>
                </li>
              ) : null;
            })}
          </ul>
        </Row>
      </dl>
    </section>
  );
}
