import { maplibregl } from "../lib/maplibre";
import { useEffect, useRef } from "react";
import { HexHero } from "../components/HexHero";
import type { Index } from "../lib/data";
import { dataUrl } from "../lib/data";
import { fmt, fmtInt, fmtInterval, fmtPct } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { LIGHT_BASEMAP_URL, loadBasemapStyle, prefersReducedMotion } from "../lib/mapStyle";

const d = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

/** Where it happened: epicentre, ShakeMap contours and the five cities, on a light basemap. */
function EventMap({ index }: { index: Index }) {
  const ref = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    if (!ref.current) return;
    let map: maplibregl.Map | null = null;
    let cancelled = false;
    let started = false;
    // Only start the fly-in once the card is on screen.
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting) || started) return;
      started = true;
      io.disconnect();
      loadBasemapStyle(LIGHT_BASEMAP_URL).then((style) => {
        if (cancelled || !ref.current) return;
        map = new maplibregl.Map({
          container: ref.current,
          style,
          center: [-74.0, 4.5],
          zoom: 4.6,
          interactive: false,
          attributionControl: { compact: true },
        });
        const m = map;
        m.on("load", () => {
          m.addSource("mmi", { type: "geojson", data: dataUrl("shakemap_mmi.geojson") });
          m.addLayer({ id: "mmi", type: "line", source: "mmi", paint: { "line-color": "#6544e0", "line-opacity": 0.7, "line-width": 1.2 } });
          m.addLayer({
            id: "mmi-label",
            type: "symbol",
            source: "mmi",
            layout: { "symbol-placement": "line", "text-field": ["concat", "MMI ", ["get", "mmi"]], "text-size": 10, "text-font": ["Noto Sans Regular"] },
            paint: { "text-color": "#4a2fb8", "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
          });
          const el = document.createElement("div");
          el.className = "epicenter";
          el.setAttribute("role", "img");
          el.setAttribute("aria-label", t("landing.epicenter"));
          new maplibregl.Marker({ element: el }).setLngLat(index.event.epicenter).addTo(m);
          for (const c of index.cities) {
            const [x0, y0, x1, y1] = c.bbox;
            const lab = document.createElement("div");
            lab.className = "rounded-full border border-line bg-panel/90 px-2 py-0.5 text-[11px] font-medium text-ink shadow-sm";
            lab.textContent = c.name;
            new maplibregl.Marker({ element: lab }).setLngLat([(x0 + x1) / 2, (y0 + y1) / 2]).addTo(m);
          }
          const target = { center: [-76.3, 4.4] as [number, number], zoom: 6.5 };
          if (prefersReducedMotion()) m.jumpTo(target);
          else m.flyTo({ ...target, duration: 4500, essential: false });
        });
      });
    });
    io.observe(ref.current);
    return () => {
      cancelled = true;
      io.disconnect();
      map?.remove();
    };
  }, [index, t]);
  return (
    <figure className="card reveal overflow-hidden" aria-label={t("landing.mapLabel")}>
      <div ref={ref} className="h-80 w-full md:h-96" />
      <figcaption className="border-t border-line px-4 py-3 text-xs text-muted">{t("landing.mapCaption")}</figcaption>
    </figure>
  );
}

function Stat({ value, label, note, delay }: { value: string; label: string; note?: string; delay: number }) {
  return (
    <div className="card reveal p-5" style={d(delay)}>
      <div className="num text-2xl font-semibold tracking-tight text-ink md:text-3xl">{value}</div>
      <div className="mt-1.5 text-sm text-muted">{label}</div>
      {note && <div className="mt-2 border-t border-line pt-2 text-xs text-muted">{note}</div>}
    </div>
  );
}

