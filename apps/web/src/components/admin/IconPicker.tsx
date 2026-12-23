"use client";
import { CldUploadWidget, type CloudinaryUploadWidgetResults } from "next-cloudinary";
import { Upload } from "lucide-react";
import { CATEGORY_ICONS, CategoryIcon, isIconImage } from "@/components/CategoryIcon";
import { Button, Input } from "@/components/ui";
import { cn } from "@/lib/cn";

const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
/** The upload widget throws when Cloudinary is not set up. */
export const canUpload = Boolean(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME && uploadPreset);

/** Choose a ready-made icon, upload one, or link to one, for a category. */
export function IconPicker({
  name,
  image,
  value,
  onChange,
}: {
  /** The category's name and photo: what shows when it has no icon. */
  name: string;
  image: string;
  value: string;
  onChange: (icon: string) => void;
}) {
  const chosen = Object.hasOwn(CATEGORY_ICONS, value) ? CATEGORY_ICONS[value] : null;
  const custom = isIconImage(value);
  const status = chosen
    ? `Icon: ${chosen.label}`
    : custom
      ? "Your own icon"
      : image
        ? "No icon, so the category photo is used"
        : "No icon or photo, so the first letter is used";

  return (
    <fieldset className="rounded-lg border border-line p-4">
      <legend className="px-1 text-xs font-medium uppercase tracking-wide text-fg-soft">
        Icon
      </legend>

      <div className="flex flex-wrap items-center gap-4">
        <CategoryIcon
          category={{ name: name || "?", icon: value, image }}
          className="h-16 w-16"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium" aria-live="polite">
            {status}
          </p>
          <p className="text-xs text-fg-soft">
            Shown in the round category row at the top of the shop on phones.
          </p>
        </div>
        <div className="flex gap-2">
          {canUpload && (
            <CldUploadWidget
              uploadPreset={uploadPreset}
              options={{ multiple: false, maxFiles: 1, resourceType: "image" }}
              onSuccess={(result: CloudinaryUploadWidgetResults) => {
                const info = result.info;
                if (info && typeof info === "object" && info.secure_url) {
                  onChange(info.secure_url);
                }
              }}>
              {({ open }) => (
                <Button type="button" variant="secondary" size="sm" onClick={() => open()}>
                  <Upload size={14} className="mr-1.5" /> Upload
                </Button>
              )}
            </CldUploadWidget>
          )}
          {value && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
              Remove icon
            </Button>
          )}
        </div>
      </div>

      <div className="mt-4 grid max-h-56 grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1 overflow-y-auto">
        {Object.entries(CATEGORY_ICONS).map(([key, { label, Icon }]) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className={cn(
              "flex flex-col items-center gap-1.5 rounded-sm px-1 py-2.5 text-[11px] transition-colors",
              value === key
                ? "bg-foreground text-background"
                : "text-fg-soft hover:bg-bg-soft hover:text-foreground",
            )}>
            <Icon size={22} strokeWidth={1.6} />
            <span className="max-w-full truncate">{label}</span>
          </button>
        ))}
      </div>

      <label className="mt-4 block text-xs text-fg-soft">
        Or paste a link to an icon image
        <Input
          inputMode="url"
          value={chosen ? "" : value}
          onChange={(e) => onChange(e.target.value.trim())}
          placeholder="https://..."
          className="mt-1.5"
        />
      </label>
    </fieldset>
  );
}
