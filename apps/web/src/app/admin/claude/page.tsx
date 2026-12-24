"use client";
import { useCallback, useEffect, useState } from "react";
import { api, apiErrorMessage } from "@/lib/api";
import { formatDate, formatRelativeTime } from "@/lib/format";
import type { ConnectorOverview } from "@/types/shared";
import { Button, Card, Pill, Loader } from "@/components/ui";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { CopyRow } from "@/components/admin/CopyRow";

export default function ClaudePage() {
  const [data, setData] = useState<ConnectorOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.getConnector());
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const disconnect = async (id: string) => {
    setEnding(id);
    try {
      await api.disconnectClaude(id);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setEnding(null);
    }
  };

  const local = /\/\/(localhost|127\.0\.0\.1)/.test(data?.address ?? "");

  return (
    <div>
      <AdminPageHeader
        title="Claude"
        description="Ask about your shop, or have work done in it, from a Claude chat."
      />
      {error && (
        <p role="alert" className="mb-4 text-sm text-red-600">
          {error}
        </p>
      )}
      {!data ? (
        !error && <Loader />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <Card padding="sm" className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight">Connect</h2>
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-sm text-fg-soft">
              <li>In Claude, open Settings, then Connectors.</li>
              <li>Choose Add, then Custom, and paste this address.</li>
              <li>Choose Connect, sign in here as admin and press Allow.</li>
            </ol>
            <CopyRow label="Address" value={data.address} />
            {local && (
              <p className="mt-3 text-xs text-amber-700">
                This is a preview on your computer. Copy the address from the live site instead:
                Claude can’t reach this one.
              </p>
            )}
          </Card>

          <Card padding="sm" className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight">Connected</h2>
            {data.connections.length === 0 ? (
              <p className="py-4 text-sm text-fg-muted">Nothing is connected.</p>
            ) : (
              <ul className="mt-1 divide-y divide-line">
                {data.connections.map((connection) => (
                  <li key={connection._id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {connection.name}
                        <Pill tone={connection.access === "full" ? "info" : "neutral"}>
                          {connection.access === "full" ? "Can make changes" : "Only looks"}
                        </Pill>
                      </p>
                      <p className="mt-1 break-words text-xs text-fg-muted">
                        {connection.adminEmail} · since {formatDate(connection.connectedAt)} ·{" "}
                        {connection.lastUsedAt
                          ? `used ${formatRelativeTime(connection.lastUsedAt)}`
                          : "not used yet"}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={ending === connection._id}
                      onClick={() => disconnect(connection._id)}
                    >
                      {ending === connection._id ? "Ending…" : "Disconnect"}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card padding="sm" className="min-w-0 lg:col-span-2">
            <h2 className="text-base font-semibold tracking-tight">What Claude changed</h2>
            {data.actions.length === 0 ? (
              <p className="py-4 text-sm text-fg-muted">
                Nothing yet. Every change made from a chat is listed here.
              </p>
            ) : (
              <ul className="mt-1 divide-y divide-line">
                {data.actions.map((action) => (
                  <li
                    key={action._id}
                    className="flex items-start justify-between gap-3 py-2.5 text-sm"
                  >
                    <span className="min-w-0 break-words">
                      {action.summary}
                      {!action.ok && (
                        <Pill tone="danger" className="ml-2">
                          Not done
                        </Pill>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-fg-muted">
                      {formatRelativeTime(action.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