/** Per-city out-of-city AUC: one dot and its 95% interval per city, chance line at 0.5. */
function PerCityChart({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const x = (v: number) => `${(v * 100).toFixed(2)}%`;
  return (
    <figure className="card reveal p-5" style={d(120)}>
      <figcaption className="mb-4 text-sm font-medium text-ink">{t("landing.perCity")}</figcaption>
      <ul className="space-y-3">
        {index.cities.map((c, i) => {
          const a = c.loco_auc_confirmed;
          return (
            <li key={c.id} className="grid grid-cols-[6.5rem_1fr_7.5rem] items-center gap-2 text-sm">
              <span className="truncate">{c.name}</span>
              <span className="relative h-6 rounded-full bg-panel-2" title={`${c.name}: ${fmtInterval(a, 2, lang)}`}>
                <span className="absolute inset-y-0 left-1/2 border-l border-dashed border-muted/60" aria-hidden />
                <span
                  className="anim-bar absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-accent/30"
                  style={{ left: x(a.ci95[0]), width: `${((a.ci95[1] - a.ci95[0]) * 100).toFixed(2)}%`, ...d(300 + i * 90), ["--origin" as string]: "center" }}
                  aria-hidden
                />
                <span
                  className="anim-dot absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_0_3px_white,0_0_12px_rgba(101,68,224,0.6)]"
                  style={{ ["--from" as string]: "50%", ["--to" as string]: x(a.value), ...d(300 + i * 90) }}
                  aria-hidden
                />
              </span>
              <span className="num text-right text-xs text-muted">{fmtInterval(a, 2, lang)}</span>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 grid grid-cols-[6.5rem_1fr_7.5rem] gap-2 text-[11px] text-muted" aria-hidden>
        <span />
        <span className="num flex justify-between">
          <span>0</span>
          <span>0.5</span>
          <span>1</span>
        </span>
        <span />
      </div>
    </figure>
  );
}

function Step({ n, title, text, href, cta, delay }: { n: number; title: string; text: string; href: string; cta: string; delay: number }) {
  return (
    <li className="card reveal group flex flex-col p-5 transition-transform hover:-translate-y-0.5" style={d(delay)}>
      <span className="num flex h-8 w-8 items-center justify-center rounded-full bg-panel-2 text-sm font-semibold text-accent" aria-hidden>
        {n}
      </span>
      <h3 className="mt-3 font-semibold">{title}</h3>
      <p className="mt-1 flex-1 text-sm text-muted">{text}</p>
      <a href={href} className="mt-4 text-sm font-semibold text-accent">
        {cta} <span className="inline-block transition-transform group-hover:translate-x-1">→</span>
      </a>
    </li>
  );
}

export default function Landing({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const h = index.headline;
  const worst = [...index.cities].sort((a, b) => a.loco_auc_confirmed.value - b.loco_auc_confirmed.value)[0]!;
  const findings = [
    t("landing.f1"),
    t("landing.f2"),
    t("landing.f3"),
    ...(h.capture_top20
      ? [
          t("landing.f4", {
            model: fmtPct(h.capture_top20.model_expected_count, lang),
            share: fmtPct(h.capture_top20.share_of_cells, lang),
            exposure: fmtPct(h.capture_top20.baseline_exposure_buildings, lang),
            worst: fmtPct(h.capture_top20.worst_value, lang),
            city: index.cities.find((c) => c.id === h.capture_top20!.worst_city)?.name ?? h.capture_top20.worst_city,
          }),
        ]
      : []),
    t("landing.f5"),
  ];
  return (
    <section id="overview" aria-labelledby="overview-title" className="grid-bg scroll-mt-20">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-6 pb-6 pt-10 md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] md:pt-16">
        <div className="flex flex-col gap-5">
          <div className="enter flex flex-wrap gap-2" style={d(0)}>
            <span className="rounded-full border border-accent-2/30 bg-accent-2/10 px-3 py-1 text-xs font-semibold text-accent-2">
              {t("landing.kicker")}
            </span>
            <span className="rounded-full border border-line bg-panel px-3 py-1 text-xs font-medium text-muted">{t("banner.short")}</span>
          </div>
          <h1 id="overview-title" className="enter text-4xl font-bold leading-[1.08] tracking-tight md:text-5xl" style={d(80)}>
            {t("app.name")}{" "}
            <span className="bg-gradient-to-r from-accent to-accent-2 bg-clip-text text-transparent">·</span>{" "}
            <span className="font-semibold text-ink/80">{t("landing.title")}</span>
          </h1>
          <p className="enter text-lg leading-relaxed text-ink/85" style={d(160)}>
            {t("landing.p1", { mag: fmt(index.event.magnitude, 1, lang), km: fmt(index.event.depth_km, 0, lang) })}
          </p>
          <p className="enter leading-relaxed text-muted" style={d(220)}>
            {t("landing.what", { n: index.cities.length })}
          </p>
          <div className="enter flex flex-wrap gap-3 pt-1" style={d(300)}>
            <a href="#/explorer" className="btn-gradient rounded-xl px-5 py-2.5 font-semibold">
              {t("landing.cta")} ↗
            </a>
            <a href="#/priorities" className="rounded-xl border border-line bg-panel px-5 py-2.5 font-semibold hover:bg-panel-2">
              {t("landing.ctaPriorities")}
            </a>
          </div>
        </div>
        <div className="float-y">
          <HexHero index={index} />
        </div>
      </div>

      <div className="mx-auto max-w-6xl space-y-14 px-6 py-12">
        <div className="grid gap-4 md:grid-cols-3" role="group" aria-label={t("landing.keyNumbers")}>
          <Stat delay={0} value={fmtInt(h.graded_buildings, lang)} label={t("landing.stat1.label", { n: h.n_cities })} />
          <Stat delay={100} value={fmtInt(h.labelled_cells, lang)} label={t("landing.stat2.label")} />
          <Stat
            delay={200}
            value={fmtInterval(h.loco_macro_auc_confirmed, 2, lang)}
            label={t("landing.stat3.label")}
            note={t("landing.stat3.note", { city: worst.name, auc: fmt(worst.loco_auc_confirmed.value, 2, lang) })}
          />
        </div>

        <div>
          <h2 className="reveal mb-5 text-2xl font-bold tracking-tight">{t("landing.howTitle")}</h2>
          <ol className="grid gap-4 md:grid-cols-3">
            <Step delay={0} n={1} title={t("landing.how1.title")} text={t("landing.how1.text")} href="#/explorer" cta={t("landing.cta")} />
            <Step delay={110} n={2} title={t("landing.how2.title")} text={t("landing.how2.text")} href="#/priorities" cta={t("landing.ctaPriorities")} />
            <Step delay={220} n={3} title={t("landing.how3.title")} text={t("landing.how3.text")} href="#/validation" cta={t("landing.ctaValidation")} />
          </ol>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="reveal">
            <h2 className="mb-4 text-2xl font-bold tracking-tight">{t("landing.findings")}</h2>
            <ol className="space-y-3">
              {findings.map((f, i) => (
                <li key={i} className="reveal flex gap-3 text-ink/90" style={d(120 + i * 90)}>
                  <span className="num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-panel-2 text-xs font-semibold text-accent">
                    {i + 1}
                  </span>
                  <span>{f}</span>
                </li>
              ))}
            </ol>
            <a className="mt-4 inline-block text-sm font-semibold text-accent" href="#/validation">
              {t("landing.ctaValidation")} →
            </a>
          </div>
          <div className="space-y-6">
            <PerCityChart index={index} />
          </div>
        </div>

        <div>
          <h2 className="reveal mb-5 text-2xl font-bold tracking-tight">{t("landing.mapTitle")}</h2>
          <EventMap index={index} />
        </div>
      </div>
    </section>
  );
}
