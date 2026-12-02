import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import type { Index } from "../lib/data";
import { useI18n } from "../lib/i18n";
import { HOME_SECTIONS, isHomeSection, sectionId, type Page, type Section } from "../lib/router";

export const REPO_URL = "https://github.com/nicolasbejar/replica";

/**
 * Highlights the home section currently on screen. An IntersectionObserver reports which
 * sections cross a thin band near the top of the viewport; the last one to enter wins.
 */
function useActiveSection(enabled: boolean, fallback: Section): Section {
  const [active, setActive] = useState<Section>(fallback);
  useEffect(() => {
    if (!enabled) return;
    const els = HOME_SECTIONS.map((s) => document.getElementById(sectionId(s))).filter((e): e is HTMLElement => !!e);
    if (!els.length) return;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const s = HOME_SECTIONS.find((x) => sectionId(x) === e.target.id);
          if (s) setActive(s);
        }
      },
      { rootMargin: "-20% 0px -75% 0px" },
    );
    els.forEach((e) => obs.observe(e));
    return () => obs.disconnect();
  }, [enabled]);
  return active;
}

export function Shell({ page, index, children }: { page: Page; index: Index | null; children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const onHome = isHomeSection(page);
  const active = useActiveSection(onHome && !!index, onHome ? page : "landing");
  const sections: { page: Section; href: string; label: string }[] = [
    { page: "landing", href: "#/", label: t("nav.home") },
    { page: "priorities", href: "#/priorities", label: t("nav.priorities") },
    { page: "validation", href: "#/validation", label: t("nav.validation") },
    { page: "methods", href: "#/methods", label: t("nav.methods") },
  ];
  const fullHeight = page === "explorer";
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [page]);

  // Clicking the link of the hash we are already on fires no hashchange, so scroll by hand.
  const onSectionClick = (e: MouseEvent<HTMLAnchorElement>, s: Section) => {
    setMenuOpen(false);
    const href = e.currentTarget.getAttribute("href") ?? "";
    const here = window.location.hash || "#/";
    if (onHome && here.split("?")[0] === href) {
      e.preventDefault();
      document.getElementById(sectionId(s))?.scrollIntoView({ block: "start" });
    }
  };
  const isCurrent = (s: Section) => onHome && active === s;
  const linkClass = (s: Section) =>
    `rounded-full px-3 py-1.5 transition-colors hover:bg-panel-2 ${isCurrent(s) ? "bg-panel-2 font-semibold text-accent" : "text-ink/80"}`;

  const langButton = (
    <button
      type="button"
      onClick={() => setLang(lang === "en" ? "es" : "en")}
      aria-label={`${lang === "en" ? "ES" : "EN"}: ${t("nav.languageLabel")}`}
      className="rounded-full border border-line px-2.5 py-1 text-xs font-medium hover:bg-panel-2"
    >
      {lang === "en" ? "ES" : "EN"}
    </button>
  );
  const mapButton = (
    <a
      href="#/explorer"
      aria-current={page === "explorer" ? "page" : undefined}
      className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${
        page === "explorer" ? "border border-accent text-accent" : "btn-gradient"
      }`}
    >
      {t("nav.explorer")}
    </a>
  );

  return (
    <div className={`flex flex-col ${fullHeight ? "theme-dark h-dvh overflow-hidden" : "min-h-dvh"}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-accent focus:p-2 focus:text-bg">
        {t("nav.skip")}
      </a>
      <div className={fullHeight ? "" : "sticky top-0 z-30"}>
        <section aria-label={t("banner.prototype")} className="border-b border-warn/20 bg-warn-soft px-4 py-1 text-center text-xs font-semibold text-warn">
          ⚠ {t("banner.prototype")} <span className="hidden font-normal md:inline">{t("banner.detail")}</span>
        </section>
        <header className="flex items-center gap-3 border-b border-line bg-panel/80 px-4 py-2.5 backdrop-blur-xl">
          <a href="#/" onClick={(e) => onSectionClick(e, "landing")} className="flex items-baseline gap-2">
            <span className="flex items-center gap-2 text-lg font-bold tracking-tight text-ink">
              <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
                <defs>
                  <linearGradient id="logo-g" x1="0" x2="1" y1="0" y2="1">
                    <stop offset="0" stopColor="var(--color-accent)" />
                    <stop offset="1" stopColor="var(--color-accent-2)" />
                  </linearGradient>
                </defs>
                <path d="M12 2l8.66 5v10L12 22l-8.66-5V7z" fill="url(#logo-g)" />
                <path d="M12 7.5l3.9 2.25v4.5L12 16.5l-3.9-2.25v-4.5z" fill="#fff" opacity="0.85" />
              </svg>
              {t("app.name")}
            </span>
            <span className="hidden text-xs text-muted xl:inline">{t("app.tagline")}</span>
          </a>
          {/* Desktop: inline links. Mobile: a disclosure menu; the map and language stay visible. */}
          <nav aria-label={t("nav.main")} className="ml-auto hidden items-center gap-1 whitespace-nowrap text-sm lg:flex">
            {sections.map((l) => (
              <a
                key={l.page}
                href={l.href}
                onClick={(e) => onSectionClick(e, l.page)}
                aria-current={isCurrent(l.page) ? "location" : undefined}
                className={linkClass(l.page)}
              >
                {l.label}
              </a>
            ))}
            <span className="ml-2">{mapButton}</span>
            <span className="ml-1">{langButton}</span>
          </nav>
          <div className="ml-auto flex items-center gap-2 lg:hidden">
            {mapButton}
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
          <nav id="mobile-nav" aria-label={t("nav.main")} className="border-b border-line bg-panel px-2 py-2 lg:hidden">
            <ul className="flex flex-col text-sm">
              {sections.map((l) => (
                <li key={l.page}>
                  <a
                    href={l.href}
                    onClick={(e) => onSectionClick(e, l.page)}
                    aria-current={isCurrent(l.page) ? "location" : undefined}
                    className={`block ${linkClass(l.page)} py-2`}
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
      <main id="main" className={fullHeight ? "flex min-h-0 flex-1 flex-col" : "flex-1"}>
        {children}
      </main>
      {!fullHeight && (
        <footer className="border-t border-line bg-panel px-4 py-6 text-xs text-muted">
          <div className="mx-auto max-w-6xl space-y-1">
            <p>{t("footer.attribution")}</p>
            <p>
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
          </div>
        </footer>
      )}
    </div>
  );
}
