import type { Metadata } from "next";

export const SITE_NAME = "GK Shop";
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") ||
  "https://gamerskitbd.com";
export const DEFAULT_DESCRIPTION =
  "Shop RC drift cars, F1 jerseys, e-sports apparel, gaming gear, and accessories in Bangladesh with cash on delivery and fast delivery.";
export const DEFAULT_KEYWORDS = [
  "GK Shop",
  "gaming store Bangladesh",
  "RC car Bangladesh",
  "F1 jersey Bangladesh",
  "esports jersey",
  "gaming accessories",
  "cash on delivery Bangladesh",
];

export function absoluteUrl(path = "/") {
  if (/^https?:\/\//i.test(path)) return path;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

/** A product's address, written the same way in links, the sitemap and for Google. */
export function productPath(slug: string) {
  return `/product/${encodeURI(slug).replace(/[?#]/g, encodeURIComponent)}`;
}

/** Cut at a word, so nothing ends in half of one. */
function cutAtWord(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return cut.slice(0, space > max / 2 ? space : max).trimEnd();
}

export function truncateDescription(value?: string, fallback = DEFAULT_DESCRIPTION) {
  const text = (value || fallback).replace(/\s+/g, " ").trim();
  return text.length <= 155 ? text : `${cutAtWord(text, 152).replace(/[\s,.;:&–—-]+$/, "")}...`;
}

/** What Google shows of a title before cutting it off. */
const TITLE_MAX = 60;

/** A long name brought under Google's limit, without its tail of selling points. */
function shortName(name: string) {
  const text = name.replace(/\s+/g, " ").trim();
  if (text.length <= TITLE_MAX) return text;
  const head = text.split(/ [–—|-] /)[0];
  return cutAtWord(head.length >= 20 ? head : text, TITLE_MAX)
    .replace(/\s*\([^)]*$/, "") // a bracket whose end was cut off
    .replace(/(\s+(with|for|and|of|the|in|&))+$/i, "")
    .replace(/[\s,.;:&–—-]+$/, "");
}

/** The browser and Google title of a product or category: as much as fits. */
export function searchTitle(name: string) {
  const short = shortName(name);
  return (
    [
      `${short} Price in Bangladesh | ${SITE_NAME}`,
      `${short} Price in Bangladesh`,
      `${short} | ${SITE_NAME}`,
    ].find((title) => title.length <= TITLE_MAX) ?? short
  );
}

/**
 * The text under the title in Google. It opens with the name, so products that
 * share a description still differ, and short ones are filled up.
 */
export function searchDescription(name: string, description?: string) {
  const own = (description ?? "").replace(/(^|\s)[*•]+\s*/g, " ").trim();
  const text = own ? `${shortName(name)}: ${own}` : shortName(name);
  if (text.length >= 110) return truncateDescription(text);
  return truncateDescription(
    `${text.replace(/[.!\s]+$/, "")}. Order online from ${SITE_NAME} with cash on delivery across Bangladesh and 7-day exchange.`,
  );
}

export function createMetadata({
  title,
  exactTitle = false,
  description = DEFAULT_DESCRIPTION,
  path = "/",
  keywords = [],
  image = "/brand/logo.png",
  type = "website",
  noIndex = false,
}: {
  title: string;
  /** Use the title as it is, without adding the shop's name. */
  exactTitle?: boolean;
  description?: string;
  path?: string;
  keywords?: string[];
  image?: string;
  type?: "website" | "article";
  noIndex?: boolean;
}): Metadata {
  const url = absoluteUrl(path);
  const imageUrl = absoluteUrl(image);
  const cleanDescription = truncateDescription(description);

  return {
    title: exactTitle ? { absolute: title } : title,
    description: cleanDescription,
    keywords: [...DEFAULT_KEYWORDS, ...keywords],
    alternates: {
      canonical: url,
    },
    robots: noIndex
      ? {
          index: false,
          follow: false,
        }
      : {
          index: true,
          follow: true,
        },
    openGraph: {
      title,
      description: cleanDescription,
      url,
      siteName: SITE_NAME,
      images: [
        {
          url: imageUrl,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
      locale: "en_BD",
      type,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: cleanDescription,
      images: [imageUrl],
    },
  };
}
