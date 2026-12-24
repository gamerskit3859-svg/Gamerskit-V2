"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { MarketingSettings } from "@/types/shared";
import { GoogleIcon } from "@/components/BrandIcon";
import { FieldLabel, Input } from "@/components/ui";
import { PlatformCard } from "./PlatformCard";

export function GoogleCard({
  settings,
  onSaved,
}: {
  settings: MarketingSettings;
  onSaved: (settings: MarketingSettings) => void;
}) {
  const saved = settings.google;
  const [adsId, setAdsId] = useState(saved.adsId);
  const [purchaseLabel, setPurchaseLabel] = useState(saved.purchaseLabel);
  const [analyticsId, setAnalyticsId] = useState(saved.analyticsId);

  return (
    <PlatformCard
      name="Google"
      icon={<GoogleIcon className="h-5 w-5" />}
      about="Counts the sales your Google ads bring, and shows your products again to people who looked."
      source={{ label: "Open Google Ads", href: "https://ads.google.com/aw/conversions" }}
      isOn={saved.isOn}
      problem={
        saved.adsId && !saved.purchaseLabel
          ? "Google Ads cannot count sales until you add the purchase label."
          : null
      }
      changed={
        adsId !== saved.adsId ||
        purchaseLabel !== saved.purchaseLabel ||
        analyticsId !== saved.analyticsId
      }
      onSave={async (isOn) => {
        const next = await api.saveMarketingGoogle({ isOn, adsId, purchaseLabel, analyticsId });
        setAdsId(next.google.adsId);
        setPurchaseLabel(next.google.purchaseLabel);
        setAnalyticsId(next.google.analyticsId);
        onSaved(next);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldLabel label="Google Ads ID">
          <Input
            value={adsId}
            onChange={(e) => setAdsId(e.target.value)}
            placeholder="AW-123456789"
            autoComplete="off"
            spellCheck={false}
          />
        </FieldLabel>
        <FieldLabel label="Purchase label">
          <Input
            value={purchaseLabel}
            onChange={(e) => setPurchaseLabel(e.target.value)}
            placeholder="AbC-D_efG12"
            autoComplete="off"
            spellCheck={false}
          />
        </FieldLabel>
      </div>
      <p className="!mt-1.5 text-xs text-fg-muted">
        In Google Ads: Goals, Conversions, your purchase action, Tag setup. It shows both together
        as AW-123456789/AbC-D_efG12; you can paste that in the first box.
      </p>
      <FieldLabel label="Google Analytics ID" hint="optional">
        <Input
          value={analyticsId}
          onChange={(e) => setAnalyticsId(e.target.value)}
          placeholder="G-AB12CD34EF"
          autoComplete="off"
          spellCheck={false}
        />
      </FieldLabel>
    </PlatformCard>
  );
}
