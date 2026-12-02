import type { ReactNode } from "react";

/** Heading block shared by the sections of the scrolling home page. */
export function SectionHeader({ id, kicker, title, intro, children }: { id: string; kicker: string; title: string; intro?: string; children?: ReactNode }) {
  return (
    <header className="reveal max-w-3xl">
      <p className="inline-block rounded-full bg-panel-2 px-3 py-1 text-xs font-semibold text-accent">{kicker}</p>
      <h2 id={id} className="mt-3 text-3xl font-semibold tracking-tight md:text-4xl">
        {title}
      </h2>
      {intro && <p className="mt-3 text-lg leading-relaxed text-muted">{intro}</p>}
      {children}
    </header>
  );
}
