"use client";
import { useState } from "react";
import { api, apiErrorMessage, type StockProduct } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { formatBDT } from "@/lib/format";
import { Button, FieldLabel, Input, Select } from "@/components/ui";
import type { StockUnit } from "./stock";

/** Write off broken units: out of stock, and counted as a loss in Accounting. */
export function DamageForm({
  product,
  units,
  onDone,
  onCancel,
}: {
  product: StockProduct;
  units: StockUnit[];
  onDone: (item: StockProduct) => void;
  onCancel: () => void;
}) {
  const [unitKey, setUnitKey] = useState(units[0].key);
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amount = Number(quantity);
  const valid = Number.isInteger(amount) && amount > 0;

  const save = async () => {
    const token = getAdminToken();
    if (!token || !valid) return;
    setBusy(true);
    setError(null);
    try {
      const unit = units.find((entry) => entry.key === unitKey) ?? units[0];
      const { item } = await api.markDamaged(
        product._id,
        { quantity: amount, reason: reason.trim() || undefined, selected: unit.selected },
        token,
      );
      onDone(item);
    } catch (err) {
      setError(apiErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form
      className="grid gap-3 @2xl:grid-cols-[auto_7rem_minmax(0,1fr)_auto] @2xl:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {units.length > 1 && (
        <FieldLabel label="Which one">
          <Select value={unitKey} onChange={(e) => setUnitKey(e.target.value)}>
            {units.map((unit) => (
              <option key={unit.key} value={unit.key}>
                {unit.label}
              </option>
            ))}
          </Select>
        </FieldLabel>
      )}
      <FieldLabel label="How many">
        <Input
          type="number"
          min={1}
          inputMode="numeric"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
      </FieldLabel>
      <FieldLabel label="What happened">
        <Input
          maxLength={200}
          placeholder="Optional"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </FieldLabel>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !valid}>
          {busy ? "Saving…" : "Mark damaged"}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p className="text-xs text-fg-muted @2xl:col-span-full">
        {product.buyingPrice
          ? `Counts as a loss of ${formatBDT(product.buyingPrice * (valid ? amount : 0))} in Accounting.`
          : "This product has no buying price, so the loss will count as ৳0. Add the price first."}
      </p>
      {error && <p className="text-xs text-red-600 @2xl:col-span-full">{error}</p>}
    </form>
  );
}
