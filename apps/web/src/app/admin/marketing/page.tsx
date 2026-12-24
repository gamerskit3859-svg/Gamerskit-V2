"use client";

import { useEffect, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { absoluteUrl } from "@/lib/seo";
import type { MarketingSettings } from "@/types/shared";
import { FacebookIcon, TikTokIcon } from "@/components/BrandIcon";
import { Card, Loader } from "@/components/ui";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { CopyRow } from "@/components/admin/CopyRow";
import { GoogleCard } from "@/components/admin/marketing/GoogleCard";
import { PixelCard } from "@/components/admin/marketing/PixelCard";

export default function MarketingPage() {
  const [settings, setSettings] = useState<MarketingSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getMarketing()
      .then(setSettings)
      .catch((err) => setError(apiErrorMessage(err)));
  }, []);

  return (
    <div className="pb-20">
      <AdminPageHeader
        title="Marketing"
        description="Your ad accounts. The shop tells each one that is on about visits, carts, checkouts and orders."
      />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {!settings ? (
        !error && <Loader />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <PixelCard
            platform="facebook"
            name="Facebook"
            icon={<FacebookIcon className="h-5 w-5" />}
            about="Counts the sales your Facebook and Instagram ads bring, and finds more people like your buyers."
            source={{
              label: "Open Events Manager",
              href: "https://business.facebook.com/events_manager2",
            }}
            idExample="123456789012345"
            idFrom="Events Manager, under your pixel’s name"
            tokenFrom="In Events Manager: your pixel, Settings, Conversions API, Generate access token."
            settings={settings}
            onSaved={setSettings}
          />
          <GoogleCard settings={settings} onSaved={setSettings} />
          <PixelCard
            platform="tiktok"
            name="TikTok"
            icon={<TikTokIcon className="h-5 w-5" />}
            about="Counts the sales your TikTok ads bring, and finds more people like your buyers."
            source={{
              label: "Open TikTok Ads Manager",
              href: "https://ads.tiktok.com/i18n/events_manager",
            }}
            idExample="C4A1B2C3D4E5F6G7H8I9"
            idFrom="Tools, Events, your web pixel"
            tokenFrom="In TikTok: your pixel, Settings, Events API, Generate access token."
            settings={settings}
            onSaved={setSettings}
          />
          <Card padding="md" className="min-w-0">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-bg-soft text-fg-soft">
                <ShoppingBag size={20} strokeWidth={1.9} aria-hidden />
              </span>
              <h2 className="text-base font-semibold tracking-tight">Product catalog</h2>
            </div>
            <p className="mt-3 text-sm text-fg-soft">
              For ads that show your products. Paste the address where the ad account asks for a
              product feed; it then follows your prices and stock by itself.
            </p>
            <CopyRow label="For Facebook Commerce Manager" value={absoluteUrl("/api/feed")} />
            <CopyRow
              label="For Google Merchant Center"
              value={absoluteUrl("/api/feed?format=google")}
            />
          </Card>
        </div>
      )}
    </div>
  );
}
