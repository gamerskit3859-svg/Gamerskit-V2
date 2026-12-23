import Link from "next/link";
import { Reveal } from "@/components/Reveal";

interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  linkHref?: string;
  linkLabel?: string;
}

export function SectionHeader({
  eyebrow,
  title,
  linkHref,
  linkLabel,
}: SectionHeaderProps) {
  return (
    <Reveal className="flex items-end justify-between gap-4 mb-8 md:mb-10">
      <div>
        <span className="block mb-2 text-xs font-medium uppercase tracking-[0.18em] text-fg-soft">
          {eyebrow}
        </span>
        <h2 className="heading text-3xl md:text-4xl lg:text-5xl">
          {title}
        </h2>
      </div>
      {linkHref && (
        <Link
          href={linkHref}
          className="text-sm font-medium underline underline-offset-4 hover:opacity-70 transition-opacity whitespace-nowrap"
        >
          {linkLabel ?? "View all"} →
        </Link>
      )}
    </Reveal>
  );
}
