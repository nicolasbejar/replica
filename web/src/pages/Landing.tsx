import { useEffect, useMemo, useState } from "react";
import { Bubbles, Card, DotMatrix, Donut, Kpi, MiniStat, Segmented, type Bubble } from "../components/Dash";
import { Icon } from "../components/Icon";
import { QuakeReplay } from "../components/QuakeReplay";
import { PageHeader } from "../components/Shell";
import type { CellCollection, CellProps, Index } from "../lib/data";
import { checkCells, fetchJson } from "../lib/data";
import { fmt, fmtInt, fmtInterval, fmtPct } from "../lib/format";
import { useI18n, type Key } from "../lib/i18n";

type Grade = "all" | "destroyed" | "damaged" | "possibly";

const gradeCount = (c: Index["cities"][number], g: Grade) =>
  g === "destroyed" ? c.n_destroyed : g === "damaged" ? c.n_damaged : g === "possibly" ? c.n_possibly_damaged : c.n_graded_buildings;

/** Nice axis ticks for the dot matrix (top first). */
function ticks(max: number): string[] {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((s) => s * 4 >= max) ?? Math.ceil(max / 4);
  return [4, 3, 2, 1, 0].map((i) => String(i * step));
}

function Guide({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const h = index.headline;
  const worst = [...index.cities].sort((a, b) => a.loco_auc_confirmed.value - b.loco_auc_confirmed.value)[0]!;
  const qs: { q: Key; a: string }[] = [
    {
      q: "guide.q1",
      a: t("guide.a1", {
        city: worst.name,
        auc: fmtInterval(worst.loco_auc_confirmed, 2, lang),
        capture: h.capture_top20 ? fmtPct(h.capture_top20.worst_value, lang) : "—",
      }),
    },
    { q: "guide.q2", a: t("guide.a2") },
    { q: "guide.q3", a: t("guide.a3", { n: index.sources.length }) },
    { q: "guide.q4", a: t("guide.a4") },
  ];
  const [asked, setAsked] = useState(0);
  const cur = qs[asked]!;
  return (
    <Card
      delay={150}
      title={
        <span className="flex items-center gap-2">
          <span className="promo flex h-6 w-6 items-center justify-center !rounded-md text-white" aria-hidden>
            <Icon name="spark" className="h-3.5 w-3.5" />
          </span>
          {t("guide.title")}
        </span>
      }
      bodyClass="flex flex-col"
    >
      <div className="flex-1 space-y-3" aria-live="polite">
        <div className="flex justify-end">
          <p key={`q${asked}`} className="callout-in max-w-[85%] rounded-xl rounded-br-sm bg-[#111214] px-3 py-2 text-[12.5px] text-white">
            {t(cur.q)}
          </p>
        </div>
        <p key={`a${asked}`} className="callout-in max-w-[92%] rounded-xl rounded-bl-sm bg-panel-2 px-3 py-2 text-[12.5px] leading-relaxed text-ink" style={{ animationDelay: "250ms" }}>
          {cur.a}
        </p>
      </div>
      <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {qs.map((x, i) => (
          <button
            key={x.q}
            type="button"
            aria-pressed={i === asked}
            onClick={() => setAsked(i)}
            className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-[12px] ${i === asked ? "border-ink/20 bg-panel-2 text-ink" : "border-line text-muted hover:text-ink"}`}
          >
            {t(x.q)}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted">{t("guide.note")}</p>
    </Card>
  );
}

export default function Landing({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const h = index.headline;
  const [grade, setGrade] = useState<Grade>("all");
  const [donutCity, setDonutCity] = useState<string>("all");
  const [cells, setCells] = useState<{ city: string; p: CellProps }[] | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all(index.cities.map((c) => fetchJson<CellCollection>(`${c.id}/cells.geojson`, checkCells).then((x) => x.features.map((f) => ({ city: c.id, p: f.properties })))))
      .then((all) => live && setCells(all.flat()))
      .catch(() => live && setCells([]));
    return () => {
      live = false;
    };
  }, [index]);

  const nCells = index.cities.reduce((s, c) => s + c.n_cells, 0);
  const n3d = index.cities.reduce((s, c) => s + c.n_buildings3d, 0);
  const n3dKnown = index.cities.reduce((s, c) => s + c.n_buildings3d_height_known, 0);
  const cityName = (id: string) => index.cities.find((c) => c.id === id)?.name ?? id;

  const columns = index.cities.map((c) => ({ label: c.name, value: gradeCount(c, grade), tip: fmtInt(gradeCount(c, grade), lang) }));
  const maxCol = Math.max(...columns.map((c) => c.value));
  const donutSrc = donutCity === "all" ? null : index.cities.find((c) => c.id === donutCity)!;
  const dSum = (k: "n_destroyed" | "n_damaged" | "n_possibly_damaged") => (donutSrc ? donutSrc[k] : index.cities.reduce((s, c) => s + c[k], 0));

  const bubbles: Bubble[] = useMemo(() => {
    if (!cells) return [];
    return cells
      .filter((c) => typeof c.p.count_pred === "number")
      .sort((a, b) => b.p.count_pred! - a.p.count_pred!)
      .slice(0, 7)
      .map(({ city, p }) => {
        const graded = p.n_destroyed + p.n_damaged + p.n_possibly_damaged;
        return {
          id: p.h3,
          title: cityName(city),
          value: fmt(p.count_pred, 1, lang),
          sub: `90%: ${fmt(p.count_lo, 1, lang)}–${fmt(p.count_hi, 1, lang)}`,
          size: p.count_pred!,
          tone: graded > 0 ? "peach" : "blue",
          onClick: () => (window.location.hash = `#/explorer?city=${city}&layer=count&cell=${p.h3}`),
          ariaLabel: t("bubbles.aria", { city: cityName(city), v: fmt(p.count_pred, 1, lang), g: graded }),
        } satisfies Bubble;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, lang]);

  return (
    <section id="overview" aria-labelledby="overview-title" className="scroll-mt-4">
      <PageHeader
        crumb={t("nav.home")}
        title={<span id="overview-title">{t("landing.hello", { mag: fmt(index.event.magnitude, 1, lang) })}</span>}
        subtitle={t("landing.p1", { mag: fmt(index.event.magnitude, 1, lang), km: fmt(index.event.depth_km, 0, lang) })}
        action={
          <a href="#/explorer" className="btn-dark flex h-9 items-center gap-1.5 px-3.5 text-[13px]">
            {t("landing.cta")} <Icon name="arrow" className="h-3.5 w-3.5" />
          </a>
        }
      />

      <div className="space-y-4 px-5 pb-10 md:px-8">
        <QuakeReplay index={index} />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" role="group" aria-label={t("landing.keyNumbers")}>
          <Kpi
            icon="building"
            label={t("kpi.graded")}
            value={fmtInt(h.graded_buildings, lang)}
            sub={t("landing.kpi1sub", { n: h.n_cities })}
            trend={{ text: t("landing.kpi1trend", { n: fmtInt(index.cities.reduce((s, c) => s + c.n_destroyed, 0), lang) }), good: null }}
          />
          <Kpi
            delay={80}
            icon="grid"
            label={t("kpi.cells")}
            value={fmtInt(h.labelled_cells, lang)}
            sub={t("landing.kpi2sub", { n: fmtInt(nCells, lang) })}
            trend={{ text: t("landing.kpi2trend"), good: null }}
          />
          <Kpi
            delay={160}
            icon="target"
            label={t("kpi.auc")}
            value={fmt(h.loco_macro_auc_confirmed.value, 2, lang)}
            sub={fmtInterval(h.loco_macro_auc_confirmed, 2, lang).replace(/^[^[]*/, "")}
            trend={{ text: t("landing.kpi3trend"), good: h.loco_macro_auc_confirmed.ci95[0] > 0.5 }}
          />
          {h.capture_top20 && (
            <Kpi
              delay={240}
              icon="list"
              label={t("landing.kpi4label", { share: fmtPct(h.capture_top20.share_of_cells, lang) })}
              value={fmtPct(h.capture_top20.model_expected_count, lang)}
              sub={t("landing.kpi4sub", { r: fmtPct(h.capture_top20.share_of_cells, lang) })}
              trend={{ text: t("landing.kpi4trend", { city: cityName(h.capture_top20.worst_city), v: fmtPct(h.capture_top20.worst_value, lang) }), good: false }}
            />
          )}
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Card
            title={t("dash.byCity")}
            action={
              <Segmented<Grade>
                label={t("dash.gradeFilter")}
                value={grade}
                onChange={setGrade}
                options={[
                  { id: "all", label: t("dash.all") },
                  { id: "destroyed", label: t("grade.Destroyed") },
                  { id: "damaged", label: t("grade.Damaged") },
                  { id: "possibly", label: t("dash.possibly") },
                ]}
              />
            }
          >
            <DotMatrix key={grade} label={t("dash.byCity")} columns={columns} axis={ticks(maxCol)} />
          </Card>
          <Card
            delay={100}
            title={t("dash.grades")}
            action={
              <Segmented<string>
                label={t("explorer.city")}
                value={donutCity}
                onChange={setDonutCity}
                options={[{ id: "all", label: t("dash.all") }, ...index.cities.map((c) => ({ id: c.id, label: c.name.slice(0, 4) + (c.name.length > 4 ? "." : "") }))]}
              />
            }
          >
            <Donut
              key={donutCity}
              label={t("dash.grades")}
              total={fmtInt(dSum("n_destroyed") + dSum("n_damaged") + dSum("n_possibly_damaged"), lang)}
              totalLabel={donutSrc ? donutSrc.name : t("dash.allCities")}
              format={(x) => fmtPct(x, lang)}
              segments={[
                { label: t("grade.Destroyed"), value: dSum("n_destroyed"), color: "#0a2b66", color2: "#f6c48e" },
                { label: t("grade.Damaged"), value: dSum("n_damaged"), color: "#2f78b8" },
                { label: t("grade.Possibly damaged"), value: dSum("n_possibly_damaged"), color: "#8cc3e6" },
              ]}
            />
          </Card>
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <MiniStat icon="grid" label={t("kpi.cells")} value={`${fmtInt(h.labelled_cells, lang)} / ${fmtInt(nCells, lang)}`} share={h.labelled_cells / nCells} />
              <MiniStat
                delay={80}
                icon="cube"
                label={t("kpi.b3d")}
                value={t("dash.heightKnown", { n: fmtInt(n3d, lang), pct: fmtPct(n3dKnown / Math.max(1, n3d), lang) })}
                share={n3dKnown / Math.max(1, n3d)}
              />
            </div>
            <Card
              delay={120}
              title={t("bubbles.title")}
              action={
                <a href="#/priorities" className="btn-light flex h-7 w-7 items-center justify-center" aria-label={t("landing.ctaPriorities")}>
                  <Icon name="chevron" className="h-3.5 w-3.5" />
                </a>
              }
            >
              {bubbles.length ? <Bubbles label={t("bubbles.title")} items={bubbles} /> : <p className="text-[13px] text-muted">{t("explorer.loading")}</p>}
              <div className="mt-2 flex flex-wrap gap-4 text-[11.5px] text-muted">
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#f9d3a8]" aria-hidden />{t("bubbles.peach")}</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#bcdcf1]" aria-hidden />{t("bubbles.blue")}</span>
              </div>
            </Card>
          </div>
          <Guide index={index} />
        </div>

        <Card title={t("landing.findings")} delay={60}>
          <ol className="grid gap-3 md:grid-cols-2">
            {[t("landing.f1"), t("landing.f2"), t("landing.f3"),
              ...(h.capture_top20
                ? [t("landing.f4", {
                    model: fmtPct(h.capture_top20.model_expected_count, lang),
                    share: fmtPct(h.capture_top20.share_of_cells, lang),
                    exposure: fmtPct(h.capture_top20.baseline_exposure_buildings, lang),
                    worst: fmtPct(h.capture_top20.worst_value, lang),
                    city: cityName(h.capture_top20.worst_city),
                  })]
                : []),
              t("landing.f5")].map((f, i) => (
              <li key={i} className="flex gap-3 text-[13.5px] text-ink/90">
                <span className="num mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-panel-2 text-[11px] font-semibold text-ink">{i + 1}</span>
                <span>{f}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </section>
  );
}
