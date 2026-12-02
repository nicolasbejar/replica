import { useEffect, useRef } from "react";
import type { Index } from "../lib/data";
import { consumeSkipScroll, sectionId, type Section } from "../lib/router";
import { useReveal } from "../lib/useReveal";
import Landing from "./Landing";
import Methods from "./Methods";
import Priorities from "./Priorities";
import Validation from "./Validation";

/**
 * Everything except the map lives on one scrolling page. `#/priorities` etc. scroll to that
 * section. Sections below the fold load data asynchronously and change height, so after a jump
 * we keep the target pinned while the layout settles, until the reader scrolls on their own.
 */
export default function Home({ index, page, params }: { index: Index; page: Section; params: Record<string, string> }) {
  const root = useRef<HTMLDivElement>(null);
  const paramsKey = JSON.stringify(params);
  useReveal(root);
  useEffect(() => {
    if (consumeSkipScroll()) return;
    const jump = () => {
      if (page === "landing") window.scrollTo({ top: 0 });
      else document.getElementById(sectionId(page))?.scrollIntoView({ block: "start" });
    };
    jump();
    if (page === "landing" || !root.current) return;
    const obs = new ResizeObserver(jump);
    obs.observe(root.current);
    const stop = () => {
      obs.disconnect();
      for (const ev of ["wheel", "touchstart", "keydown", "mousedown"]) window.removeEventListener(ev, stop);
    };
    for (const ev of ["wheel", "touchstart", "keydown", "mousedown"]) window.addEventListener(ev, stop, { passive: true });
    const timer = window.setTimeout(stop, 4000);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [page, paramsKey]);

  return (
    <div ref={root}>
      <Landing index={index} />
      <Priorities index={index} params={page === "priorities" ? params : {}} />
      <Validation index={index} />
      <Methods index={index} />
    </div>
  );
}
