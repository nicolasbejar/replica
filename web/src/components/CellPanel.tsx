import type { ReactNode } from "react";
import type { CellProps, Index } from "../lib/data";
import { cellSources } from "../lib/explorer";
import { fmt, fmtInt, fmtPct, mmiRoman, rankOf } from "../lib/format";
import { useI18n } from "../lib/i18n";

function Row({ label, children, help }: { label: string; children: ReactNode; help?: string }) {
  return (
    <div className="border-t border-line py-2">
      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
      {help && <p className="mt-0.5 text-xs text-muted">{help}</p>}
    </div>
  );
}

interface Props {
  cell: CellProps;
  cityName: string;
  allScores: (number | null)[];
  index: Index;
  onClose: () => void;
}

export function CellPanel({ cell: c, cityName, allScores, index, onClose }: Props) {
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
        <Row label={t("cell.drivers")}>
          <span className="text-muted">{t("cell.driversPending")}</span>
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
