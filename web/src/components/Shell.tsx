import { useEffect, useState, type ReactNode } from "react";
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
    { page: "v1", href: "#/v1", label: t("nav.v1") },
    { page: "methods", href: "#/methods", label: t("nav.methods") },
  ];
  const fullHeight = page === "explorer";
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [page]);
  const linkClass = (p: Page) =>
    `rounded px-2 py-1 hover:bg-panel-2 ${page === p ? "bg-panel-2 text-accent" : "text-ink"}`;
  const langButton = (
    <button
      type="button"
      onClick={() => setLang(lang === "en" ? "es" : "en")}
      aria-label={`${lang === "en" ? "ES" : "EN"}: ${t("nav.languageLabel")}`}
      className="rounded border border-line px-2 py-1 text-xs hover:bg-panel-2"
    >
      {lang === "en" ? "ES" : "EN"}
    </button>
  );
  return (
    <div className={`flex flex-col ${fullHeight ? "h-dvh overflow-hidden" : "min-h-dvh"}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-accent focus:p-2 focus:text-bg">
        {t("nav.skip")}
      </a>
      <section aria-label={t("banner.prototype")} className="bg-warn px-4 py-1.5 text-center text-sm font-semibold text-bg">
        ⚠ {t("banner.prototype")} <span className="hidden font-normal sm:inline">{t("banner.detail")}</span>
      </section>
      <header className="flex items-center gap-3 border-b border-line bg-panel px-4 py-2">
        <a href="#/" className="flex items-baseline gap-2">
          <span className="text-lg font-bold tracking-tight text-accent">{t("app.name")}</span>
          <span className="hidden text-xs text-muted md:inline">{t("app.tagline")}</span>
        </a>
        {/* Desktop: inline links. Mobile: a disclosure menu; the language toggle stays visible. */}
        <nav aria-label="Main" className="ml-auto hidden items-center gap-1 whitespace-nowrap text-sm lg:flex">
          {links.map((l) => (
            <a key={l.page} href={l.href} aria-current={page === l.page ? "page" : undefined} className={linkClass(l.page)}>
              {l.label}
            </a>
          ))}
          <span className="ml-2">{langButton}</span>
        </nav>
        <div className="ml-auto flex items-center gap-2 lg:hidden">
          {langButton}
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            onClick={() => setMenuOpen((v) => !v)}
            className="rounded border border-line px-2.5 py-1 text-sm hover:bg-panel-2"
          >
            {t("nav.menu")} {menuOpen ? "▴" : "▾"}
          </button>
        </div>
      </header>
      {menuOpen && (
        <nav id="mobile-nav" aria-label="Main" className="border-b border-line bg-panel px-2 py-2 lg:hidden">
          <ul className="flex flex-col text-sm">
            {links.map((l) => (
              <li key={l.page}>
                <a href={l.href} aria-current={page === l.page ? "page" : undefined} className={`block ${linkClass(l.page)} py-2`}>
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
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
