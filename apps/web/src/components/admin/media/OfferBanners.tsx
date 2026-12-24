"use client";

import Image from "next/image";
import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import {
  api,
  type CategoryItem,
  type OfferBannerInput,
  type OfferBannerItem,
  type OfferPosition,
  apiErrorMessage,
} from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { optimizeCloudinaryImage } from "@/lib/images";
import { Button, Card, FieldLabel, Input, Select } from "@/components/ui";
import { cn } from "@/lib/cn";
import { LinkPicker, Notice, PictureUpload, tidyLink, type Message } from "./MediaParts";

const POSITIONS: Array<{ value: OfferPosition; name: string }> = [
  { value: "after-categories", name: "Near the top, above Featured" },
  { value: "after-featured", name: "After Featured" },
  { value: "after-tiles", name: "After the Category tiles" },
  { value: "after-new-arrivals", name: "After New arrivals" },
  { value: "after-best-sellers", name: "After Best sellers" },
];

type Draft = Required<Omit<OfferBannerInput, "isActive">>;

const EMPTY: Draft = {
  imageUrl: "",
  publicId: "",
  mobileImageUrl: "",
  mobilePublicId: "",
  title: "",
  link: "",
};

const ICON_BUTTON =
  "flex h-10 w-10 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-bg-soft hover:text-foreground disabled:opacity-30";

