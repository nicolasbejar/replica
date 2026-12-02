// Minimal hash router. GitHub Pages serves static files only, so routes live after "#":
//   #/            landing
//   #/explorer?city=pereira&layer=score&cell=89...
//   #/methods
import { useSyncExternalStore } from "react";

export type Page = "landing" | "explorer" | "priorities" | "validation" | "v1" | "methods";
export interface Route {
  page: Page;
  params: Record<string, string>;
}

const PAGES: Record<string, Page> = {
  "": "landing", explorer: "explorer", priorities: "priorities", validation: "validation", v1: "v1", methods: "methods",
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

export function navigate(route: Route, replace = false): void {
  const h = toHash(route);
  if (replace) window.history.replaceState(null, "", h);
  else window.location.hash = h;
  if (replace) window.dispatchEvent(new HashChangeEvent("hashchange"));
}
