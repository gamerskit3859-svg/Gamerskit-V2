import Link from "next/link";
import type { ComponentProps } from "react";

/** A banner's link: a page of this site, a full web address, or nowhere. */
export function OfferLink({ href, ...rest }: ComponentProps<"a">) {
  if (!href) return <div className={rest.className}>{rest.children}</div>;
  if (href.startsWith("/")) return <Link href={href} {...rest} />;
  return <a href={href} {...rest} />;
}
