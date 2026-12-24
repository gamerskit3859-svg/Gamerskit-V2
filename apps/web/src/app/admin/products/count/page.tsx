"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { digits, matches, unitId, useStockBoard } from "@/components/admin/stock/useStockBoard";
import { ProductPhoto, SaveBar, StockPage } from "@/components/admin/stock/StockPage";
import { Button, Input, Loader } from "@/components/ui";

/** Kept on this device, so a locked phone does not lose half a count. */
const DRAFT_KEY = "gk:admin:stock-count";

function readDraft(): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? "{}");
    return saved && typeof saved === "object" ? (saved as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export default function AdminStockCountPage() {
  const router = useRouter();
  const { rows, error: loadError } = useStockBoard();
  const [counted, setCounted] = useState<Record<string, string>>(() =>
    typeof window === "undefined" ? {} : readDraft(),
  );
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(counted));
    } catch {
      // Storage is off: the count still works, it just is not kept.
    }
  }, [counted]);

  const lines = (rows ?? []).flatMap(({ product, units }) =>
    units.flatMap((unit) => {
      const text = counted[unitId(product._id, unit)];
      return text
        ? [{ productId: product._id, selected: unit.selected, counted: Number(text) }]
        : [];
    }),
  );
  const shown = q.trim() ? rows?.filter((row) => matches(row, q)) : rows;

  const save = async () => {
    const token = getAdminToken();
    if (!token || lines.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await api.stockCounted(lines, token);
      window.localStorage.removeItem(DRAFT_KEY);
      router.push("/admin/products");
    } catch (err) {
      setError(apiErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <StockPage
      title="Count stock"
      description="Type how many are on your shelf. Leave a box empty to keep its number."
    >
      <p className="mb-3 rounded-lg border border-line bg-bg-soft px-3 py-2.5 text-xs text-fg-soft">
        Count everything you can see, also what is packed for a customer. Orders that are not sent
        yet are taken off for you, so first{" "}
        <Link href="/admin/orders" className="underline underline-offset-2">
          close old orders
        </Link>{" "}
        that were already delivered or cancelled.
      </p>
      <div className="relative mb-3">
        <Search
          size={16}
          aria-hidden
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-muted"
        />
        <Input
          type="search"
          className="!pl-10"
          placeholder="Search products"
          aria-label="Search products"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {!shown ? (
        loadError ? (
          <p className="text-sm text-red-600">{loadError}</p>
        ) : (
          <Loader />
        )
      ) : (
        <ul className="divide-y divide-line rounded-[var(--radius-lg)] border border-line bg-white px-3 md:px-4">
          {shown.map(({ product, units }) => (
            <li key={product._id} className="flex gap-3 py-3">
              <ProductPhoto product={product} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{product.title}</p>
                {units.map((unit) => {
                  const id = unitId(product._id, unit);
                  const text = counted[id] ?? "";
                  return (
                    <label key={id} className="mt-1.5 flex items-center justify-between gap-3">
                      <span className="min-w-0 text-xs text-fg-soft">
                        {unit.label && (
                          <span className="block truncate text-sm text-foreground">
                            {unit.label}
                          </span>
                        )}
                        {text
                          ? unit.notSent > 0
                            ? `${text} − ${unit.notSent} to send = ${Number(text) - unit.notSent}`
                            : `${unit.stock} becomes ${text}`
                          : `${unit.stock} now${unit.notSent > 0 ? ` · ${unit.notSent} to send` : ""}`}
                      </span>
                      <Input
                        className="!w-20 shrink-0 text-center tabular-nums"
                        inputMode="numeric"
                        placeholder="–"
                        aria-label={`On the shelf: ${product.title} ${unit.label}`}
                        value={text}
                        onChange={(e) =>
                          setCounted((prev) => ({ ...prev, [id]: digits(e.target.value) }))
                        }
                      />
                    </label>
                  );
                })}
              </div>
            </li>
          ))}
          {shown.length === 0 && (
            <li className="py-6 text-center text-sm text-fg-muted">No product with that name.</li>
          )}
        </ul>
      )}
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      {lines.length > 0 && (
        <SaveBar>
          <p className="text-sm">
            <span className="font-semibold tabular-nums">{lines.length}</span> counted
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setCounted({})}>
              Clear
            </Button>
            <Button disabled={busy} onClick={save}>
              {busy ? "Saving…" : "Save count"}
            </Button>
          </div>
        </SaveBar>
      )}
    </StockPage>
  );
}
