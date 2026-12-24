"use client";

import { useEffect, useState } from "react";
import { api, type CategoryItem, type HomeMedia, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { Loader } from "@/components/ui";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { FilterTabs } from "@/components/admin/FilterTabs";
import { HeroSlides } from "@/components/admin/media/HeroSlides";
import { Notice } from "@/components/admin/media/MediaParts";
import { OfferBanners } from "@/components/admin/media/OfferBanners";
import { PopupEditor } from "@/components/admin/media/PopupEditor";

const TABS = [
  { value: "hero", label: "Hero slides" },
  { value: "offer", label: "Offer banner" },
  { value: "popup", label: "Popup" },
] as const;

export default function AdminMedia() {
  const [tab, setTab] = useState<(typeof TABS)[number]["value"]>("hero");
  const [media, setMedia] = useState<HomeMedia | null>(null);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const token = getAdminToken();
      if (!token) return setError("Please sign in again.");
      try {
        const [home, list] = await Promise.all([
          api.getHomeMediaAdmin(token),
          // Without them the link can still be pasted.
          api.listCategories().catch(() => ({ items: [] })),
        ]);
        setCategories(list.items);
        setMedia(home);
      } catch (err) {
        setError(apiErrorMessage(err));
      }
    })();
  }, []);

  return (
    <div className="pb-20">
      <AdminPageHeader
        title="Media"
        description="The pictures on your home page: hero slides, the offer banner and the popup."
      />
      <FilterTabs
        label="Choose what to edit"
        options={TABS}
        value={tab}
        onChange={setTab}
        className="mb-6"
      />

      {/* All three stay in the page, so changing tab never loses unsaved work. */}
      <div hidden={tab !== "hero"}>
        <HeroSlides />
      </div>
      {error ? (
        <div hidden={tab === "hero"}>
          <Notice message={{ tone: "error", text: error }} />
        </div>
      ) : media?.popup ? (
        <>
          <div hidden={tab !== "offer"}>
            <OfferBanners
              initialOffers={media.offers}
              initialPosition={media.offerPosition}
              categories={categories}
            />
          </div>
          <div hidden={tab !== "popup"}>
            <PopupEditor initial={media.popup} categories={categories} />
          </div>
        </>
      ) : (
        <div hidden={tab === "hero"}>
          <Loader />
        </div>
      )}
    </div>
  );
}
