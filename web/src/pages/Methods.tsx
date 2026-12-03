import { SectionHeader } from "../components/SectionHeader";
import { REPO_URL } from "../components/Shell";
import type { Index } from "../lib/data";
import { useI18n } from "../lib/i18n";

export default function Methods({ index }: { index: Index }) {
  const { t, lang } = useI18n();
  const sections: [string, string][] = [
    [t("methods.unit"), t("methods.unitText")],
    [t("methods.labels"), t("methods.labelsText")],
    [t("methods.validation"), t("methods.validationText")],
    [t("methods.transfer"), t("methods.transferText")],
  ];
  return (
    <section id="methods" aria-labelledby="methods-title" className="mx-auto max-w-6xl scroll-mt-28 space-y-8 px-6 py-16">
      <SectionHeader id="methods-title" kicker={t("sec.methods")} title={t("methods.title")} intro={t("methods.intro")} />

      <section aria-labelledby="sources" className="reveal">
        <h3 id="sources" className="mb-3 text-lg font-semibold">
          {t("methods.sources")}
        </h3>
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="bg-panel-2 text-muted">
              <tr>
                <th scope="col" className="p-2">{t("methods.col.source")}</th>
                <th scope="col" className="p-2">{t("methods.col.provider")}</th>
                <th scope="col" className="p-2">{t("methods.col.license")}</th>
                <th scope="col" className="p-2">{t("methods.col.role")}</th>
              </tr>
            </thead>
            <tbody>
              {index.sources.map((s) => (
                <tr key={s.id} className="border-t border-line align-top">
                  <td className="p-2">
                    <a className="text-accent underline" href={s.url}>
                      {s.name}
                    </a>
                  </td>
                  <td className="p-2 text-ink/90">{s.provider}</td>
                  <td className="p-2 text-ink/90">{s.license}</td>
                  <td className="p-2 text-ink/90">{s.role[lang]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {sections.map(([title, body]) => (
        <section key={title} className="reveal">
          <h3 className="mb-2 text-lg font-semibold">{title}</h3>
          <p className="text-ink/90">{body}</p>
        </section>
      ))}

      <section className="reveal">
        <h3 className="mb-2 text-lg font-semibold">{t("methods.limitations")}</h3>
        <ul className="list-disc space-y-1 pl-5 text-ink/90">
          {(["methods.lim1", "methods.lim2", "methods.lim3", "methods.lim4", "methods.lim5", "methods.lim6"] as const).map((k) => (
            <li key={k}>{t(k)}</li>
          ))}
        </ul>
      </section>

      <p className="text-sm text-muted">
        <a className="text-accent underline" href={REPO_URL}>
          {t("methods.repo")}
        </a>
        <span className="num">
          {" · "}
          {t("methods.generated", { date: index.meta.generated_utc.slice(0, 10), commit: index.meta.pipeline_commit })}
        </span>
      </p>
    </section>
  );
}
