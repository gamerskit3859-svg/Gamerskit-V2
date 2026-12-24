import { LinkButton } from "@/components/ui";

export const metadata = {
  title: "Page not found",
  robots: { index: false, follow: true },
};

/** Ours rather than Next's, whose colours follow the device and not our theme. */
export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-5 py-16 text-center">
      <h1 className="heading text-3xl md:text-4xl">Page not found</h1>
      <p className="mt-3 text-sm leading-relaxed text-fg-soft">
        This page may have moved, or the link may be wrong.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <LinkButton href="/shop">Browse the shop</LinkButton>
        <LinkButton href="/track" variant="secondary">
          Track an order
        </LinkButton>
      </div>
    </div>
  );
}