export function OfferBanners({
  initialOffers,
  initialPosition,
  categories,
}: {
  initialOffers: OfferBannerItem[];
  initialPosition: OfferPosition;
  categories: CategoryItem[];
}) {
  const [offers, setOffers] = useState(initialOffers);
  const [position, setPosition] = useState(initialPosition);
  /** The banner being edited: its id, or "new". */
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  const fail = (text: string) => setMessage({ tone: "error", text });
  const change = (part: Partial<Draft>) => setDraft((current) => ({ ...current, ...part }));

  /** Runs one change against the server and reports how it went. */
  async function run(done: string, work: (token: string) => Promise<void>) {
    const token = getAdminToken();
    if (!token) return fail("Please sign in again.");
    setBusy(true);
    setMessage(null);
    try {
      await work(token);
      setMessage({ tone: "success", text: done });
    } catch (error) {
      fail(apiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const replace = (item: OfferBannerItem) =>
    setOffers((all) => all.map((offer) => (offer._id === item._id ? item : offer)));

  function edit(offer: OfferBannerItem | null) {
    setMessage(null);
    setEditing(offer?._id ?? "new");
    setDraft(
      offer
        ? {
            imageUrl: offer.imageUrl,
            publicId: offer.publicId,
            mobileImageUrl: offer.mobileImageUrl ?? "",
            mobilePublicId: offer.mobilePublicId ?? "",
            title: offer.title ?? "",
            link: offer.link ?? "",
          }
        : EMPTY,
    );
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    const body = { ...draft, link: tidyLink(draft.link) };
    void run("Offer banner saved.", async (token) => {
      if (editing === "new") {
        const { item } = await api.createOfferBanner(body, token);
        setOffers((all) => [...all, item]);
      } else if (editing) {
        replace((await api.updateOfferBanner(editing, body, token)).item);
      }
      setEditing(null);
    });
  }

  function move(from: number, to: number) {
    const next = [...offers];
    next.splice(to, 0, ...next.splice(from, 1));
    void run("Order saved.", async (token) => {
      const { items } = await api.reorderOfferBanners(
        next.map((offer, order) => ({ id: offer._id, order })),
        token,
      );
      setOffers(items);
    });
  }

  return (
    <Card padding="lg">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-lg font-semibold tracking-tight">Offer banner</h2>
          <p className="mt-1 text-sm text-fg-soft">
            A wide banner on the home page. Add more than one and they slide by themselves.
          </p>
        </div>
        {!editing && (
          <Button type="button" onClick={() => edit(null)}>
            <Plus size={18} />
            Add banner
          </Button>
        )}
      </div>

      <Notice message={message} />

      <FieldLabel label="Place on the home page" className="mb-6 max-w-sm">
        <Select
          value={position}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.value as OfferPosition;
            void run("Place saved.", async (token) => {
              setPosition((await api.saveOfferPosition(next, token)).offerPosition);
            });
          }}
        >
          {POSITIONS.map(({ value, name }) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </Select>
      </FieldLabel>

      {editing && (
        <form
          onSubmit={save}
          className="mb-6 space-y-5 rounded-lg border border-line bg-bg-soft p-4"
        >
          <div className="grid gap-5 md:grid-cols-[1.6fr_1fr]">
            <PictureUpload
              label="Wide picture"
              hint="Best size 1920 × 600."
              shape="aspect-[16/5]"
              imageUrl={draft.imageUrl}
              onUploaded={change}
              onError={fail}
            />
            <PictureUpload
              label="Phone picture (optional)"
              hint="Best size 1080 × 540. Easier to read on phones."
              shape="aspect-[2/1]"
              imageUrl={draft.mobileImageUrl}
              onUploaded={({ imageUrl, publicId }) =>
                change({ mobileImageUrl: imageUrl, mobilePublicId: publicId })
              }
              onRemove={() => change({ mobileImageUrl: "", mobilePublicId: "" })}
              onError={fail}
            />
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <FieldLabel label="Offer name" hint="for Google, not shown">
              <Input
                value={draft.title}
                maxLength={120}
                onChange={(e) => change({ title: e.target.value })}
                placeholder="Winter sale on RC cars"
              />
            </FieldLabel>
            <LinkPicker
              key={editing}
              value={draft.link}
              onChange={(link) => change({ link })}
              categories={categories}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !draft.imageUrl}>
              {busy ? "Saving…" : "Save banner"}
            </Button>
          </div>
        </form>
      )}

      {offers.length === 0 ? (
        !editing && (
          <p className="rounded-lg border border-dashed border-line p-10 text-center text-sm text-fg-muted">
            No offer banner yet. The home page shows nothing here until you add one.
          </p>
        )
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
          {offers.map((offer, i) => {
            const name = offer.title || `Banner ${i + 1}`;
            return (
              <li
                key={offer._id}
                className="flex flex-col gap-3 bg-white p-4 sm:flex-row sm:items-center"
              >
                <div
                  className={cn(
                    "relative aspect-[16/5] w-full shrink-0 overflow-hidden rounded-lg bg-bg-soft sm:w-56",
                    !offer.isActive && "opacity-40",
                  )}
                >
                  <Image
                    src={optimizeCloudinaryImage(offer.imageUrl, "f_auto,q_auto,c_limit,w_700")}
                    alt=""
                    fill
                    sizes="(max-width: 640px) 100vw, 224px"
                    className="object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{name}</p>
                  <p className="mt-0.5 truncate text-xs text-fg-muted">
                    {offer.isActive ? "Showing" : "Hidden"}
                    {" · "}
                    {offer.link || "No link"}
                  </p>
                </div>
                <div className="flex items-center justify-end">
                  {offers.length > 1 && (
                    <>
                      <button
                        type="button"
                        className={ICON_BUTTON}
                        disabled={busy || i === 0}
                        onClick={() => move(i, i - 1)}
                        aria-label={`Move ${name} up`}
                      >
                        <ArrowUp size={18} />
                      </button>
                      <button
                        type="button"
                        className={ICON_BUTTON}
                        disabled={busy || i === offers.length - 1}
                        onClick={() => move(i, i + 1)}
                        aria-label={`Move ${name} down`}
                      >
                        <ArrowDown size={18} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    disabled={busy}
                    onClick={() =>
                      void run(
                        offer.isActive ? "Banner hidden." : "Banner is showing.",
                        async (token) =>
                          replace(
                            (
                              await api.updateOfferBanner(
                                offer._id,
                                { isActive: !offer.isActive },
                                token,
                              )
                            ).item,
                          ),
                      )
                    }
                    aria-label={`${offer.isActive ? "Hide" : "Show"} ${name}`}
                  >
                    {offer.isActive ? <Eye size={18} /> : <EyeOff size={18} />}
                  </button>
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    disabled={busy}
                    onClick={() => edit(offer)}
                    aria-label={`Edit ${name}`}
                  >
                    <Pencil size={18} />
                  </button>
                  <button
                    type="button"
                    className={cn(ICON_BUTTON, "hover:text-red-600")}
                    disabled={busy}
                    onClick={() => {
                      if (!confirm(`Delete "${name}"?`)) return;
                      void run("Banner deleted.", async (token) => {
                        await api.deleteOfferBanner(offer._id, token);
                        setOffers((all) => all.filter((item) => item._id !== offer._id));
                        if (editing === offer._id) setEditing(null);
                      });
                    }}
                    aria-label={`Delete ${name}`}
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
