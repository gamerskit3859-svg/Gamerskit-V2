"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, X } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { formatBDT } from "@/lib/format";
import {
  digits,
  matches,
  unitId,
  useStockBoard,
  type BoardRow,
} from "@/components/admin/stock/useStockBoard";
import { ProductPhoto, SaveBar, StockPage } from "@/components/admin/stock/StockPage";
import { unitsToBuy } from "@/components/admin/stock/stock";
import { Button, Card, FieldLabel, Input, Loader, Pill } from "@/components/ui";

const MAX_RESULTS = 8;

interface Draft {
  /** Units that arrived, by unit id, as typed. */
  quantities: Record<string, string>;
  price: string;
}

/** Start with what customers are waiting for; the rest is typed in. */
const startDraft = ({ product, units }: BoardRow): Draft => ({
  quantities: Object.fromEntries(
    units
      .filter((unit) => unit.stock < 0)
      .map((unit) => [unitId(product._id, unit), String(-unit.stock)]),
  ),
  price: product.buyingPrice ? String(product.buyingPrice) : "",
});

export default function AdminStockArrivedPage() {
  const router = useRouter();
  const { rows, error: loadError } = useStockBoard();
  // What was picked, newest first. Null until something is: the product the
  // page was opened from counts as picked.
  const [picked, setPicked] = useState<Record<string, Draft> | null>(null);
  const [asked] = useState(() =>
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("product"),
  );
  const [q, setQ] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const drafts = useMemo(() => {
    if (picked) return picked;
    const row = rows?.find((entry) => entry.product._id === asked);
    return row ? { [row.product._id]: startDraft(row) } : {};
  }, [picked, rows, asked]);

  if (!rows) {
    return (
      <StockPage title="Stock arrived" description="Add a delivery to your stock.">
        {loadError ? <p className="text-sm text-red-600">{loadError}</p> : <Loader />}
      </StockPage>
    );
  }

  const byId = new Map(rows.map((row) => [row.product._id, row]));
  const chosen = Object.keys(drafts).flatMap((id) => byId.get(id) ?? []);
  const others = rows.filter((row) => !(row.product._id in drafts));
  const waiting = others.filter((row) => unitsToBuy(row.units) > 0);
  const results = q.trim() ? others.filter((row) => matches(row, q)) : [];

  const pick = (added: BoardRow[]) => {
    setPicked({
      ...Object.fromEntries(added.map((row) => [row.product._id, startDraft(row)])),
      ...drafts,
    });
    setQ("");
  };
  const change = (id: string, next: Partial<Draft>) =>
    setPicked({ ...drafts, [id]: { ...drafts[id], ...next } });
  const drop = (id: string) => {
    const { [id]: _gone, ...rest } = drafts;
    void _gone;
    setPicked(rest);
  };

  const lines = chosen.flatMap(({ product, units }) => {
    const draft = drafts[product._id];
    return units.flatMap((unit) => {
      const quantity = Number(draft.quantities[unitId(product._id, unit)] ?? 0);
      if (!quantity) return [];
      return [
        {
          productId: product._id,
          selected: unit.selected,
          quantity,
          ...(draft.price ? { buyingPrice: Number(draft.price) } : {}),
        },
      ];
    });
  });
  const total = lines.reduce((sum, line) => sum + line.quantity, 0);
  const cost = lines.reduce((sum, line) => sum + line.quantity * (line.buyingPrice ?? 0), 0);

  const save = async () => {
    const token = getAdminToken();
    if (!token || lines.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await api.stockArrived({ lines, note: note.trim() || undefined }, token);
      router.push("/admin/products");
    } catch (err) {
      setError(apiErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <StockPage
      title="Stock arrived"
      description="Pick what came in and how many. It is added to what you have."
    >
      <Card padding="sm">
        <div className="relative">
          <Search
            size={16}
            aria-hidden
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-muted"
          />
          <Input
            type="search"
            className="!pl-10"
            placeholder="Find a product"
            aria-label="Find a product"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {q.trim() ? (
          <ul className="mt-2 divide-y divide-line">
            {results.slice(0, MAX_RESULTS).map((row) => (
              <PickRow key={row.product._id} row={row} onPick={() => pick([row])} />
            ))}
            {results.length === 0 && (
              <li className="py-3 text-sm text-fg-muted">No other product with that name.</li>
            )}
            {results.length > MAX_RESULTS && (
              <li className="py-2 text-xs text-fg-muted">
                {results.length - MAX_RESULTS} more. Type more of the name.
              </li>
            )}
          </ul>
        ) : (
          waiting.length > 0 && (
            <div className="mt-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">Customers are waiting for</h2>
                {waiting.length > 1 && (
                  <Button size="sm" variant="ghost" onClick={() => pick(waiting)}>
                    Add all
                  </Button>
                )}
              </div>
              <ul className="mt-1 max-h-80 divide-y divide-line overflow-y-auto">
                {waiting.map((row) => (
                  <PickRow key={row.product._id} row={row} onPick={() => pick([row])} />
                ))}
              </ul>
            </div>
          )
        )}
      </Card>

      {chosen.map(({ product, units }) => {
        const draft = drafts[product._id];
        return (
          <Card key={product._id} padding="sm" className="mt-3">
            <div className="flex items-center gap-3">
              <ProductPhoto product={product} />
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{product.title}</h2>
              <button
                type="button"
                aria-label={`Remove ${product.title}`}
                onClick={() => drop(product._id)}
                className="-mr-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-bg-soft"
              >
                <X size={17} />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {units.map((unit) => {
                const id = unitId(product._id, unit);
                return (
                  <FieldLabel key={id} label={unit.label || "Arrived"} hint={`${unit.stock} now`}>
                    <Input
                      inputMode="numeric"
                      placeholder="0"
                      value={draft.quantities[id] ?? ""}
                      onChange={(e) =>
                        change(product._id, {
                          quantities: { ...draft.quantities, [id]: digits(e.target.value) },
                        })
                      }
                    />
                  </FieldLabel>
                );
              })}
              <FieldLabel label="Buying price" hint="each">
                <Input
                  inputMode="decimal"
                  placeholder="৳"
                  value={draft.price}
                  onChange={(e) =>
                    change(product._id, { price: e.target.value.replace(/[^\d.]/g, "") })
                  }
                />
              </FieldLabel>
            </div>
          </Card>
        );
      })}

      {chosen.length > 0 && (
        <>
          <FieldLabel label="Note" hint="optional" className="mt-4">
            <Input
              maxLength={200}
              placeholder="Supplier or invoice"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </FieldLabel>
          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
          <SaveBar>
            <p className="text-sm">
              <span className="font-semibold tabular-nums">{total}</span>{" "}
              {total === 1 ? "unit" : "units"}
              {cost > 0 && <span className="text-fg-soft"> · {formatBDT(cost)}</span>}
            </p>
            <Button disabled={busy || lines.length === 0} onClick={save}>
              {busy ? "Adding…" : "Add to stock"}
            </Button>
          </SaveBar>
        </>
      )}
    </StockPage>
  );
}

function PickRow({ row, onPick }: { row: BoardRow; onPick: () => void }) {
  const buy = unitsToBuy(row.units);
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        className="flex w-full items-center gap-3 rounded-lg py-2 text-left transition-colors hover:bg-bg-soft"
      >
        <ProductPhoto product={row.product} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{row.product.title}</span>
        {buy > 0 && <Pill tone="danger">{buy} waiting</Pill>}
        <Plus size={16} className="mr-2 shrink-0 text-fg-muted" />
      </button>
    </li>
  );
}
