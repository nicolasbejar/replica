import type { ReactNode } from "react";
import type { Index } from "../lib/data";
import { useI18n } from "../lib/i18n";
import type { Page } from "../lib/router";

export const REPO_URL = "https://github.com/nicolasbejar/replica";

export function Shell({ page, index, children }: { page: Page; index: Index | null; children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const links: { page: Page; href: string; label: string }[] = [
    { page: "landing", href: "#/", label: t("nav.home") },
    { page: "explorer", href: "#/explorer", label: t("nav.explorer") },
    { page: "priorities", href: "#/priorities", label: t("nav.priorities") },
    { page: "validation", href: "#/validation", label: t("nav.validation") },
    { page: "methods", href: "#/methods", label: t("nav.methods") },
  ];
  const fullHeight = page === "explorer";
  return (
    <div className={`flex flex-col ${fullHeight ? "h-dvh overflow-hidden" : "min-h-dvh"}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-accent focus:p-2 focus:text-bg">
        {t("nav.skip")}
      </a>
      <div role="note" className="bg-warn px-4 py-1.5 text-center text-sm font-semibold text-bg">
        ⚠ {t("banner.prototype")} <span className="hidden font-normal sm:inline">{t("banner.detail")}</span>
      </div>
      <header className="flex items-center gap-3 border-b border-line bg-panel px-4 py-2">
        <a href="#/" className="flex items-baseline gap-2" aria-label={`${t("app.name")} — ${t("nav.home")}`}>
          <span className="text-lg font-bold tracking-tight text-accent">{t("app.name")}</span>
          <span className="hidden text-xs text-muted md:inline">{t("app.tagline")}</span>
        </a>
        <nav aria-label="Main" className="-mr-2 ml-auto flex min-w-0 items-center gap-0.5 overflow-x-auto whitespace-nowrap pr-2 text-xs sm:gap-1 sm:text-sm">
          {links.map((l) => (
            <a
              key={l.page}
              href={l.href}
              aria-current={page === l.page ? "page" : undefined}
              className={`rounded px-2 py-1 hover:bg-panel-2 ${page === l.page ? "bg-panel-2 text-accent" : "text-ink"}`}
            >
              {l.label}
            </a>
          ))}
          <button
            type="button"
            onClick={() => setLang(lang === "en" ? "es" : "en")}
            aria-label={t("nav.languageLabel")}
            className="ml-2 rounded border border-line px-2 py-1 text-xs hover:bg-panel-2"
          >
            {lang === "en" ? "ES" : "EN"}
          </button>
        </nav>
      </header>
      <main id="main" className={fullHeight ? "flex min-h-0 flex-1 flex-col" : "flex-1"}>
        {children}
      </main>
      {!fullHeight && (
        <footer className="border-t border-line bg-panel px-4 py-4 text-xs text-muted">
          <p>{t("footer.attribution")}</p>
          <p className="mt-1">
            <a className="underline hover:text-ink" href={REPO_URL}>
              {t("footer.code")}
            </a>
            {index && (
              <span className="num">
                {" · "}
                {t("methods.generated", {
                  date: index.meta.generated_utc.slice(0, 10),
                  commit: index.meta.pipeline_commit,
                })}
              </span>
            )}
          </p>
        </footer>
      )}
    </div>
  );
}
