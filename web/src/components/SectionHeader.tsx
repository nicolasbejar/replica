import type { ReactNode } from "react";

/** Heading block shared by the sections of the scrolling home page. */
export function SectionHeader({ id, kicker, title, intro, children }: { id: string; kicker: string; title: string; intro?: string; children?: ReactNode }) {
  return (
    <header className="reveal max-w-3xl">
      <p className="text-[12px] text-muted">{kicker}</p>
      <h2 id={id} className="mt-1 text-[22px] font-semibold tracking-tight md:text-[24px]">
        {title}
      </h2>
      {intro && <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{intro}</p>}
      {children}
    </header>
  );
}
