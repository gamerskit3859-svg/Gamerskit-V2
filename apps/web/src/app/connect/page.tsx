import type { Metadata } from "next";
import { Suspense } from "react";
import { ConnectClaude } from "./ConnectClaude";

export const metadata: Metadata = {
  title: "Connect Claude",
  robots: { index: false, follow: false },
  // The address holds a one-time request; do not hand it to other sites.
  referrer: "no-referrer",
};

export default function ConnectPage() {
  return (
    <div className="mx-auto w-full max-w-lg px-4 py-10 sm:py-16">
      <Suspense>
        <ConnectClaude />
      </Suspense>
    </div>
  );
}
