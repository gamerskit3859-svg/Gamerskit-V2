"use client";

import { useState } from "react";
import {
  api,
  type CategoryItem,
  type PopupBannerSettings,
  type PopupFrequency,
  apiErrorMessage,
} from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { Button, Card, FieldLabel, Input, Select } from "@/components/ui";
import { PopupDialog } from "@/components/PopupBanner";
import { LinkPicker, Notice, PictureUpload, tidyLink, type Message } from "./MediaParts";

const DELAYS = [0, 3, 5, 10, 20, 30];
const FREQUENCIES: Array<{ value: PopupFrequency; name: string }> = [
  { value: "day", name: "Once a day" },
  { value: "week", name: "Once a week" },
  { value: "visit", name: "Once per visit" },
  { value: "always", name: "Every time the home page opens" },
];

export function PopupEditor({
  initial,
  categories,
}: {
  initial: PopupBannerSettings;
  categories: CategoryItem[];
}) {
  const [popup, setPopup] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  function change(part: Partial<PopupBannerSettings>) {
    setMessage(null);
    setPopup((current) => ({ ...current, ...part }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const token = getAdminToken();
    if (!token) return setMessage({ tone: "error", text: "Please sign in again." });
    setSaving(true);
    setMessage(null);
    try {
      const saved = await api.savePopup({ ...popup, link: tidyLink(popup.link) }, token);
      setPopup(saved.popup);
      setMessage({
        tone: "success",
        text: saved.popup.isActive
          ? "Saved. The popup is on."
          : "Saved. The popup is off, so shoppers don't see it.",
      });
    } catch (error) {
      setMessage({ tone: "error", text: apiErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card padding="lg">
      <h2 className="text-lg font-semibold tracking-tight">Popup banner</h2>
      <p className="mb-6 mt-1 max-w-xl text-sm text-fg-soft">
        A square picture that opens over the home page. A new picture is shown to everyone again,
        even to people who closed the last one.
      </p>

      <form onSubmit={save} className="grid gap-6 md:grid-cols-[minmax(0,320px)_1fr]">
        <PictureUpload
          label="Square picture"
          hint="Best size 1080 × 1080."
          shape="aspect-square"
          imageUrl={popup.imageUrl}
          onUploaded={change}
          onRemove={() => change({ imageUrl: "", publicId: "", isActive: false })}
          onError={(text) => setMessage({ tone: "error", text })}
        />

        <div className="space-y-5">
          <label className="flex items-center gap-3 rounded-lg border border-line bg-bg-soft p-4 text-sm font-medium">
            <input
              type="checkbox"
              className="h-5 w-5 accent-current"
              checked={popup.isActive}
              disabled={!popup.imageUrl}
              onChange={(e) => change({ isActive: e.target.checked })}
            />
            {popup.imageUrl
              ? "Show the popup on the home page"
              : "Add a picture to turn the popup on"}
          </label>
          <LinkPicker
            value={popup.link}
            onChange={(link) => change({ link })}
            categories={categories}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <FieldLabel label="Offer name" hint="for Google, not shown" className="sm:col-span-2">
              <Input
                value={popup.title}
                maxLength={120}
                onChange={(e) => change({ title: e.target.value })}
                placeholder="Winter sale"
              />
            </FieldLabel>
            <FieldLabel label="Opens after">
              <Select
                value={popup.delaySeconds}
                onChange={(e) => change({ delaySeconds: Number(e.target.value) })}
              >
                {DELAYS.map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {seconds === 0 ? "Straight away" : `${seconds} seconds`}
                  </option>
                ))}
              </Select>
            </FieldLabel>
            <FieldLabel label="Each shopper sees it">
              <Select
                value={popup.frequency}
                onChange={(e) => change({ frequency: e.target.value as PopupFrequency })}
              >
                {FREQUENCIES.map(({ value, name }) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </Select>
            </FieldLabel>
          </div>
          <Notice message={message} />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={!popup.imageUrl || previewing}
              onClick={() => setPreviewing(true)}
            >
              Preview
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save popup"}
            </Button>
          </div>
        </div>
      </form>

      {previewing && <PopupDialog popup={popup} preview onClose={() => setPreviewing(false)} />}
    </Card>
  );
}
