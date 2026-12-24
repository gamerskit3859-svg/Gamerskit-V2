"use client";

import Image from "next/image";
import { useState } from "react";
import { CldUploadWidget, type CloudinaryUploadWidgetResults } from "next-cloudinary";
import { AlertCircle, CheckCircle2, ImagePlus } from "lucide-react";
import { FieldLabel, Input, Select } from "@/components/ui";
import type { CategoryItem } from "@/lib/api";
import { optimizeCloudinaryImage } from "@/lib/images";
import { cn } from "@/lib/cn";

export const UPLOAD_PRESET = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
/** Cloudinary's upload button breaks the whole page when it has no account to use. */
const CAN_UPLOAD = Boolean(UPLOAD_PRESET && process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME);

export type Message = { tone: "error" | "success"; text: string } | null;

export function getUploadInfo(result: CloudinaryUploadWidgetResults) {
  const info = result.info;
  if (!info || typeof info !== "object") return null;
  if (!("secure_url" in info) || typeof info.secure_url !== "string") return null;
  const mediaType: "image" | "video" =
    "resource_type" in info && info.resource_type === "video" ? "video" : "image";
  return {
    imageUrl: info.secure_url,
    mediaUrl: info.secure_url,
    mediaType,
    publicId:
      "public_id" in info && typeof info.public_id === "string"
        ? info.public_id
        : info.secure_url.split("/").pop()?.split("?")[0] || "banner",
  };
}

export function uploadErrorText(error: unknown): string {
  if (typeof error === "string") return error;
  return (
    (error as { statusText?: string } | null)?.statusText ?? "Upload failed. Please try again."
  );
}

export function Notice({ message }: { message: Message }) {
  // The box stays in the page while empty, so screen readers hear it change.
  return (
    <div role="status" className="empty:hidden">
      {message && (
        <p
          className={cn(
            "mb-4 flex items-center gap-3 rounded-lg border p-3 text-sm font-medium",
            message.tone === "error"
              ? "border-red-100 bg-red-50 text-red-700"
              : "border-emerald-100 bg-emerald-50 text-emerald-700",
          )}
        >
          {message.tone === "error" ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          {message.text}
        </p>
      )}
    </div>
  );
}

/** A picture box in the shape the shop will show it. Tap to upload or change it. */
export function PictureUpload({
  label,
  hint,
  imageUrl,
  shape,
  onUploaded,
  onRemove,
  onError,
}: {
  label: string;
  hint: string;
  imageUrl: string;
  /** The aspect ratio class, the same as in the shop. */
  shape: string;
  onUploaded: (picture: { imageUrl: string; publicId: string }) => void;
  onRemove?: () => void;
  onError: (text: string) => void;
}) {
  const box = (onClick: (() => void) | undefined, disabled: boolean) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={`${imageUrl ? "Change" : "Upload"} ${label.toLowerCase()}`}
      className={cn(
        "relative flex w-full items-center justify-center overflow-hidden rounded-lg bg-white text-sm text-fg-muted transition disabled:cursor-not-allowed",
        shape,
        imageUrl
          ? "border border-line"
          : "border-2 border-dashed border-line-strong hover:border-foreground hover:text-foreground",
      )}
    >
      {imageUrl ? (
        <Image
          src={optimizeCloudinaryImage(imageUrl, "f_auto,q_auto,c_limit,w_1200")}
          alt=""
          fill
          sizes="(max-width: 768px) 100vw, 640px"
          className="object-cover"
        />
      ) : (
        <span className="flex items-center gap-2 px-3">
          <ImagePlus size={18} />
          {CAN_UPLOAD ? "Upload picture" : "Picture upload is not set up"}
        </span>
      )}
    </button>
  );

  return (
    <div>
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-fg-soft">{label}</p>
      {CAN_UPLOAD ? (
        <CldUploadWidget
          uploadPreset={UPLOAD_PRESET}
          options={{
            maxFiles: 1,
            maxFileSize: 5_000_000,
            resourceType: "image",
            clientAllowedFormats: ["jpg", "jpeg", "png", "webp"],
            multiple: false,
          }}
          onSuccess={(result) => {
            const upload = getUploadInfo(result);
            if (upload) onUploaded({ imageUrl: upload.imageUrl, publicId: upload.publicId });
          }}
          onError={(error) => onError(uploadErrorText(error))}
        >
          {({ open, isLoading }) => box(() => open(), Boolean(isLoading))}
        </CldUploadWidget>
      ) : (
        box(undefined, true)
      )}
      <p className="mt-1.5 text-xs text-fg-muted">
        {hint}
        {imageUrl && CAN_UPLOAD && " Tap the picture to change it."}
        {imageUrl && onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="ml-2 font-medium text-red-600 underline"
          >
            Remove
          </button>
        )}
      </p>
    </div>
  );
}

/** Turns what people paste ("gamerskitbd.com/shop") into a link that works. */
export function tidyLink(value: string): string {
  const link = value.trim();
  if (!link || /^(\/|https?:\/\/)/i.test(link)) return link;
  return /^[^/\s]+\.[a-z]{2,}(\/|$|\?)/i.test(link) ? `https://${link}` : `/${link}`;
}

const OTHER = "other";

export function LinkPicker({
  value,
  onChange,
  categories,
}: {
  value: string;
  onChange: (link: string) => void;
  categories: CategoryItem[];
}) {
  const [other, setOther] = useState(false);
  const places = [
    { link: "", name: "Nowhere, just a picture" },
    { link: "/shop", name: "All products" },
    ...categories.map((category) => ({
      link: `/shop?category=${encodeURIComponent(category.slug)}`,
      name: `Category: ${category.name}`,
    })),
  ];
  const typed = other || !places.some((place) => place.link === value);

  return (
    <div className="space-y-2">
      <FieldLabel label="When tapped, open">
        <Select
          value={typed ? OTHER : value}
          onChange={(e) => {
            const next = e.target.value;
            setOther(next === OTHER);
            onChange(next === OTHER ? "" : next);
          }}
        >
          {places.map((place) => (
            <option key={place.link} value={place.link}>
              {place.name}
            </option>
          ))}
          <option value={OTHER}>Another link…</option>
        </Select>
      </FieldLabel>
      {typed && (
        <Input
          aria-label="Link"
          value={value}
          onChange={(e) => {
            setOther(true);
            onChange(e.target.value);
          }}
          onBlur={() => onChange(tidyLink(value))}
          placeholder="Paste a product or page link"
        />
      )}
    </div>
  );
}
