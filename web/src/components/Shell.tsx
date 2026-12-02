import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Index } from "../lib/data";
import { useI18n } from "../lib/i18n";
import { HOME_SECTIONS, isHomeSection, sectionId, type Page, type Section } from "../lib/router";
import { useReveal } from "../lib/useReveal";
import { Icon, type IconName } from "./Icon";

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

export function Logo() {
  return (
    <span className="relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg">
      <span className="promo absolute inset-0 !rounded-lg" aria-hidden />
      <svg viewBox="0 0 24 24" className="relative h-4.5 w-4.5" aria-hidden>
        <path d="M12 3.5l7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z" fill="none" stroke="#fff" strokeWidth="1.8" />
        <path d="M5 12h3l1.6-3.5 2.8 7 1.6-3.5H19" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

interface NavItem {
  key: string;
  href: string;
  label: string;
  icon: IconName;
  current: boolean;
  badge?: string;
  section?: Section;
  external?: boolean;
}

/** The Damage Map gets the dashboard frame with the sidebar; every other page the top-bar site. */
export function Shell(props: { page: Page; index: Index | null; children: ReactNode }) {
  return props.page === "explorer" ? <DashShell {...props} /> : <SiteShell {...props} />;
}

function Footer({ index, className }: { index: Index | null; className: string }) {
  const { t } = useI18n();
  return (
    <footer className={className}>
      <p>{t("footer.attribution")}</p>
      <p className="mt-1">
        <a className="underline hover:text-ink" href={REPO_URL}>
          {t("footer.code")}
        </a>
        {index && (
          <span className="num">
            {" · "}
            {t("methods.generated", { date: index.meta.generated_utc.slice(0, 10), commit: index.meta.pipeline_commit })}
          </span>
        )}
      </p>
    </footer>
  );
}

/** Home: one scrolling page under a sticky top bar, as before the dashboard redesign. */
function SiteShell({ page, index, children }: { page: Page; index: Index | null; children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const onHome = isHomeSection(page);
  const active = useActiveSection(onHome && !!index, onHome ? page : "landing");
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [page]);
  const mainRef = useRef<HTMLElement>(null);
  useReveal(mainRef);
  const sections: { page: Section; href: string; label: string }[] = [
    { page: "landing", href: "#/", label: t("nav.home") },
    { page: "priorities", href: "#/priorities", label: t("nav.priorities") },
    { page: "validation", href: "#/validation", label: t("nav.validation") },
    { page: "methods", href: "#/methods", label: t("nav.methods") },
  ];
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
    `rounded-lg px-3 py-1.5 text-[13px] transition-colors hover:bg-panel-2 hover:text-ink ${isCurrent(s) ? "bg-panel-2 font-medium text-ink" : "text-muted"}`;
  const langButton = (
    <button
      type="button"
      onClick={() => setLang(lang === "en" ? "es" : "en")}
      aria-label={`${lang === "en" ? "ES" : "EN"}: ${t("nav.languageLabel")}`}
      className="btn-light flex h-8 items-center gap-1.5 px-2.5 text-[12px]"
    >
      <Icon name="globe" className="h-4 w-4" />
      {lang === "en" ? "ES" : "EN"}
    </button>
  );
  const mapButton = (
    <a href="#/explorer" className="btn-dark flex h-8 items-center gap-1.5 whitespace-nowrap px-3 text-[13px]">
      <Icon name="map" className="h-4 w-4" />
      {t("nav.explorer")}
    </a>
  );
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded focus:bg-ink focus:p-2 focus:text-white">
        {t("nav.skip")}
      </a>
      <div className="sticky top-0 z-30">
        <section aria-label={t("banner.prototype")} className="bg-warn-soft px-4 py-1 text-center text-[12px] font-medium text-warn">
          {t("banner.prototype")} <span className="hidden font-normal md:inline">{t("banner.detail")}</span>
        </section>
        <header className="border-b border-line bg-panel/85 backdrop-blur-xl">
          <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-2.5">
            <a href="#/" onClick={(e) => onSectionClick(e, "landing")} className="flex items-center gap-2.5">
              <Logo />
              <span className="text-[15px] font-semibold tracking-tight">{t("app.name")}</span>
              <span className="hidden text-[12px] text-muted xl:inline">{t("app.tagline")}</span>
            </a>
            <nav aria-label={t("nav.main")} className="ml-auto hidden items-center gap-1 whitespace-nowrap lg:flex">
              {sections.map((l) => (
                <a key={l.page} href={l.href} onClick={(e) => onSectionClick(e, l.page)} aria-current={isCurrent(l.page) ? "location" : undefined} className={linkClass(l.page)}>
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
                className="btn-light flex h-8 items-center gap-1.5 px-2.5 text-[13px]"
              >
                <Icon name={menuOpen ? "close" : "menu"} />
                <span className="sr-only sm:not-sr-only">{t("nav.menu")}</span>
              </button>
            </div>
          </div>
        </header>
        {menuOpen && (
          <nav id="mobile-nav" aria-label={t("nav.main")} className="border-b border-line bg-panel px-4 py-2 lg:hidden">
            <ul className="flex flex-col">
              {sections.map((l) => (
                <li key={l.page}>
                  <a href={l.href} onClick={(e) => onSectionClick(e, l.page)} aria-current={isCurrent(l.page) ? "location" : undefined} className={`block py-2 ${linkClass(l.page)}`}>
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
      <main id="main" ref={mainRef} className="flex-1">
        {children}
      </main>
      <div className="border-t border-line bg-panel">
        <Footer index={index} className="mx-auto max-w-6xl px-6 py-6 text-[11.5px] text-muted" />
      </div>
    </div>
  );
}

function DashShell({ page, index, children }: { page: Page; index: Index | null; children: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const onHome = isHomeSection(page);
  const active = useActiveSection(onHome && !!index, onHome ? page : "landing");
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [page]);
  const mainRef = useRef<HTMLElement>(null);
  useReveal(mainRef);
  const isCurrent = (s: Section) => onHome && active === s;

  const explore: NavItem[] = [
    { key: "overview", href: "#/", label: t("nav.home"), icon: "grid", current: isCurrent("landing"), section: "landing" },
    { key: "map", href: "#/explorer", label: t("nav.explorer"), icon: "map", current: page === "explorer", badge: "3D" },
    { key: "prio", href: "#/priorities", label: t("nav.priorities"), icon: "list", current: isCurrent("priorities"), section: "priorities" },
    { key: "val", href: "#/validation", label: t("nav.validation"), icon: "check", current: isCurrent("validation"), section: "validation" },
  ];
  const resources: NavItem[] = [
    { key: "methods", href: "#/methods", label: t("nav.methods"), icon: "book", current: isCurrent("methods"), section: "methods" },
    { key: "code", href: REPO_URL, label: t("footer.codeShort"), icon: "code", current: false, external: true },
  ];

  // Clicking the link of the hash we are already on fires no hashchange, so scroll by hand.
  const onNavClick = (e: MouseEvent<HTMLAnchorElement>, item: NavItem) => {
    setMenuOpen(false);
    if (!item.section) return;
    const href = e.currentTarget.getAttribute("href") ?? "";
    const here = window.location.hash || "#/";
    if (onHome && here.split("?")[0] === href) {
      e.preventDefault();
      document.getElementById(sectionId(item.section))?.scrollIntoView({ block: "start" });
    }
  };

  const navList = (items: NavItem[]) => (
    <ul className="space-y-0.5">
      {items.map((l) => (
        <li key={l.key}>
          <a
            href={l.href}
            onClick={(e) => onNavClick(e, l)}
            aria-current={l.current ? (l.section ? "location" : "page") : undefined}
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors ${
              l.current ? "bg-panel-2 font-medium text-ink" : "text-muted hover:bg-panel hover:text-ink"
            }`}
            {...(l.external ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            <Icon name={l.icon} className="h-4 w-4 shrink-0" />
            <span className="flex-1">{l.label}</span>
            {l.badge && <span className="rounded-md bg-panel-2 px-1.5 py-0.5 text-[10px] font-semibold text-ink">{l.badge}</span>}
            {l.external && <Icon name="arrow" className="h-3 w-3" />}
          </a>
        </li>
      ))}
    </ul>
  );

  const sidebar = (
    <div className="flex h-full flex-col gap-4 p-3">
      <a href="#/" onClick={(e) => onNavClick(e, explore[0]!)} className="flex items-center gap-2.5 px-1 pt-1">
        <Logo />
        <span className="text-[15px] font-semibold tracking-tight">{t("app.name")}</span>
      </a>

      <div className="rounded-xl border border-line bg-panel px-3 py-2.5">
        <div className="text-[11px] text-muted">{t("side.event")}</div>
        <div className="mt-0.5 flex items-center justify-between gap-2 text-[13px] font-medium">
          <span>
            M{index ? index.event.magnitude?.toFixed(1) : "—"} · {t("side.eventPlace")}
          </span>
          <span className="h-1.5 w-1.5 rounded-full bg-accent-2" aria-hidden />
        </div>
      </div>

      <nav aria-label={t("nav.main")} className="space-y-4">
        <div>
          <div className="px-2.5 pb-1.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-muted/80">{t("side.explore")}</div>
          {navList(explore)}
        </div>
        <div>
          <div className="px-2.5 pb-1.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-muted/80">{t("side.resources")}</div>
          {navList(resources)}
        </div>
      </nav>

      <div className="flex-1" />

      <div className="promo p-3.5 text-white">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 backdrop-blur" aria-hidden>
          <Icon name="download" className="h-4 w-4" />
        </span>
        <p className="mt-6 text-[14px] font-semibold leading-snug">{t("side.promoTitle")}</p>
        <p className="mt-1 text-[12px] leading-snug text-white/85">{t("side.promoText")}</p>
        <a href="#/priorities" className="mt-3 inline-block rounded-lg bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111214] hover:bg-white/90">
          {t("side.promoCta")}
        </a>
      </div>

      <div className="flex items-center gap-2.5 px-1 pb-1">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-panel-2 text-[11px] font-semibold text-ink" aria-hidden>
          RP
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[12.5px] font-medium">{t("banner.short")}</div>
          <div className="truncate text-[11px] text-muted">{t("side.notOperational")}</div>
        </div>
        <button
          type="button"
          onClick={() => setLang(lang === "en" ? "es" : "en")}
          aria-label={`${lang === "en" ? "ES" : "EN"}: ${t("nav.languageLabel")}`}
          className="rounded-md border border-line px-1.5 py-0.5 text-[11px] font-medium text-muted hover:text-ink"
        >
          {lang === "en" ? "ES" : "EN"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh md:p-2.5">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded focus:bg-ink focus:p-2 focus:text-white">
        {t("nav.skip")}
      </a>
      <div className="flex min-h-dvh flex-col bg-frame md:min-h-[calc(100dvh-1.25rem)] md:flex-row md:rounded-[22px] md:shadow-[0_30px_80px_-40px_rgba(10,43,102,0.55)]">
        {/* Desktop sidebar */}
        <aside className="theme-dark sticky top-2.5 hidden h-[calc(100dvh-1.25rem)] w-60 shrink-0 overflow-y-auto md:block">{sidebar}</aside>

        {/* Mobile top bar + drawer */}
        <div className="theme-dark sticky top-0 z-40 flex items-center gap-2 bg-frame px-3 py-2.5 md:hidden">
          <a href="#/" className="flex items-center gap-2">
            <Logo />
            <span className="font-semibold">{t("app.name")}</span>
          </a>
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            onClick={() => setMenuOpen((v) => !v)}
            className="ml-auto flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-sm"
          >
            <Icon name={menuOpen ? "close" : "menu"} />
            {t("nav.menu")}
          </button>
        </div>
        {menuOpen && (
          <div id="mobile-nav" className="theme-dark fixed inset-x-0 bottom-0 top-[3.25rem] z-40 overflow-y-auto bg-frame md:hidden">
            {sidebar}
          </div>
        )}

        <div className="min-w-0 flex-1 bg-bg md:my-2 md:mr-2 md:rounded-[18px]">
          <main id="main" ref={mainRef}>{children}</main>
          <Footer index={index} className="px-5 pb-6 pt-2 text-[11.5px] text-muted md:px-8" />
        </div>
      </div>
    </div>
  );
}

/**
 * The header every page starts with, as in the reference: breadcrumb, a greeting-size title,
 * search, a round icon button and a black primary action. The prototype notice sits here on
 * every page.
 */
export function PageHeader({
  crumb, title, subtitle, action, children,
}: { crumb: string; title: ReactNode; subtitle?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  return (
    <header className="px-5 pb-4 pt-5 md:px-8 md:pt-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[12px] text-muted">
            <Icon name="home" className="h-3.5 w-3.5" />
            <span aria-hidden>/</span>
            <span>{crumb}</span>
          </div>
          <h1 className="mt-1.5 text-[22px] font-semibold tracking-tight text-ink md:text-[26px]">{title}</h1>
          {subtitle && <div className="mt-1 text-[13px] text-muted">{subtitle}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox />
          <button
            type="button"
            onClick={() => setLang(lang === "en" ? "es" : "en")}
            aria-label={`${lang === "en" ? "ES" : "EN"}: ${t("nav.languageLabel")}`}
            className="btn-light flex h-9 items-center gap-1.5 px-2.5 text-[12px]"
          >
            <Icon name="globe" className="h-4 w-4" />
            {lang === "en" ? "ES" : "EN"}
          </button>
          {action}
        </div>
      </div>
      <p role="note" className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-warn-soft px-2.5 py-1 text-[12px] font-medium text-warn">
        <Icon name="info" className="h-3.5 w-3.5" />
        {t("banner.prototype")} <span className="hidden font-normal lg:inline">{t("banner.detail")}</span>
      </p>
      {children}
    </header>
  );
}

/** Search for a city or a section; Enter goes there. ⌘K / Ctrl+K focuses it. */
function SearchBox() {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [cities, setCities] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/index.json`)
      .then((r) => r.json())
      .then((i: Index) => setCities(i.cities.map((c) => ({ id: c.id, name: c.name }))))
      .catch(() => undefined);
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("site-search")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const sections: [string, string][] = [
    [t("nav.priorities"), "#/priorities"],
    [t("nav.validation"), "#/validation"],
    [t("nav.methods"), "#/methods"],
    [t("nav.explorer"), "#/explorer"],
  ];
  const go = () => {
    const s = q.trim().toLowerCase();
    if (!s) return;
    const norm = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const c = cities.find((x) => norm(x.name).startsWith(norm(s)));
    if (c) window.location.hash = `#/explorer?city=${c.id}`;
    else {
      const sec = sections.find(([n]) => norm(n).startsWith(norm(s)));
      if (sec) window.location.hash = sec[1];
    }
    setQ("");
  };
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
      className="btn-light flex h-9 w-full items-center gap-2 px-2.5 sm:w-64"
    >
      <Icon name="search" className="h-4 w-4 shrink-0 text-muted" />
      <label htmlFor="site-search" className="sr-only">
        {t("search.label")}
      </label>
      <input
        id="site-search"
        list="site-search-options"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("search.placeholder")}
        className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-muted"
      />
      <datalist id="site-search-options">
        {cities.map((c) => (
          <option key={c.id} value={c.name} />
        ))}
        {sections.map(([n]) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <kbd className="rounded border border-line px-1 text-[10px] text-muted">⌘K</kbd>
    </form>
  );
}
