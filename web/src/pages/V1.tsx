import type { Index } from "../lib/data";
import { fmtInterval, fmtPct } from "../lib/format";
import { useI18n, type Key } from "../lib/i18n";

const FAILURES: { failed: Key; now: Key; link: string; linkLabel: Key }[] = [
  { failed: "v1.f1.failed", now: "v1.f1.now", link: "#/validation", linkLabel: "nav.validation" },
  { failed: "v1.f2.failed", now: "v1.f2.now", link: "#/explorer?layer=uncertainty", linkLabel: "nav.explorer" },
  { failed: "v1.f3.failed", now: "v1.f3.now", link: "#/methods", linkLabel: "nav.methods" },
];

export default function V1({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const cap = index.headline.capture_top20;
  const worst = cap ? index.cities.find((c) => c.id === cap.worst_city)?.name ?? cap.worst_city : null;
  return (
    <article className="mx-auto max-w-4xl space-y-8 p-6">
      <header>
        <h1 className="text-3xl font-bold">{t("v1.title")}</h1>
        <p className="mt-3 text-ink/90">{t("v1.intro")}</p>
      </header>

      <section aria-labelledby="v1-what">
        <h2 id="v1-what" className="mb-3 text-xl font-semibold">{t("v1.whyTitle")}</h2>
        <ol className="space-y-4">
          {FAILURES.map((f, i) => (
            <li key={f.failed} className="grid gap-3 rounded-lg border border-line bg-panel p-4 md:grid-cols-2">
              <div>
                <p className="text-xs uppercase tracking-wide text-danger">v1 · {i + 1}</p>
                <p className="mt-1">{t(f.failed)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-accent">v2</p>
                <p className="mt-1">
                  {t(f.now)}{" "}
                  <a className="text-accent underline" href={f.link}>{t(f.linkLabel)}</a>
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="v1-still">
        <h2 id="v1-still" className="mb-3 text-xl font-semibold">{t("v1.stillTitle")}</h2>
        <ul className="list-disc space-y-2 pl-5 text-ink/90">
          <li>{t("v1.still1", { auc: fmtInterval(index.headline.loco_macro_auc_confirmed, 2, lang) })}</li>
          {cap && worst && (
            <li>{t("v1.still2", { city: worst, value: fmtPct(cap.worst_value, lang), share: fmtPct(cap.share_of_cells, lang) })}</li>
          )}
          <li>{t("v1.still3")}</li>
          <li>{t("v1.still4")}</li>
        </ul>
      </section>

      <section aria-labelledby="v1-lessons">
        <h2 id="v1-lessons" className="mb-3 text-xl font-semibold">{t("v1.lessonsTitle")}</h2>
        <ul className="list-disc space-y-2 pl-5 text-ink/90">
          <li>{t("v1.lesson1")}</li>
          <li>{t("v1.lesson2")}</li>
          <li>{t("v1.lesson3")}</li>
        </ul>
      </section>

      <aside className="rounded-lg border border-dashed border-line p-4 text-sm text-muted">{t("v1.pending")}</aside>
    </article>
  );
}
