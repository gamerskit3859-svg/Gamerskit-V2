"use client";

// The admin product editor, as a page: /admin/products/new creates a product,
// /admin/products/[id] edits one. It used to be a popup on the products list.

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CldUploadWidget } from "next-cloudinary";
import type {
  CloudinaryUploadWidgetError,
  CloudinaryUploadWidgetResults,
} from "next-cloudinary";
import { Upload, X, AlertCircle, CheckCircle2 } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { flattenCategories } from "@/lib/categories";
import { getAdminToken } from "@/lib/admin-token";
import { markScrollRestore } from "@/lib/hooks";
import { formatBDT } from "@/lib/format";
import { getDiscountAmount, getOptionEffectivePrice } from "@/lib/pricing";
import type { Product } from "@/types/shared";
import { Button, Card, FieldLabel, Input, Select, Textarea, Loader } from "@/components/ui";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { AddOnPicker } from "@/components/admin/AddOnPicker";

interface Category {
  _id: string;
  slug: string;
  name: string;
  /** How deep in the tree it sits; 0 at the top. */
  depth: number;
}

export type ProductCategory =
  | string
  | {
      _id?: string;
      slug?: string;
      name?: string;
    };

interface DraftProduct {
  title: string;
  slug: string;
  category: string;
  price: number;
  compareAtPrice: number;
  buyingPrice: number;
  stock: number;
  sizeChartUrl: string;
  description: string;
  images: string[];
  variants: NonNullable<Product["variants"]>;
  addOns: string[];
  isFeatured: boolean;
  isBestSelling: boolean;
  isNewArrival: boolean;
  freeDelivery: boolean;
  readyStock: boolean;
  isActive: boolean;
}

const blank = (firstCategorySlug?: string): DraftProduct => ({
  title: "",
  slug: "",
  category: firstCategorySlug ?? "",
  price: 0,
  compareAtPrice: 0,
  buyingPrice: 0,
  stock: 0,
  sizeChartUrl: "",
  description: "",
  images: [],
  variants: [],
  addOns: [],
  isFeatured: false,
  isBestSelling: false,
  isNewArrival: false,
  freeDelivery: false,
  readyStock: false,
  // A new product is live unless the admin says otherwise; hiding it by default
  // would mean every create needs a second step before it sells.
  isActive: true,
});

export function getProductCategoryValue(category: ProductCategory): string {
  if (!category) return "";

  if (typeof category === "string") {
    return category;
  }

  return category.slug || category._id || "";
}

function fromProduct(p: Product, categories: Category[]): DraftProduct {
  const categoryValue = getProductCategoryValue(
    p.category as ProductCategory,
  );

  const matchedCategory = categories.find(
    (c) => c._id === categoryValue || c.slug === categoryValue,
  );

  return {
    title: p.title,
    slug: p.slug,
    category: matchedCategory?.slug ?? "",
    price: p.price,
    compareAtPrice: p.compareAtPrice ?? 0,
    buyingPrice: p.buyingPrice ?? 0,
    stock: p.stock,
    sizeChartUrl: p.sizeChartUrl ?? "",
    description: p.description ?? "",
    images: p.images ?? [],
    variants: p.variants ?? [],
    addOns: p.addOns ?? [],
    isFeatured: !!(p.isFeatured ?? p.featured),
    isBestSelling: !!p.isBestSelling,
    isNewArrival: !!p.isNewArrival,
    freeDelivery: !!p.freeDelivery,
    readyStock: !!p.readyStock,
    // Unset means active: products predate the flag, so only an explicit false
    // counts as deactivated.
    isActive: p.isActive !== false,
  };
}

