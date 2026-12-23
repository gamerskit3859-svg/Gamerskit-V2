"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, Copy, Hourglass, Wallet } from "lucide-react";
import { API_BASE, api, apiErrorMessage } from "@/lib/api";
import { getAdminToken } from "@/lib/admin-token";
import { formatCourierStatus, getBalanceAmount } from "@/lib/courier";
import { formatBDT, formatDate, formatRelativeTime } from "@/lib/format";
import type {
  CourierPayout,
  CourierPayoutParcel,
  UnpaidParcels,
} from "@/types/shared";
import { Button, Card, Pill, StatCard } from "@/components/ui";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { cn } from "@/lib/cn";

/** Unpaid parcels shown before "Show all". */
const UNPAID_SHOWN = 8;

export default function CourierPage() {
  const [balance, setBalance] = useState<number | null>(null);
  const [unpaid, setUnpaid] = useState<UnpaidParcels | null>(null);
  const [loading, setLoading] = useState(true);
  const [payouts, setPayouts] = useState<CourierPayout[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [payoutError, setPayoutError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [allUnpaid, setAllUnpaid] = useState(false);

  const loadPayouts = useCallback(async (upTo: number) => {
    const token = getAdminToken();
    if (!token) return;
    try {
      const result = await api.listPayouts(upTo, token);
      setPayouts((prev) =>
        upTo === 1
          ? result.items
          : [...prev, ...result.items.filter((item) => !prev.some((p) => p.id === item.id))],
      );
      setHasMore(result.hasMore);
      setPage(upTo);
      setPayoutError(null);
    } catch (err) {
      setPayoutError(apiErrorMessage(err));
    }
  }, []);

  const loadUnpaid = useCallback(async () => {
    const token = getAdminToken();
    if (!token) return;
    setUnpaid(await api.listUnpaidParcels(token).catch(() => null));
  }, []);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) return;
    void (async () => {
      await Promise.all([
        loadPayouts(1),
        loadUnpaid(),
        api
          .getSteadfastBalance(token)
          .then((result) => setBalance(getBalanceAmount(result.item)))
          .catch(() => setBalance(null)),
      ]);
      setLoading(false);
    })();
  }, [loadPayouts, loadUnpaid]);

  // A few payouts per request, so a long backlog cannot time out.
  const checkNew = async () => {
    const token = getAdminToken();
    if (!token) return;
    setChecking(true);
    setNotice(null);
    let done = 0;
    try {
      for (;;) {
        const result = await api.checkNewPayouts(token);
        done += result.checked;
        if (result.remaining === 0 || result.checked === 0) break;
        setNotice(`Checked ${done}, ${result.remaining} to go…`);
      }
      setNotice(
        done === 0
          ? "Every payout was already checked."
          : `Checked ${done} payout${done === 1 ? "" : "s"}.`,
      );
    } catch (err) {
      setNotice(`Stopped after ${done}: ${apiErrorMessage(err)}`);
    }
    await Promise.all([loadPayouts(1), loadUnpaid()]);
    setChecking(false);
  };

  const unchecked = payouts.some((payout) => !payout.checked);
  const shownUnpaid = allUnpaid ? unpaid?.items : unpaid?.items.slice(0, UNPAID_SHOWN);

  return (
    <div>
      <AdminPageHeader
        title="Courier"
        description="Steadfast payouts, unpaid parcels and automatic updates."
      />

      <div className="grid grid-cols-2 gap-3 lg:max-w-2xl">
        <StatCard
          label="Steadfast balance"
          icon={Wallet}
          loading={loading}
          value={balance === null ? "Unavailable" : formatBDT(balance)}
        />
        <StatCard
          label="Not paid yet"
          icon={Hourglass}
          iconTone="warning"
          loading={loading}
          value={unpaid ? formatBDT(unpaid.total) : "Unavailable"}
          hint={
            unpaid &&
            `${unpaid.items.length} delivered parcel${unpaid.items.length === 1 ? "" : "s"}`
          }
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.4fr_1fr] xl:items-start">
        <div className="grid min-w-0 gap-4">
          <Block
            title="Payouts"
            action={
              <Button
                size="sm"
                disabled={checking || loading || Boolean(payoutError)}
                onClick={checkNew}
              >
                {checking ? "Checking…" : "Check new payouts"}
              </Button>
            }
          >
            <p className="text-xs text-fg-muted">
              Checking matches each payout to your orders and points out missing money.
            </p>
            {notice && (
              <p role="status" className="mt-2 text-sm text-fg-soft">
                {notice}
              </p>
            )}
            {loading ? (
              <p className="py-6 text-sm text-fg-muted">Loading…</p>
            ) : payoutError ? (
              <p className="py-6 text-sm text-red-600">{payoutError}</p>
            ) : payouts.length === 0 ? (
              <p className="py-6 text-sm text-fg-muted">No payouts from Steadfast yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line border-t border-line">
                {payouts.map((payout) => (
                  <PayoutRow
                    key={payout.id}
                    payout={payout}
                    onChecked={(result) => {
                      setPayouts((prev) =>
                        prev.map((p) =>
                          p.id === payout.id ? { ...p, checked: true, ...result } : p,
                        ),
                      );
                      if (!payout.checked) void loadUnpaid();
                    }}
                  />
                ))}
              </ul>
            )}
            {hasMore && !payoutError && (
              <Button
                size="sm"
                variant="ghost"
                className="mt-3"
                onClick={() => loadPayouts(page + 1)}
              >
                Show older payouts
              </Button>
            )}
          </Block>
        </div>

        <div className="grid min-w-0 gap-4">
          <Block title="Delivered, not paid yet">
            {(unchecked || payoutError) && (
              <p className="mb-2 text-xs text-fg-muted">
                Parcels leave this list as their payouts are checked.
              </p>
            )}
            {!unpaid ? (
              <p className="py-4 text-sm text-fg-muted">
                {loading ? "Loading…" : "Could not load this list."}
              </p>
            ) : unpaid.items.length === 0 ? (
              <p className="py-4 text-sm text-fg-muted">
                Every delivered cash parcel has been paid.
              </p>
            ) : (
              <>
                <ul className="divide-y divide-line">
                  {shownUnpaid?.map((parcel) => (
                    <li key={parcel._id}>
                      <Link
                        href={`/admin/orders/${parcel._id}`}
                        className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm hover:opacity-70"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {parcel.customerName || parcel.orderNumber}
                          </span>
                          <span className="block truncate text-[11px] text-fg-muted">
                            {parcel.orderNumber} · delivered{" "}
                            {formatRelativeTime(parcel.deliveredAt)}
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {formatBDT(parcel.amount)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {!allUnpaid && unpaid.items.length > UNPAID_SHOWN && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="mt-2"
                    onClick={() => setAllUnpaid(true)}
                  >
                    Show all {unpaid.items.length}
                  </Button>
                )}
              </>
            )}
          </Block>
          <AutomaticUpdates />
        </div>
      </div>
    </div>
  );
}

function Block({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card padding="sm" className="min-w-0">
      <div className="mb-2 flex min-h-9 items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

function PayoutRow({
  payout,
  onChecked,
}: {
  payout: CourierPayout;
  onChecked: (result: { parcels: number; problems: number }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [parcels, setParcels] = useState<CourierPayoutParcel[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setOpen(!open);
    const token = getAdminToken();
    if (open || parcels || !token) return;
    setError(null);
    try {
      const result = await api.checkPayout(payout.id, payout.status, token);
      setParcels(result.parcels);
      onChecked({ parcels: result.parcels.length, problems: result.problems });
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  };

  const paidAt =
    payout.paidAt && !Number.isNaN(Date.parse(payout.paidAt)) ? formatDate(payout.paidAt) : null;

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex min-h-14 w-full items-center gap-3 py-2 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold tabular-nums">
            {payout.amount === undefined ? `Payout ${payout.id}` : formatBDT(payout.amount)}
          </span>
          <span className="block truncate text-[11px] text-fg-muted">
            {[
              paidAt,
              payout.amount === undefined ? null : `#${payout.id}`,
              payout.status && formatCourierStatus(payout.status),
              payout.checked && payout.parcels !== undefined
                ? `${payout.parcels} parcel${payout.parcels === 1 ? "" : "s"}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        {!payout.checked ? (
          <Pill>Not checked</Pill>
        ) : payout.problems ? (
          <Pill tone="danger">{payout.problems} to look at</Pill>
        ) : payout.parcels === 0 ? (
          <Pill>No parcels listed</Pill>
        ) : (
          <Pill tone="success">All matched</Pill>
        )}
        <ChevronDown
          size={16}
          className={cn(
            "shrink-0 text-fg-muted transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div className="mb-3 rounded-lg bg-bg-soft px-3 py-1">
          {error ? (
            <p className="py-2 text-xs text-red-600">{error}</p>
          ) : !parcels ? (
            <p className="py-2 text-xs text-fg-muted">Matching parcels to orders…</p>
          ) : parcels.length === 0 ? (
            <p className="py-2 text-xs text-fg-muted">
              Steadfast did not list any parcels for this payout.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {parcels.map((parcel, index) => (
                <li key={index} className="flex items-start justify-between gap-3 py-2 text-xs">
                  <div className="min-w-0">
                    {parcel.orderId ? (
                      <Link
                        href={`/admin/orders/${parcel.orderId}`}
                        className="font-medium underline underline-offset-2"
                      >
                        {parcel.orderNumber}
                      </Link>
                    ) : (
                      <span className="font-medium">
                        {parcel.invoice || `Parcel ${parcel.consignmentId ?? ""}`}
                      </span>
                    )}
                    <p className="truncate text-[11px] text-fg-muted">
                      {[
                        parcel.customerName,
                        parcel.status && formatCourierStatus(parcel.status),
                        parcel.charge !== undefined && `fee ${formatBDT(parcel.charge)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {parcel.problem === "no_order" && (
                      <p className="text-red-600">No order in your shop matches this parcel.</p>
                    )}
                    {parcel.problem === "short" && (
                      <p className="text-red-600">
                        {formatBDT((parcel.asked ?? 0) - (parcel.cod ?? 0))} less than the{" "}
                        {formatBDT(parcel.asked ?? 0)} you asked for.
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {parcel.cod === undefined ? "" : formatBDT(parcel.cod)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

/** What to paste into Steadfast's panel, and whether messages are arriving. */
function AutomaticUpdates() {
  const [setup, setSetup] = useState<{ token: string; lastMessageAt: string | null } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) return;
    api
      .getSteadfastWebhook(token)
      .then(setSetup)
      .catch(() => setFailed(true));
  }, []);

  const address = `${API_BASE || (typeof window === "undefined" ? "" : window.location.origin)}/api/webhooks/steadfast`;
  const local = /\/\/(localhost|127\.0\.0\.1)/.test(address);

  return (
    <Block
      title="Automatic updates"
      action={
        setup &&
        (setup.lastMessageAt ? (
          <Pill tone="success">Working</Pill>
        ) : (
          <Pill tone="warning">Not set up</Pill>
        ))
      }
    >
      {failed ? (
        <p className="py-4 text-sm text-red-600">Could not load the setup details.</p>
      ) : !setup ? (
        <p className="py-4 text-sm text-fg-muted">Loading…</p>
      ) : (
        <>
          <p className="text-xs text-fg-muted">
            {setup.lastMessageAt
              ? `Last update from Steadfast ${formatRelativeTime(setup.lastMessageAt)}.`
              : "Paste these two into the webhook settings of your Steadfast panel. If you can’t find them there, ask Steadfast support to switch webhooks on."}
          </p>
          <CopyRow label="Callback URL" value={address} />
          <CopyRow label="Auth token (Bearer)" value={setup.token} secret />
          {local && (
            <p className="mt-3 text-xs text-amber-700">
              This is a preview on your computer. Copy these from the live site instead:
              Steadfast can’t reach this address.
            </p>
          )}
        </>
      )}
    </Block>
  );
}

function CopyRow({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState(!secret);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard access: show it, so it can be copied by hand.
      setShown(true);
    }
  };

  return (
    <div className="mt-3">
      <p className="text-xs text-fg-soft">{label}</p>
      <div className="mt-1 flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-lg bg-bg-soft px-3 py-2 text-xs">
          {shown ? value : "•".repeat(16)}
        </code>
        {secret && (
          <Button size="sm" variant="ghost" className="!px-3" onClick={() => setShown(!shown)}>
            {shown ? "Hide" : "Show"}
          </Button>
        )}
        <Button size="sm" variant="secondary" className="!px-3" onClick={copy}>
          <Copy size={14} />
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}
