import { maplibregl } from "../lib/maplibre";
import { useEffect, useRef } from "react";
import type { Index } from "../lib/data";
import { dataUrl } from "../lib/data";
import { fmt, fmtInt, fmtInterval, fmtPct } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { loadBasemapStyle, prefersReducedMotion } from "../lib/mapStyle";

function HeroMap({ index }: { index: Index }) {
  const ref = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    if (!ref.current) return;
    let map: maplibregl.Map | null = null;
    let cancelled = false;
    loadBasemapStyle().then((style) => {
      if (cancelled || !ref.current) return;
      map = new maplibregl.Map({
        container: ref.current,
        style,
        center: [-74.0, 4.5],
        zoom: 4.3,
        interactive: false,
        attributionControl: { compact: true },
      });
      const m = map;
      m.on("load", () => {
        m.addSource("mmi", { type: "geojson", data: dataUrl("shakemap_mmi.geojson") });
        m.addLayer({
          id: "mmi",
          type: "line",
          source: "mmi",
          paint: { "line-color": "#ffd84d", "line-opacity": 0.55, "line-width": 1 },
        });
        m.addLayer({
          id: "mmi-label",
          type: "symbol",
          source: "mmi",
          layout: { "symbol-placement": "line", "text-field": ["concat", "MMI ", ["get", "mmi"]], "text-size": 10, "text-font": ["Noto Sans Regular"] },
          paint: { "text-color": "#ffd84d", "text-halo-color": "#070b14", "text-halo-width": 1.5 },
        });
        const el = document.createElement("div");
        el.className = "epicenter";
        el.setAttribute("role", "img");
        el.setAttribute("aria-label", t("landing.epicenter"));
        new maplibregl.Marker({ element: el }).setLngLat(index.event.epicenter).addTo(m);
        for (const c of index.cities) {
          const [x0, y0, x1, y1] = c.bbox;
          const lab = document.createElement("div");
          lab.className = "rounded bg-panel/80 px-1.5 py-0.5 text-[11px] text-ink border border-line";
          lab.textContent = c.name;
          new maplibregl.Marker({ element: lab }).setLngLat([(x0 + x1) / 2, (y0 + y1) / 2]).addTo(m);
        }
        const target = { center: [-76.4, 4.4] as [number, number], zoom: 6.6 };
        if (prefersReducedMotion()) m.jumpTo(target);
        else m.flyTo({ ...target, duration: 5000, essential: false });
      });
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [index, t]);
  return (
    <section aria-label={t("landing.mapLabel")} className="h-[42vh] min-h-72 w-full md:h-full">
      <div ref={ref} className="h-full w-full" />
    </section>
  );
}

function Stat({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-4">
      <div className="num text-3xl font-semibold text-accent">{value}</div>
      <div className="mt-1 text-sm text-ink">{label}</div>
      {note && <div className="mt-1 text-xs text-muted">{note}</div>}
    </div>
  );
}

/** Per-city out-of-city AUC: one dot and its 95% interval per city, chance line at 0.5. */
function PerCityChart({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const x = (v: number) => `${(v * 100).toFixed(2)}%`;
  return (
    <figure className="rounded-lg border border-line bg-panel p-4">
      <figcaption className="mb-3 text-sm text-muted">{t("landing.perCity")}</figcaption>
      <ul className="space-y-2">
        {index.cities.map((c) => {
          const a = c.loco_auc_confirmed;
          return (
            <li key={c.id} className="grid grid-cols-[7rem_1fr_7.5rem] items-center gap-2 text-sm">
              <span className="truncate">{c.name}</span>
              <span className="relative h-5" title={`${c.name}: ${fmtInterval(a, 2, lang)}`}>
                <span className="absolute inset-y-0 left-1/2 border-l border-dashed border-muted/60" aria-hidden />
                <span
                  className="absolute top-1/2 h-0.5 -translate-y-1/2 rounded bg-ink/60"
                  style={{ left: x(a.ci95[0]), width: `${((a.ci95[1] - a.ci95[0]) * 100).toFixed(2)}%` }}
                  aria-hidden
                />
                <span
                  className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-panel"
                  style={{ left: x(a.value) }}
                  aria-hidden
                />
              </span>
              <span className="num text-right text-xs text-muted">{fmtInterval(a, 2, lang)}</span>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 grid grid-cols-[7rem_1fr_7.5rem] gap-2 text-[11px] text-muted" aria-hidden>
        <span />
        <span className="flex justify-between num">
          <span>0</span>
          <span>0.5</span>
          <span>1</span>
        </span>
        <span />
      </div>
    </figure>
  );
}

function Step({ n, title, text, href, cta }: { n: number; title: string; text: string; href: string; cta: string }) {
  return (
    <li className="flex flex-col rounded-lg border border-line bg-panel p-5">
      <span className="num flex h-7 w-7 items-center justify-center rounded-full border border-accent text-sm text-accent" aria-hidden>
        {n}
      </span>
      <h3 className="mt-3 font-semibold">{title}</h3>
      <p className="mt-1 flex-1 text-sm text-ink/80">{text}</p>
      <a href={href} className="mt-4 text-sm font-semibold text-accent hover:underline">
        {cta} →
      </a>
    </li>
  );
}

export default function Landing({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const h = index.headline;
  const worst = [...index.cities].sort((a, b) => a.loco_auc_confirmed.value - b.loco_auc_confirmed.value)[0]!;
  return (
    <section id="overview" aria-labelledby="overview-title" className="grid-bg scroll-mt-20">
      <div className="grid md:min-h-[68vh] md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex flex-col justify-center gap-5 p-6 md:p-10">
          <p className="num text-xs uppercase tracking-widest text-accent">{t("landing.kicker")}</p>
          <h1 id="overview-title" className="text-3xl font-bold leading-tight md:text-4xl">
            {t("landing.title")}
          </h1>
          <p className="text-lg text-ink/90">
            {t("landing.p1", { mag: fmt(index.event.magnitude, 1, lang), km: fmt(index.event.depth_km, 0, lang) })}
          </p>
          <p className="text-ink/80">{t("landing.what", { n: index.cities.length })}</p>
          <div className="flex flex-wrap gap-3 pt-1">
            <a href="#/explorer" className="rounded bg-accent px-4 py-2 font-semibold text-bg hover:brightness-110">
              {t("landing.cta")}
            </a>
            <a href="#/priorities" className="rounded border border-line px-4 py-2 hover:bg-panel-2">
              {t("landing.ctaPriorities")}
            </a>
          </div>
        </div>
        <HeroMap index={index} />
      </div>

      <div className="mx-auto max-w-6xl space-y-10 px-6 py-10">
        <div className="grid gap-4 md:grid-cols-3" role="group" aria-label={t("landing.keyNumbers")}>
          <Stat value={fmtInt(h.graded_buildings, lang)} label={t("landing.stat1.label", { n: h.n_cities })} />
          <Stat value={fmtInt(h.labelled_cells, lang)} label={t("landing.stat2.label")} />
          <Stat
            value={fmtInterval(h.loco_macro_auc_confirmed, 2, lang)}
            label={t("landing.stat3.label")}
            note={t("landing.stat3.note", { city: worst.name, auc: fmt(worst.loco_auc_confirmed.value, 2, lang) })}
          />
        </div>

        <div>
          <h2 className="mb-4 text-xl font-semibold">{t("landing.howTitle")}</h2>
          <ol className="grid gap-4 md:grid-cols-3">
            <Step n={1} title={t("landing.how1.title")} text={t("landing.how1.text")} href="#/explorer" cta={t("landing.cta")} />
            <Step n={2} title={t("landing.how2.title")} text={t("landing.how2.text")} href="#/priorities" cta={t("landing.ctaPriorities")} />
            <Step n={3} title={t("landing.how3.title")} text={t("landing.how3.text")} href="#/validation" cta={t("landing.ctaValidation")} />
          </ol>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h2 className="mb-3 text-xl font-semibold">{t("landing.findings")}</h2>
            <ul className="list-disc space-y-2 pl-5 text-ink/90">
              <li>{t("landing.f1")}</li>
              <li>{t("landing.f2")}</li>
              <li>{t("landing.f3")}</li>
              {h.capture_top20 && (
                <li>
                  {t("landing.f4", {
                    model: fmtPct(h.capture_top20.model_expected_count, lang),
                    share: fmtPct(h.capture_top20.share_of_cells, lang),
                    exposure: fmtPct(h.capture_top20.baseline_exposure_buildings, lang),
                    worst: fmtPct(h.capture_top20.worst_value, lang),
                    city: index.cities.find((c) => c.id === h.capture_top20!.worst_city)?.name ?? h.capture_top20.worst_city,
                  })}
                </li>
              )}
              <li>
                {t("landing.f5")}{" "}
                <a className="text-accent underline" href="#/validation">{t("landing.ctaValidation")}</a>
              </li>
            </ul>
          </div>
          <PerCityChart index={index} />
        </div>
      </div>
    </section>
  );
}
