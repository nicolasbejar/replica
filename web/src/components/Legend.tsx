import { CONFORMAL_COLORS, GRADE_COLORS, MICROSOFT_COLOR, NO_DATA } from "../lib/colors";
import type { Imagery as ImageryMeta } from "../lib/data";
import { CELL_LAYERS, type ExplorerState } from "../lib/explorer";
import { fmt } from "../lib/format";
import { useI18n } from "../lib/i18n";

function Bar({ palette }: { palette: string[] }) {
  return <div className="h-2.5 rounded-sm" style={{ background: `linear-gradient(to right, ${palette.join(",")})` }} aria-hidden />;
}

export function Legend({ state, imagery }: { state: ExplorerState; imagery: ImageryMeta | null }) {
  const { t, lang } = useI18n();
  const def = CELL_LAYERS.find((l) => l.id === state.layer);
  return (
    <div className="space-y-3 text-xs" aria-label={t("legend.title")}>
      {def && state.imagery !== "swipe" && (
        <div>
          <div className="mb-1 font-medium text-ink">{t(def.label)}</div>
          <Bar palette={def.scale.palette} />
          <div className="num mt-0.5 flex justify-between text-muted">
            <span>{fmt(def.scale.domain[0], def.digits, lang)} · {t("legend.low")}</span>
            <span>{t("legend.high")} · {fmt(def.scale.domain[1], def.digits, lang)}</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-muted">
            <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: NO_DATA }} aria-hidden />
            {t("legend.noData")}
          </div>
          {def.note && <p className="mt-1 text-muted">{t(def.note)}</p>}
        </div>
      )}
      {(state.imagery === "before" || state.imagery === "after" || state.imagery === "swipe") && imagery?.s2 && (
        <div>
          <div className="mb-1 font-medium text-ink">{t("legend.s2.title")}</div>
          <p className="text-muted">
            {t("legend.s2.text", { before: imagery.s2.before_scenes.length, after: imagery.s2.after_scenes.length })}
          </p>
        </div>
      )}
      {state.imagery === "s1" && imagery?.s1 && (
        <div>
          <div className="mb-1 font-medium text-ink">{t("explorer.imagery.s1")}</div>
          <Bar palette={imagery.s1.palette} />
          <div className="num mt-0.5 flex justify-between text-muted">
            <span>−{imagery.s1.clip_db} dB · {t("legend.s1.loss")}</span>
            <span>0</span>
            <span>{t("legend.s1.gain")} · +{imagery.s1.clip_db} dB</span>
          </div>
          <p className="mt-1 text-muted">{t("legend.s1.note")}</p>
        </div>
      )}
      {state.layer === "uncertainty" && state.imagery !== "swipe" && (
        <div>
          <div className="mb-1 font-medium text-ink">{t("legend.uncertainty.title")}</div>
          <ul className="space-y-0.5">
            {(["damage", "uncertain", "no_damage"] as const).map((k) => (
              <li key={k} className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: CONFORMAL_COLORS[k] }} aria-hidden />
                {t(`legend.uncertainty.${k}`)}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-muted">{t("legend.uncertainty.note")}</p>
        </div>
      )}
      {state.overlays.includes("labels") && (
        <div>
          <div className="mb-1 font-medium text-ink">{t("legend.labels")}</div>
          <ul className="space-y-0.5">
            {(["Destroyed", "Damaged", "Possibly damaged"] as const).map((g, i) => (
              <li key={g} className="flex items-center gap-2">
                <span
                  className="inline-block rounded-full border border-bg"
                  style={{ background: GRADE_COLORS[g], width: 12 - i * 2, height: 12 - i * 2 }}
                  aria-hidden
                />
                {t(`grade.${g}`)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {state.overlays.includes("microsoft") && (
        <div className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: MICROSOFT_COLOR }} aria-hidden />
          {t("legend.microsoft")}
        </div>
      )}
    </div>
  );
}
