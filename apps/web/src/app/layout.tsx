import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { MotionProvider } from "@/components/MotionProvider";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { SiteChrome } from "@/components/SiteChrome";
import { TAGS_SCRIPT } from "@/lib/ad-tags-script";
import { THEME_SCRIPT } from "@/lib/theme-script";
import {
  DEFAULT_DESCRIPTION,
  DEFAULT_KEYWORDS,
  SITE_NAME,
  SITE_URL,
  absoluteUrl,
} from "@/lib/seo";

/** Headings only (the `heading` utility in globals.css); all else is --font-sans. */
const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "GK Shop | RC cars and Gadgets in Bangladesh",
    template: `%s | ${SITE_NAME}`,
  },
  description: DEFAULT_DESCRIPTION,
  keywords: DEFAULT_KEYWORDS,
  alternates: {
    canonical: SITE_URL,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    title: "GK Shop | RC cars and Gadgets in Bangladesh",
    description: DEFAULT_DESCRIPTION,
    url: SITE_URL,
    siteName: SITE_NAME,
    images: [
      {
        url: absoluteUrl("/brand/logo.png"),
        width: 1200,
        height: 630,
        alt: SITE_NAME,
      },
    ],
    locale: "en_BD",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "GK Shop | RC cars and Gadgets in Bangladesh",
    description: DEFAULT_DESCRIPTION,
    images: [absoluteUrl("/brand/logo.png")],
  },
};

const storeJsonLd = {
  "@context": "https://schema.org",
  "@type": "OnlineStore",
  name: SITE_NAME,
  url: SITE_URL,
  logo: absoluteUrl("/brand/logo.png"),
  description: DEFAULT_DESCRIPTION,
  areaServed: "BD",
  paymentAccepted: "Cash on Delivery",
  currenciesAccepted: "BDT",
};

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: SITE_NAME,
  url: SITE_URL,
  potentialAction: {
    "@type": "SearchAction",
    target: `${SITE_URL}/shop?q={search_term_string}`,
    "query-input": "required name=search_term_string",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`h-full ${archivo.variable}`}
      // THEME_SCRIPT may add data-theme before React starts.
      suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: TAGS_SCRIPT }} />
        <script
          id="store-jsonld"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(storeJsonLd) }}
        />
        <script
          id="website-jsonld"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-[var(--bg)] text-[var(--fg)]">
        <MotionProvider>
          <Suspense fallback={null}>
            <AnalyticsTracker />
          </Suspense>
          <SiteChrome>{children}</SiteChrome>
        </MotionProvider>
      </body>
    </html>
  );
}
