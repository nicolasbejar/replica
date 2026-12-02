import type { ReactNode } from "react";

/** Heading block shared by the sections of the scrolling home page. */
export function SectionHeader({ id, kicker, title, intro, children }: { id: string; kicker: string; title: string; intro?: string; children?: ReactNode }) {
  return (
    <header className="max-w-3xl">
      <p className="num text-xs uppercase tracking-widest text-accent">{kicker}</p>
      <h2 id={id} className="mt-1 text-2xl font-bold md:text-3xl">
        {title}
      </h2>
      {intro && <p className="mt-2 text-ink/90">{intro}</p>}
      {children}
    </header>
  );
}
