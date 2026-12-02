// Minimal hash router. GitHub Pages serves static files only, so routes live after "#":
//   #/            home (one scrolling page)
//   #/priorities, #/validation, #/methods   the same home page, scrolled to that section
//   #/explorer?city=pereira&layer=score&cell=89...   the full-screen map
import { useSyncExternalStore } from "react";

export type Page = "landing" | "explorer" | "priorities" | "validation" | "methods";
export interface Route {
  page: Page;
  params: Record<string, string>;
}

const PAGES: Record<string, Page> = {
  "": "landing", explorer: "explorer", priorities: "priorities", validation: "validation", methods: "methods",
};

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#\/?/, "");
  const [path = "", query = ""] = h.split("?");
  const page = PAGES[path.replace(/\/$/, "")] ?? "landing";
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(query)) params[k] = v;
  return { page, params };
}

export function toHash(route: Route): string {
  const path = route.page === "landing" ? "" : route.page;
  const q = new URLSearchParams(
    Object.entries(route.params).filter(([, v]) => v !== "" && v !== undefined),
  ).toString();
  return `#/${path}${q ? `?${q}` : ""}`;
}

function subscribe(cb: () => void): () => void {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");
  return parseHash(hash);
}

/** Pages that are sections of the single scrolling home page (everything but the explorer). */
export const HOME_SECTIONS = ["landing", "priorities", "validation", "methods"] as const;
export type Section = (typeof HOME_SECTIONS)[number];
export const isHomeSection = (p: Page): p is Section => (HOME_SECTIONS as readonly string[]).includes(p);
/** DOM id of each home section, used for scrolling and the scroll-spy. */
export const sectionId = (p: Section): string => (p === "landing" ? "overview" : p);

let skipScroll = false;
/** True once after a navigate(..., { scroll: false }); the home page uses it to stay put. */
export function consumeSkipScroll(): boolean {
  const v = skipScroll;
  skipScroll = false;
  return v;
}

export function navigate(route: Route, replace = false, opts: { scroll?: boolean } = {}): void {
  if (opts.scroll === false) skipScroll = true;
  const h = toHash(route);
  if (replace) window.history.replaceState(null, "", h);
  else window.location.hash = h;
  if (replace) window.dispatchEvent(new HashChangeEvent("hashchange"));
}