export function ProductEditor({ productId }: { productId?: string }) {
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [editing, setEditing] = useState<Product | null>(null);
  const [draft, setDraft] = useState<DraftProduct>(blank());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const categoriesLoading = loading;

  // What was last loaded or saved, to tell whether the form has unsaved edits.
  const [savedDraft, setSavedDraft] = useState<string | null>(null);
  const dirty = savedDraft !== null && JSON.stringify(draft) !== savedDraft;

  // Options a variant group had before its type was switched, by group index.
  const optionStash = useRef(new Map<number, Map<string, VariantOption>>());

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const token = getAdminToken();
        if (!token) throw new Error("Admin token not found. Please login again.");

        const [categoryResult, productResult] = await Promise.all([
          api.listCategoriesAdmin(token),
          productId ? api.getProductAdmin(productId, token) : null,
        ]);
        if (cancelled) return;

        const all = flattenCategories(categoryResult.items);
        const initial = productResult
          ? fromProduct(productResult.item, all)
          : blank(all[0]?.slug ?? "");

        setCategories(all);
        setEditing(productResult?.item ?? null);
        setDraft(initial);
        setSavedDraft(JSON.stringify(initial));
      } catch (err) {
        if (!cancelled) {
          const status = (err as { status?: number }).status;
          setLoadError(
            status === 404
              ? "This product doesn't exist or was deleted."
              : status === 401 || status === 403
                ? "Your admin session has expired. Please sign in again."
                : `Couldn't load the product. ${apiErrorMessage(err)}`,
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [productId]);

  // A full reload or closing the tab would lose unsaved edits without a word.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  function leave() {
    if (dirty && !window.confirm("Discard your unsaved changes?")) return;
    markScrollRestore("/admin/products");
    router.push("/admin/products");
  }

  const title = useMemo(
    () => (editing ? `Edit ${editing.title}` : "New product"),
    [editing],
  );

  const [uploadState, setUploadState] = useState<
    | { kind: "idle" }
    | { kind: "uploading" }
    | { kind: "success"; count: number }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

  async function save() {
    const token = getAdminToken();

    if (!token) {
      setError("Admin token not found. Please login again.");
      return;
    }

    setBusy(true);
    setError(null);

    const selectedCategory = categories.find(
      (c) => c.slug === draft.category || c._id === draft.category,
    );

    if (!selectedCategory) {
      setError("Please select a valid category");
      setBusy(false);
      return;
    }

    for (const group of draft.variants) {
      if (!group.name.trim()) {
        setError("Variant group name is required.");
        setBusy(false);
        return;
      }
      const seen = new Set<string>();
      for (const option of group.options) {
        const value = option.value.trim();
        if (!value) {
          setError(`Variant option value is required for ${group.name}.`);
          setBusy(false);
          return;
        }
        const key = value.toLowerCase();
        if (seen.has(key)) {
          setError(`Duplicate option "${value}" in ${group.name}.`);
          setBusy(false);
          return;
        }
        seen.add(key);
      }
    }

    const body: Partial<Product> = {
      title: draft.title.trim(),
      slug:
        draft.slug.trim() ||
        draft.title.trim().toLowerCase().replace(/\s+/g, "-"),
      category: selectedCategory._id,
      price: Number(draft.price),
      // Null, not left out: that is what takes an old discount off.
      compareAtPrice: draft.compareAtPrice > 0 ? Number(draft.compareAtPrice) : null,
      buyingPrice: Number(draft.buyingPrice) || 0,
      stock: Number(draft.stock),
      sizeChartUrl: draft.sizeChartUrl.trim(),
      description: draft.description,
      images: draft.images,
      variants: draft.variants,
      addOns: draft.addOns,
      featured: draft.isFeatured,
      isFeatured: draft.isFeatured,
      isBestSelling: draft.isBestSelling,
      isNewArrival: draft.isNewArrival,
      freeDelivery: draft.freeDelivery,
      readyStock: draft.readyStock,
      isActive: draft.isActive,
    };

    try {
      if (editing) {
        // Orders may have come in while this page was open. Sending what it
        // showed lets the server keep them.
        const stockSeen = {
          stock: editing.stock,
          options: Object.fromEntries(
            (editing.variants ?? []).flatMap((group) =>
              group.options.map((option) => [`${group.name}|${option.value}`, option.stock]),
            ),
          ),
        };
        await api.updateProduct(editing._id, { ...body, stockSeen }, token);
      } else {
        await api.createProduct(body, token);
      }

      // Saved: back to the list, which reloads and shows the change.
      setSavedDraft(JSON.stringify(draft));
      markScrollRestore("/admin/products");
      router.push("/admin/products");
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function addVariantGroup() {
    setDraft((prev) => ({
      ...prev,
      variants: [
        ...prev.variants,
        { name: "", options: [{ value: "", stock: 0, sku: "", price: undefined }] },
      ],
    }));
  }

  function updateVariantGroup(index: number, name: string) {
    setDraft((prev) => ({
      ...prev,
      variants: prev.variants.map((group, i) =>
        i === index ? { ...group, name } : group,
      ),
    }));
  }

  /**
   * Picks a preset type: sets the name and fills in its option values, with
   * no prompt. Stock, SKU, price and photo already entered for an option carry
   * over to the preset option that is the same size ("M" and
   * `M = Chest 42"…` are both M), so switching types loses nothing it can keep.
   */
  function applyVariantPreset(index: number, name: VariantPresetName) {
    const group = draft.variants[index];
    if (!group) return;

    // Every option this group has had while the page is open, so switching
    // Battery → Size → Battery brings the battery stock and prices back.
    const stash = optionStash.current.get(index) ?? new Map<string, VariantOption>();
    for (const option of group.options) {
      if (option.value.trim()) stash.set(optionKey(option.value), option);
    }
    optionStash.current.set(index, stash);

    const options = VARIANT_PRESETS[name].map((value): VariantOption => {
      const kept = stash.get(optionKey(value));
      return {
        value,
        stock: kept?.stock ?? 0,
        sku: kept?.sku ?? "",
        price: kept?.price,
        ...(kept?.image ? { image: kept.image } : {}),
      };
    });

    setDraft((prev) => ({
      ...prev,
      variants: prev.variants.map((g, i) => (i === index ? { name, options } : g)),
    }));
  }

  function removeVariantGroup(index: number) {
    // Group positions shift, so the remembered options no longer line up.
    optionStash.current.clear();
    setDraft((prev) => ({
      ...prev,
      variants: prev.variants.filter((_, i) => i !== index),
    }));
  }

  function addVariantOption(groupIndex: number) {
    setDraft((prev) => ({
      ...prev,
      variants: prev.variants.map((group, i) =>
        i === groupIndex
          ? {
              ...group,
              options: [
                ...group.options,
                { value: "", stock: 0, sku: "", price: undefined },
              ],
            }
          : group,
      ),
    }));
  }

  function updateVariantOption(
    groupIndex: number,
    optionIndex: number,
    field: "value" | "stock" | "sku" | "price" | "image",
    value: string,
  ) {
    setDraft((prev) => ({
      ...prev,
      variants: prev.variants.map((group, i) =>
        i === groupIndex
          ? {
              ...group,
              options: group.options.map((option, j) =>
                j === optionIndex
                  ? {
                      ...option,
                      [field]:
                        field === "stock"
                          ? Number(value) || 0
                          : field === "price"
                            ? value === ""
                              ? undefined
                              : Math.max(0, Number(value) || 0)
                            : field === "image"
                              ? value || undefined
                              : value,
                    }
                  : option,
              ),
            }
          : group,
      ),
    }));
  }

  function removeVariantOption(groupIndex: number, optionIndex: number) {
    setDraft((prev) => ({
      ...prev,
      variants: prev.variants.map((group, i) =>
        i === groupIndex
          ? {
              ...group,
              options: group.options.filter((_, j) => j !== optionIndex),
            }
          : group,
      ),
    }));
  }

  if (loading || loadError) {
    return (
      <div>
        <AdminPageHeader title={productId ? "Edit product" : "New product"}>
          <Link
            href="/admin/products"
            className="mt-1 inline-block text-sm text-fg-soft hover:text-foreground"
          >
            ← All products
          </Link>
        </AdminPageHeader>
        {loading && <Loader page />}
        {loadError && (
          <Card tone="soft" padding="lg" className="mt-4 max-w-3xl text-center">
            <p className="text-sm text-red-600">{loadError}</p>
          </Card>
        )}
      </div>
    );
  }

  const saveDisabled =
    busy || !draft.title.trim() || !draft.category || categoriesLoading;
  const actions = (
    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
      <Button variant="ghost" onClick={leave} disabled={busy}>
        Cancel
      </Button>
      <Button onClick={save} disabled={saveDisabled}>
        {busy ? "Saving…" : editing ? "Save changes" : "Create"}
      </Button>
    </div>
  );

  return (
    <div>
      <AdminPageHeader
        title={title}
        description={
          editing
            ? dirty
              ? "Unsaved changes."
              : "All changes saved."
            : "Fill in the details, then create the product."
        }
      >
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <button
            type="button"
            onClick={leave}
            className="text-fg-soft hover:text-foreground"
          >
            ← All products
          </button>
          {editing && editing.isActive !== false && (
            <Link
              href={`/product/${editing.slug}`}
              target="_blank"
              className="text-fg-soft hover:text-foreground"
            >
              View on store ↗
            </Link>
          )}
        </div>
      </AdminPageHeader>

      <Card padding="lg" className="mt-4 max-w-3xl">

              <div className="space-y-3">
                <FieldLabel label="Title">
                  <Input
                    value={draft.title}
                    onChange={(e) =>
                      setDraft({ ...draft, title: e.target.value })
                    }
                  />
                </FieldLabel>

                <div className="grid gap-3 sm:grid-cols-2">
                  <FieldLabel label="Slug">
                    <Input
                      className="font-mono"
                      value={draft.slug}
                      onChange={(e) =>
                        setDraft({ ...draft, slug: e.target.value })
                      }
                      placeholder="auto from title"
                    />
                  </FieldLabel>

                  <FieldLabel label="Category">
                    <Select
                      value={draft.category}
                      onChange={(e) =>
                        setDraft({ ...draft, category: e.target.value })
                      }
                      disabled={categoriesLoading}
                    >
                      <option value="" disabled>
                        Select category
                      </option>

                      {categories.map((c) => (
                        <option key={c._id} value={c.slug}>
                          {"– ".repeat(c.depth)}
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </FieldLabel>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <FieldLabel label="Selling price (৳)">
                    <Input
                      type="number"
                      value={draft.price}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          price: Number(e.target.value),
                        })
                      }
                    />
                  </FieldLabel>

                  <FieldLabel label="Discount price (৳)">
                    <Input
                      type="number"
                      value={draft.compareAtPrice || ""}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          compareAtPrice: Number(e.target.value),
                        })
                      }
                      placeholder="0"
                    />
                    <p className="mt-1 text-[11px] text-fg-muted">
                      Must be lower than selling price. The selling price will show crossed out.
                    </p>
                  </FieldLabel>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <FieldLabel label="Buying price (৳)">
                    <Input
                      type="number"
                      value={draft.buyingPrice}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          buyingPrice: Number(e.target.value),
                        })
                      }
                      placeholder="0"
                    />
                    <p className="mt-1 text-[11px] text-fg-muted">
                      Wholesale cost per unit. Used to compute gross profit in
                      reports.
                    </p>
                  </FieldLabel>

                  <FieldLabel label="Stock">
                    <Input
                      type="number"
                      value={draft.stock}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          stock: Number(e.target.value),
                        })
                      }
                    />
                  </FieldLabel>
                </div>

                <label className="flex items-start gap-2 rounded-lg border border-line bg-bg-soft p-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={draft.isActive}
                    onChange={(e) =>
                      setDraft({ ...draft, isActive: e.target.checked })
                    }
                  />
                  <span>
                    <span className="font-medium">Active on the storefront</span>
                    <span className="block text-xs text-fg-muted">
                      Off hides it from every listing, search, category count and
                      the shopping feeds, and its product page returns 404. It
                      stays here in the admin with its stock and history intact.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 rounded-lg border border-line bg-bg-soft p-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={draft.readyStock}
                    onChange={(e) =>
                      setDraft({ ...draft, readyStock: e.target.checked })
                    }
                  />
                  <span>
                    <span className="font-medium">Ready stock</span>
                    <span className="block text-xs text-fg-muted">
                      On the shelf and shippable today. Internal only — customers
                      never see this. Use it to filter orders you can dispatch
                      straight away.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 rounded-lg border border-line bg-bg-soft p-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={draft.freeDelivery}
                    onChange={(e) =>
                      setDraft({ ...draft, freeDelivery: e.target.checked })
                    }
                  />
                  <span>
                    <span className="font-medium">Free delivery</span>
                    <span className="block text-xs text-fg-muted">
                      The whole order ships for ৳0 when this product is in it,
                      whatever else the customer buys.
                    </span>
                  </span>
                </label>

                <AddOnPicker
                  value={draft.addOns}
                  onChange={(addOns) => setDraft((prev) => ({ ...prev, addOns }))}
                  excludeId={editing?._id}
                  hint="Offered on this product's page and in the cart, such as a spare battery with a car. Leave empty to use the category's add-ons."
                />

                <FieldLabel label="Size chart URL">
                  <Input
                    type="text"
                    value={draft.sizeChartUrl}
                    onChange={(e) =>
                      setDraft({ ...draft, sizeChartUrl: e.target.value })
                    }
                    placeholder="https://... (image URL for the size chart)"
                  />
                  <p className="mt-1 text-[11px] text-fg-muted">
                    Optional. A &quot;Size Chart&quot; button will appear on the product page.
                  </p>
                </FieldLabel>

                <FieldLabel label="Product Images">
                  <div className="space-y-3">
                    {draft.images.length > 0 && (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                        {draft.images.map((url, index) => (
                          <div key={url} className="group relative">
                            <div className="relative aspect-square overflow-hidden rounded-lg border border-line bg-bg-soft">
                              <Image
                                src={url}
                                alt={`Product image ${index + 1}`}
                                fill
                                className="object-cover"
                                sizes="(max-width: 768px) 50vw, 25vw"
                              />

                              <button
                                type="button"
                                onClick={() => {
                                  setDraft({
                                    ...draft,
                                    images: draft.images.filter(
                                      (_, i) => i !== index,
                                    ),
                                  });
                                }}
                                className="absolute right-1 top-1 rounded-full bg-red-500 p-1 text-on-color opacity-0 transition-opacity hover:bg-red-600 dark:hover:bg-red-500 group-hover:opacity-100"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {uploadPreset ? (
                      <CldUploadWidget
                        uploadPreset={uploadPreset}
                        onOpen={() => setUploadState({ kind: "uploading" })}
                        onQueuesEnd={(
                          results: CloudinaryUploadWidgetResults,
                        ) => {
                          const info = results?.info;

                          if (info && typeof info === "object") {
                            // no-op
                          }
                        }}
                        onSuccess={(result: CloudinaryUploadWidgetResults) => {
                          if (
                            result.event === "success" &&
                            result.info &&
                            typeof result.info === "object" &&
                            "secure_url" in result.info &&
                            typeof result.info.secure_url === "string"
                          ) {
                            const url = result.info.secure_url;

                            setDraft((d) => ({
                              ...d,
                              images: d.images.includes(url)
                                ? d.images
                                : [...d.images, url],
                            }));

                            setUploadState((s) => ({
                              kind: "success",
                              count: s.kind === "success" ? s.count + 1 : 1,
                            }));
                          }
                        }}
                        onError={(error: CloudinaryUploadWidgetError) => {
                          const message =
                            typeof error === "string"
                              ? error
                              : (error as { statusText?: string })
                                  ?.statusText ??
                                "Upload failed. Please try again.";

                          setUploadState({ kind: "error", message });
                        }}
                        options={{
                          maxFiles: 10,
                          maxFileSize: 5_000_000,
                          resourceType: "image",
                          clientAllowedFormats: [
                            "jpg",
                            "jpeg",
                            "png",
                            "webp",
                          ],
                          multiple: true,
                        }}
                      >
                        {({ open, isLoading }) => (
                          <button
                            type="button"
                            onClick={() => {
                              setUploadState({ kind: "idle" });
                              open();
                            }}
                            disabled={isLoading}
                            className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-line bg-bg-soft py-8 text-sm text-fg-muted transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-50"
                          >
                            <Upload size={20} />

                            {isLoading || uploadState.kind === "uploading"
                              ? "Uploading…"
                              : "Click to upload images"}
                          </button>
                        )}
                      </CldUploadWidget>
                    ) : (
                      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                        <AlertCircle
                          size={14}
                          className="mt-0.5 flex-shrink-0"
                        />

                        <div>
                          Image upload is disabled — the{" "}
                          <code className="font-mono">
                            NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET
                          </code>{" "}
                          environment variable is not set.
                        </div>
                      </div>
                    )}

                    {uploadState.kind === "success" && (
                      <div className="flex items-center gap-2 rounded-md bg-green-50 px-3 py-2 text-xs text-green-700">
                        <CheckCircle2 size={14} />
                        Uploaded {uploadState.count}{" "}
                        {uploadState.count === 1 ? "image" : "images"} to
                        Cloudinary.
                      </div>
                    )}

                    {uploadState.kind === "error" && (
                      <div className="flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
                        <AlertCircle size={14} />
                        {uploadState.message}
                      </div>
                    )}

                    <p className="text-xs text-fg-muted">
                      Upload up to 10 images. Max 5MB each. Supported formats:
                      JPG, PNG, WebP.
                    </p>
                  </div>
                </FieldLabel>

                <FieldLabel label="Description">
                  <Textarea
                    className="h-20"
                    value={draft.description}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        description: e.target.value,
                      })
                    }
                  />
                </FieldLabel>

                <div className="rounded-lg border border-line bg-white p-4">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        Product variants
                      </p>
                      <p className="text-xs text-fg-muted">
                        Add groups like Size, Color, Storage, Edition, or
                        Material. Variant stock is used instead of base stock.
                      </p>
                    </div>
                    <Button size="sm" variant="ghost" onClick={addVariantGroup}>
                      Add variant group
                    </Button>
                  </div>

                  {draft.variants.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-line p-4 text-sm text-fg-muted">
                      No variants. This product will use the base stock field.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {draft.variants.map((group, groupIndex) => {
                        const duplicateValues = new Set<string>();
                        const seenValues = new Set<string>();
                        group.options.forEach((option) => {
                          const key = option.value.trim().toLowerCase();
                          if (!key) return;
                          if (seenValues.has(key)) duplicateValues.add(key);
                          seenValues.add(key);
                        });

                        return (
                          <div
                            key={groupIndex}
                            className="rounded-lg border border-line bg-bg-soft p-3">
                            <div className="mb-3 flex gap-2">
                              <VariantNameField
                                value={group.name}
                                onChange={(name) =>
                                  updateVariantGroup(groupIndex, name)
                                }
                                onPreset={(name) =>
                                  applyVariantPreset(groupIndex, name)
                                }
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => removeVariantGroup(groupIndex)}>
                                Remove
                              </Button>
                            </div>

                            <div className="space-y-2">
                              {group.options.map((option, optionIndex) => {
                                const duplicate = duplicateValues.has(
                                  option.value.trim().toLowerCase(),
                                );
                                return (
                                  <div
                                    key={optionIndex}
                                    className="grid gap-2 sm:grid-cols-[1.2fr_100px_1fr_120px_130px_auto]">
                                    <Input
                                      placeholder="Option value"
                                      value={option.value}
                                      onChange={(e) =>
                                        updateVariantOption(
                                          groupIndex,
                                          optionIndex,
                                          "value",
                                          e.target.value,
                                        )
                                      }
                                      className={duplicate ? "border-red-300" : ""}
                                    />
                                    <Input
                                      type="number"
                                      placeholder="Stock"
                                      value={option.stock}
                                      onChange={(e) =>
                                        updateVariantOption(
                                          groupIndex,
                                          optionIndex,
                                          "stock",
                                          e.target.value,
                                        )
                                      }
                                    />
                                    <Input
                                      placeholder="SKU optional"
                                      value={option.sku ?? ""}
                                      onChange={(e) =>
                                        updateVariantOption(
                                          groupIndex,
                                          optionIndex,
                                          "sku",
                                          e.target.value,
                                        )
                                      }
                                    />
                                    <div>
                                      <Input
                                        type="number"
                                        min={0}
                                        placeholder="Price override"
                                        aria-label="Price override"
                                        value={option.price ?? ""}
                                        onChange={(e) =>
                                          updateVariantOption(
                                            groupIndex,
                                            optionIndex,
                                            "price",
                                            e.target.value,
                                          )
                                        }
                                      />
                                      <OverrideSalePrice
                                        override={option.price}
                                        price={draft.price}
                                        discountPrice={draft.compareAtPrice}
                                      />
                                    </div>
                                    <Select
                                      aria-label="Swatch image"
                                      title="Photo shown on this option's swatch"
                                      value={option.image ?? ""}
                                      onChange={(e) =>
                                        updateVariantOption(
                                          groupIndex,
                                          optionIndex,
                                          "image",
                                          e.target.value,
                                        )
                                      }>
                                      <option value="">No swatch photo</option>
                                      {draft.images.map((url, imageIndex) => (
                                        <option key={url} value={url}>
                                          Image {imageIndex + 1}
                                        </option>
                                      ))}
                                      {option.image &&
                                        !draft.images.includes(option.image) && (
                                          <option value={option.image}>
                                            Removed image
                                          </option>
                                        )}
                                    </Select>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() =>
                                        removeVariantOption(
                                          groupIndex,
                                          optionIndex,
                                        )
                                      }>
                                      Remove
                                    </Button>
                                  </div>
                                );
                              })}
                            </div>

                            <Button
                              className="mt-3"
                              size="sm"
                              variant="ghost"
                              onClick={() => addVariantOption(groupIndex)}>
                              Add option
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-line bg-bg-soft p-4">
                  <p className="mb-3 text-sm font-semibold text-foreground">
                    Homepage sections
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.isFeatured}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            isFeatured: e.target.checked,
                          })
                        }
                      />
                      Featured Product
                    </label>

                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.isBestSelling}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            isBestSelling: e.target.checked,
                          })
                        }
                      />
                      Best Selling Product
                    </label>

                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.isNewArrival}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            isNewArrival: e.target.checked,
                          })
                        }
                      />
                      New Arrival Product
                    </label>
                  </div>
                </div>

                {error && <p className="text-sm text-red-600">{error}</p>}
              </div>
      </Card>

      {/* Cancel and Save live only here, at the end of the form. */}
      <div className="mt-4 flex max-w-3xl justify-end">{actions}</div>
    </div>
  );
}

