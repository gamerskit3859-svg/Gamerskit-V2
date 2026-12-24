"use client";

import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { MarketingPixel, MarketingSettings } from "@/types/shared";
import { Button, FieldLabel, Input } from "@/components/ui";
import { Notice, type Message } from "@/components/admin/media/MediaParts";
import { PlatformCard } from "./PlatformCard";

export interface PixelCardProps {
  platform: "facebook" | "tiktok";
  name: string;
  icon: ReactNode;
  about: string;
  source: { label: string; href: string };
  idExample: string;
  idFrom: string;
  tokenFrom: string;
  settings: MarketingSettings;
  onSaved: (settings: MarketingSettings) => void;
}

/** One pixel as it is being edited. */
type Row = { key: number; pixelId: string; token: string; replacing: boolean };

const MAX_PIXELS = 5;
let lastKey = 0;
const row = (pixelId = ""): Row => ({ key: ++lastKey, pixelId, token: "", replacing: false });
/** The saved pixels, or one empty box to start with. */
const rowsOf = (pixels: MarketingPixel[]) =>
  pixels.length > 0 ? pixels.map((pixel) => row(pixel.pixelId)) : [row()];

/** Facebook and TikTok work alike: pixels in the browser, a token each for our server. */
export function PixelCard({
  platform,
  name,
  icon,
  about,
  source,
  idExample,
  idFrom,
  tokenFrom,
  settings,
  onSaved,
}: PixelCardProps) {
  const account = settings[platform];
  const [rows, setRows] = useState(() => rowsOf(account.pixels));
  const several = rows.length > 1;
  const savedPixel = (pixelId: string) =>
    account.pixels.find((pixel) => pixel.pixelId === pixelId.trim());
  const refused = account.pixels.find((pixel) => pixel.lastSent && !pixel.lastSent.ok);

  function change(key: number, part: Partial<Row>) {
    setRows((current) => current.map((one) => (one.key === key ? { ...one, ...part } : one)));
  }

  async function save(isOn: boolean) {
    const saved = await api.saveMarketingPixels(platform, {
      isOn,
      pixels: rows.map(({ pixelId, token }) => ({ pixelId, token: token.trim() || undefined })),
    });
    setRows(rowsOf(saved[platform].pixels));
    onSaved(saved);
  }

  /** At once, and only that: what is typed in the other boxes stays unsaved. */
  async function removeToken(pixelId: string) {
    onSaved(
      await api.saveMarketingPixels(platform, {
        isOn: account.isOn,
        pixels: account.pixels.map((pixel) => ({
          pixelId: pixel.pixelId,
          token: pixel.pixelId === pixelId ? null : undefined,
        })),
      }),
    );
  }

  return (
    <PlatformCard
      name={name}
      icon={icon}
      about={about}
      source={source}
      isOn={account.isOn}
      problem={
        refused?.lastSent
          ? `${name} refused an event from our server ${formatRelativeTime(refused.lastSent.at)}${
              several ? ` for pixel ${refused.pixelId}` : ""
            }: ${refused.lastSent.message ?? ""}`
          : null
      }
      changed={
        rows.some((one) => one.token.trim() !== "") ||
        rows
          .map((one) => one.pixelId.trim())
          .filter(Boolean)
          .join() !== account.pixels.map((pixel) => pixel.pixelId).join()
      }
      onSave={save}
    >
      {rows.map((one, index) => {
        const saved = savedPixel(one.pixelId);
        return (
          <div
            key={one.key}
            role="group"
            aria-label={several ? `Pixel ${index + 1}` : "Pixel"}
            className={cn("space-y-4", index > 0 && "border-t border-line pt-4")}
          >
            <div>
              <FieldLabel
                htmlFor={`${platform}-${one.key}`}
                hint={index === 0 ? idFrom : undefined}
              >
                {several ? `Pixel ID ${index + 1}` : "Pixel ID"}
              </FieldLabel>
              <div className="flex items-center gap-2">
                <Input
                  id={`${platform}-${one.key}`}
                  value={one.pixelId}
                  onChange={(e) => change(one.key, { pixelId: e.target.value })}
                  placeholder={idExample}
                  autoComplete="off"
                  spellCheck={false}
                  className="min-w-0 flex-1"
                />
                {several && (
                  <button
                    type="button"
                    aria-label={`Remove pixel ${index + 1}`}
                    onClick={() => setRows(rows.filter((other) => other.key !== one.key))}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-bg-soft hover:text-red-600"
                  >
                    <Trash2 size={17} aria-hidden />
                  </button>
                )}
              </div>
            </div>

            {saved?.hasToken && !one.replacing ? (
              <>
                <SavedToken
                  name={name}
                  lastSent={saved.lastSent}
                  onReplace={() => change(one.key, { replacing: true })}
                  onRemove={() => removeToken(saved.pixelId)}
                />
                <TestEvent
                  platform={platform}
                  pixelId={saved.pixelId}
                  name={name}
                  onSent={onSaved}
                />
              </>
            ) : (
              <div>
                <FieldLabel label="Access token" hint="optional">
                  <Input
                    type="password"
                    value={one.token}
                    onChange={(e) => change(one.key, { token: e.target.value })}
                    placeholder="Paste it here"
                    // Not a password of this site: keeps browsers from filling one in.
                    autoComplete="new-password"
                    spellCheck={false}
                  />
                </FieldLabel>
                {index === 0 && (
                  <p className="mt-1.5 text-xs text-fg-muted">
                    Also counts the sales ad blockers hide. {tokenFrom}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}

      {rows.length < MAX_PIXELS && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => setRows([...rows, row()])}
        >
          <Plus size={15} aria-hidden />
          Add another pixel
        </Button>
      )}
    </PlatformCard>
  );
}

function SavedToken({
  name,
  lastSent,
  onReplace,
  onRemove,
}: {
  name: string;
  lastSent: MarketingPixel["lastSent"];
  onReplace: () => void;
  onRemove: () => Promise<void>;
}) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-fg-soft">
        Access token
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg-soft px-3 py-2">
        <p className="text-sm">
          Saved
          <span className="ml-2 text-xs text-fg-muted">
            {lastSent?.ok
              ? `last event reached ${name} ${formatRelativeTime(lastSent.at)}`
              : lastSent
                ? "last event was refused"
                : "nothing sent yet"}
          </span>
        </p>
        <div className="flex gap-1">
          <Button type="button" size="sm" variant="ghost" className="!px-3" onClick={onReplace}>
            Replace
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="!px-3"
            disabled={removing}
            onClick={async () => {
              setRemoving(true);
              try {
                await onRemove();
              } catch (err) {
                setError(apiErrorMessage(err));
                setRemoving(false);
              }
            }}
          >
            {removing ? "Removing…" : "Remove"}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/** Sends one made-up event that shows on the platform's own test page only. */
function TestEvent({
  platform,
  pixelId,
  name,
  onSent,
}: {
  platform: "facebook" | "tiktok";
  pixelId: string;
  name: string;
  onSent: (settings: MarketingSettings) => void;
}) {
  const [testCode, setTestCode] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  async function send() {
    setSending(true);
    setMessage(null);
    try {
      const result = await api.testMarketingPixel(platform, pixelId, testCode);
      setMessage(
        result.ok
          ? { tone: "success", text: `${name} accepted it. Look for it under Test events.` }
          : { tone: "error", text: `${name} refused it: ${result.message ?? "no reason given"}` },
      );
      onSent(await api.getMarketing());
    } catch (err) {
      setMessage({ tone: "error", text: apiErrorMessage(err) });
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      <FieldLabel htmlFor={`${platform}-test-${pixelId}`} hint="the code on its Test events page">
        Try the token
      </FieldLabel>
      <div className="mb-3 flex gap-2">
        <Input
          id={`${platform}-test-${pixelId}`}
          value={testCode}
          onChange={(e) => setTestCode(e.target.value)}
          onKeyDown={(e) => {
            // Enter here means "send the test", not "save the card".
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (testCode.trim()) void send();
          }}
          placeholder="TEST12345"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1"
        />
        <Button
          type="button"
          variant="secondary"
          className="shrink-0"
          disabled={sending || !testCode.trim()}
          onClick={send}
        >
          {sending ? "Sending…" : "Send test"}
        </Button>
      </div>
      <Notice message={message} />
    </div>
  );
}
