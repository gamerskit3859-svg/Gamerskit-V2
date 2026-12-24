"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { CldUploadWidget } from "next-cloudinary";
import {
  AlertCircle,
  CheckCircle2,
  GripVertical,
  Image as ImageIcon,
  Pencil,
  Plus,
  Save,
  Trash2,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { api, type HeroImageItem, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { optimizeCloudinaryImage } from "@/lib/images";
import { Button, Card, FieldLabel, Input, Loader } from "@/components/ui";
import { getUploadInfo, uploadErrorText, UPLOAD_PRESET } from "./MediaParts";
import { cn } from "@/lib/cn";

type HeroForm = {
  mediaUrl: string;
  mediaType: "image" | "video";
  publicId: string;
  title: string;
  subtitle: string;
  link: string;
};

const emptyHeroForm: HeroForm = {
  mediaUrl: "",
  mediaType: "image",
  publicId: "",
  title: "",
  subtitle: "",
  link: "",
};

function heroToForm(image: HeroImageItem): HeroForm {
  return {
    mediaUrl: image.mediaUrl || image.imageUrl,
    mediaType: image.mediaType || "image",
    publicId: image.publicId,
    title: image.title,
    subtitle: image.subtitle,
    link: image.link,
  };
}

export function HeroSlides() {
  const [images, setImages] = useState<HeroImageItem[]>([]);
  const [heroForm, setHeroForm] = useState<HeroForm>(emptyHeroForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showHeroForm, setShowHeroForm] = useState(false);
  const [draggedFrom, setDraggedFrom] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [savingHero, setSavingHero] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const token = getAdminToken();

  const loadData = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setError("Admin token not found. Please login again.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { items } = await api.listHeroImagesAdmin(token);
      setImages(items || []);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData]);

  function resetHeroForm() {
    setHeroForm(emptyHeroForm);
    setEditingId(null);
    setShowHeroForm(false);
  }

  function startCreateHero() {
    setHeroForm(emptyHeroForm);
    setEditingId(null);
    setSuccess(null);
    setShowHeroForm(true);
  }

  function startEditHero(image: HeroImageItem) {
    setHeroForm(heroToForm(image));
    setEditingId(image._id);
    setSuccess(null);
    setShowHeroForm(true);
  }

  async function saveHeroSlide(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !heroForm.mediaUrl) return;

    setSavingHero(true);
    setSuccess(null);
    setError(null);

    try {
      const body = {
        imageUrl: heroForm.mediaUrl,
        mediaUrl: heroForm.mediaUrl,
        mediaType: heroForm.mediaType,
        publicId: heroForm.publicId || "hero-slide",
        title: heroForm.title,
        subtitle: heroForm.subtitle,
        link: heroForm.link,
      };

      if (editingId) {
        const result = await api.updateHeroImage(editingId, body, token);
        setImages((prev) =>
          prev.map((image) => (image._id === editingId ? result.item : image)),
        );
      } else {
        const result = await api.createHeroImage(
          { ...body, isActive: activeCount < 4 },
          token,
        );
        setImages((prev) => [...prev, result.item].sort((a, b) => a.order - b.order));
      }

      setSuccess(editingId ? "Home hero slide updated." : "Home hero slide added.");
      resetHeroForm();
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setSavingHero(false);
    }
  }

  async function deleteHeroSlide(id: string) {
    if (!token || !confirm("Delete this home hero slide?")) return;
    setError(null);
    setSuccess(null);

    try {
      await api.deleteHeroImage(id, token);
      setImages((prev) => prev.filter((image) => image._id !== id));
      setSuccess("Home hero slide deleted.");
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  async function toggleHeroActive(image: HeroImageItem) {
    if (!token) return;
    if (!image.isActive && activeCount >= 4) {
      setError("Maximum 4 active home hero slides are allowed.");
      return;
    }

    setError(null);
    setSuccess(null);

    try {
      const result = await api.updateHeroImage(
        image._id,
        { isActive: !image.isActive },
        token,
      );
      setImages((prev) =>
        prev.map((item) => (item._id === image._id ? result.item : item)),
      );
      setSuccess(result.item.isActive ? "Slide activated." : "Slide hidden.");
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  function handleDragStart(index: number) {
    setDraggedFrom(index);
  }

  function handleDragOver(index: number) {
    if (draggedFrom === null || draggedFrom === index) return;

    setImages((prev) => {
      const next = [...prev];
      const [draggedItem] = next.splice(draggedFrom, 1);
      next.splice(index, 0, draggedItem);
      return next.map((image, order) => ({ ...image, order }));
    });
    setDraggedFrom(index);
  }

  async function handleDragEnd() {
    setDraggedFrom(null);
    if (!token) return;

    try {
      const result = await api.reorderHeroImages(
        images.map((image, order) => ({ id: image._id, order })),
        token,
      );
      setImages(
        result.items
          .filter(Boolean)
          .sort((a, b) => a.order - b.order) as HeroImageItem[],
      );
      setSuccess("Home hero slide order saved.");
    } catch (err) {
      setError(apiErrorMessage(err));
      void loadData();
    }
  }

  const activeCount = images.filter((image) => image.isActive).length;

  return (
    <div>
      {error && (
        <div className="mb-6 flex items-center gap-3 rounded-lg border border-red-100 bg-red-50 p-4 text-red-700">
          <AlertCircle size={18} />
          <span className="text-sm font-medium">{error}</span>
        </div>
      )}

      {success && (
        <div className="mb-6 flex items-center gap-3 rounded-lg border border-emerald-100 bg-emerald-50 p-4 text-emerald-700">
          <CheckCircle2 size={18} />
          <span className="text-sm font-medium">{success}</span>
        </div>
      )}

      <Card padding="lg">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              Hero slides
            </h2>
            <p className="mt-1 text-sm text-fg-soft">
              The large pictures or videos at the top of the home page. Drag to
              change their order.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-fg-soft">
              Active slides: <strong>{activeCount}/4</strong>
            </span>
            <Button type="button" onClick={startCreateHero}>
              <Plus size={18} />
              Add slide
            </Button>
          </div>
        </div>

        {showHeroForm && (
          <form
            onSubmit={saveHeroSlide}
            className="mb-8 grid gap-6 rounded-lg border border-line bg-bg-soft p-4 md:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]"
          >
            <FieldLabel label="Slide Media">
              <CldUploadWidget
                uploadPreset={UPLOAD_PRESET}
                options={{
                  maxFiles: 1,
                  maxFileSize: 30_000_000,
                  resourceType: "auto",
                  clientAllowedFormats: ["jpg", "jpeg", "png", "webp", "mp4", "webm", "mov"],
                  multiple: false,
                }}
                onSuccess={(result) => {
                  const upload = getUploadInfo(result);
                  if (!upload) return;
                  setHeroForm((current) => ({ ...current, ...upload }));
                }}
                onError={(uploadError) => setError(uploadErrorText(uploadError))}
              >
                {({ open, isLoading }) => (
                  <button
                    type="button"
                    onClick={() => open()}
                    disabled={!UPLOAD_PRESET || isLoading}
                    className="group relative flex aspect-video w-full cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-line bg-white text-sm text-fg-muted transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {heroForm.mediaUrl ? (
                      heroForm.mediaType === "video" ? (
                        <video
                          src={heroForm.mediaUrl}
                          className="h-full w-full object-cover"
                          autoPlay
                          muted
                          loop
                          playsInline
                        />
                      ) : (
                        <Image
                          src={optimizeCloudinaryImage(
                            heroForm.mediaUrl,
                            "f_auto,q_auto,c_fill,w_1200",
                          )}
                          alt="Home hero slide preview"
                          fill
                          sizes="(max-width: 768px) 100vw, 70vw"
                          className="object-cover"
                        />
                      )
                    ) : (
                      <span className="flex items-center gap-2">
                        <ImageIcon size={18} />
                        <Video size={18} />
                        {UPLOAD_PRESET ? "Upload slide image or video" : "Cloudinary upload is disabled"}
                      </span>
                    )}
                  </button>
                )}
              </CldUploadWidget>
            </FieldLabel>

            <div className="space-y-4">
              <FieldLabel label="Title">
                <Input
                  value={heroForm.title}
                  onChange={(e) =>
                    setHeroForm({ ...heroForm, title: e.target.value })
                  }
                  placeholder="Built for the Top 1%"
                />
              </FieldLabel>
              <FieldLabel label="Subtitle">
                <Input
                  value={heroForm.subtitle}
                  onChange={(e) =>
                    setHeroForm({ ...heroForm, subtitle: e.target.value })
                  }
                  placeholder="Official RC drift gear..."
                />
              </FieldLabel>
              <FieldLabel label="Link URL">
                <Input
                  value={heroForm.link}
                  onChange={(e) =>
                    setHeroForm({ ...heroForm, link: e.target.value })
                  }
                  placeholder="/shop/rc-car"
                />
              </FieldLabel>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="ghost" onClick={resetHeroForm}>
                  <X size={16} />
                  Cancel
                </Button>
                <Button type="submit" disabled={savingHero || !heroForm.mediaUrl}>
                  <Save size={18} />
                  {savingHero
                    ? "Saving..."
                    : editingId
                      ? "Update slide"
                      : "Create slide"}
                </Button>
              </div>
            </div>
          </form>
        )}

        {loading ? (
          <Loader />
        ) : images.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line p-12 text-center text-sm text-fg-muted">
            No home hero slides yet.
          </div>
        ) : (
          <div className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {images.map((image, index) => (
              <div
                key={image._id}
                draggable
                onDragStart={() => handleDragStart(index)}
                onDragOver={(e) => {
                  e.preventDefault();
                  handleDragOver(index);
                }}
                onDragEnd={handleDragEnd}
                className={cn(
                  "flex flex-col gap-4 bg-white p-4 transition-colors hover:bg-bg-soft sm:flex-row sm:items-center",
                  draggedFrom === index && "bg-blue-50 opacity-40",
                )}
              >
                <div className="hidden cursor-grab text-fg-muted active:cursor-grabbing sm:block">
                  <GripVertical size={20} />
                </div>

                <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-line bg-bg-soft sm:h-20 sm:w-32 sm:flex-shrink-0">
                  {(image.mediaType || "image") === "video" ? (
                    <video
                      src={image.mediaUrl || image.imageUrl}
                      className="h-full w-full object-cover"
                      muted
                      playsInline
                      preload="metadata"
                    />
                  ) : (
                    <Image
                      src={optimizeCloudinaryImage(
                        image.mediaUrl || image.imageUrl,
                        "f_auto,q_auto,c_fill,w_500",
                      )}
                      alt=""
                      fill
                      sizes="(max-width: 640px) 100vw, 128px"
                      className="object-cover"
                    />
                  )}
                  <span className="absolute bottom-1 left-1 rounded bg-scrim/70 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-on-color">
                    {image.mediaType || "image"}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate font-semibold">
                      {image.title || "Untitled Slide"}
                    </h3>
                    <span
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest",
                        image.isActive
                          ? "border-emerald-100 bg-emerald-50 text-emerald-600"
                          : "border-line bg-bg-soft text-fg-muted",
                      )}
                    >
                      {image.isActive ? "Active" : "Hidden"}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-fg-muted">
                    {image.subtitle || "No subtitle set."}
                  </p>
                  {image.link && (
                    <p className="mt-1 truncate font-mono text-[11px] text-fg-muted">
                      {image.link}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => toggleHeroActive(image)}
                    disabled={!image.isActive && activeCount >= 4}
                    className={cn(
                      "rounded-lg p-2 transition-all disabled:cursor-not-allowed disabled:opacity-30",
                      image.isActive
                        ? "text-orange-500 hover:bg-orange-50"
                        : "text-blue-500 hover:bg-blue-50",
                    )}
                    aria-label={image.isActive ? "Hide slide" : "Activate slide"}
                  >
                    {image.isActive ? <XCircle size={18} /> : <CheckCircle2 size={18} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => startEditHero(image)}
                    className="rounded-lg p-2 text-fg-muted hover:bg-blue-50 hover:text-blue-600"
                    aria-label="Edit slide"
                  >
                    <Pencil size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteHeroSlide(image._id)}
                    className="rounded-lg p-2 text-fg-muted hover:bg-red-50 hover:text-red-600"
                    aria-label="Delete slide"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