/**
 * Under an option's price override: what customers will pay once the
 * product's discount comes off it, the same sum the store and checkout use.
 */
function OverrideSalePrice({
  override,
  price,
  discountPrice,
}: {
  override: number | undefined;
  price: number;
  discountPrice: number;
}) {
  if (typeof override !== "number" || !Number.isFinite(override)) return null;
  const pricing = { price: Number(price), compareAtPrice: Number(discountPrice) };
  const sale = getOptionEffectivePrice(pricing, override);
  if (sale >= override) return null;
  return (
    <p className="mt-1 text-xs text-fg-soft">
      Sells for <span className="font-semibold text-foreground">{formatBDT(sale)}</span>{" "}
      ({formatBDT(getDiscountAmount(pricing))} off)
    </p>
  );
}

// ─── Variant type picker ──────────────────────────────────────────────────────

/**
 * Preset variant types and the options each one fills in. The storefront
 * draws a "Size" group as size boxes and shows the chosen size's measurements
 * under them; "Battery" (or any other name) as labelled tiles. The sizes are
 * the shop's standard jersey chart, in inches; edit a value to change one.
 */
const VARIANT_PRESETS = {
  Size: [
    'M = Chest 42", Length 26", Sleeve 8.5"',
    'L = Chest 44", Length 27", Sleeve 8.7"',
    'XL = Chest 46", Length 28", Sleeve 8.9"',
    'XXL = Chest 48", Length 29", Sleeve 9.1"',
  ],
  Battery: ["Single battery", "Double battery"],
} as const satisfies Record<string, readonly string[]>;

type VariantOption = DraftProduct["variants"][number]["options"][number];

/** Matches an option to a preset option: by size code when it has one. */
function optionKey(value: string): string {
  const code = /^\s*([A-Za-z0-9]{1,5})\s*[=:]/.exec(value)?.[1] ?? value;
  return code.trim().toLowerCase();
}

type VariantPresetName = keyof typeof VARIANT_PRESETS;
const VARIANT_PRESET_NAMES = Object.keys(VARIANT_PRESETS) as VariantPresetName[];

function VariantNameField({
  value,
  onChange,
  onPreset,
}: {
  value: string;
  onChange: (name: string) => void;
  onPreset: (name: VariantPresetName) => void;
}) {
  const preset = VARIANT_PRESET_NAMES.find(
    (name) => name.toLowerCase() === value.trim().toLowerCase(),
  );
  // Set once "Other" is chosen, so typing a preset's name there (e.g. "size")
  // doesn't swap the text box back out mid-word.
  const [otherPicked, setOtherPicked] = useState(false);
  const mode = otherPicked ? "other" : (preset ?? (value.trim() ? "other" : ""));

  return (
    <div className="flex flex-1 flex-col gap-2 sm:flex-row">
      <Select
        aria-label="Variant type"
        value={mode}
        className="sm:w-44"
        onChange={(e) => {
          const next = e.target.value;
          if (next === "other") {
            setOtherPicked(true);
            if (preset) onChange("");
          } else {
            setOtherPicked(false);
            onPreset(next as VariantPresetName);
          }
        }}
      >
        <option value="" disabled>
          Choose type
        </option>
        {VARIANT_PRESET_NAMES.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
        <option value="other">Other</option>
      </Select>
      {mode === "other" && (
        <Input
          aria-label="Variant name"
          placeholder="Variant name e.g. Color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
