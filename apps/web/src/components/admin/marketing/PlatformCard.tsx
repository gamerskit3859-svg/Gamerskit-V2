"use client";

import { useState, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { apiErrorMessage } from "@/lib/api";
import { Button, Card, Pill, Switch } from "@/components/ui";
import { Notice, type Message } from "@/components/admin/media/MediaParts";

export interface PlatformCardProps {
  name: string;
  icon: ReactNode;
  /** What connecting it does, in one line. */
  about: string;
  /** The page where the IDs below are found. */
  source: { label: string; href: string };
  isOn: boolean;
  /** Something needs the owner's eye although it is on. */
  problem?: string | null;
  /** The boxes hold something not saved yet. */
  changed: boolean;
  onSave: (isOn: boolean) => Promise<void>;
  children: ReactNode;
}

/** One ad company: on or off, its IDs, and where to find them. */
export function PlatformCard({
  name,
  icon,
  about,
  source,
  isOn,
  problem,
  changed,
  onSave,
  children,
}: PlatformCardProps) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  async function save(next: boolean) {
    setSaving(true);
    setMessage(null);
    try {
      await onSave(next);
      setMessage({
        tone: "success",
        text: next
          ? "Saved. The shop uses it within a minute."
          : `Saved. The shop reports nothing to ${name}.`,
      });
    } catch (err) {
      setMessage({ tone: "error", text: apiErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card padding="md" className="min-w-0">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-bg-soft">
          {icon}
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="text-base font-semibold tracking-tight">{name}</h2>
          <Pill tone={!isOn ? "neutral" : problem ? "warning" : "success"}>
            {!isOn ? "Off" : problem ? "Needs a look" : "On"}
          </Pill>
        </div>
        <Switch
          checked={isOn}
          disabled={saving}
          label={`Report to ${name}`}
          onChange={(next) => void save(next)}
        />
      </div>
      <p className="mt-3 text-sm text-fg-soft">{about}</p>
      {isOn && problem && <p className="mt-2 break-words text-sm text-amber-700">{problem}</p>}

      <form
        className="mt-5 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save(true);
        }}
      >
        {children}
        <Notice message={message} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <a
            href={source.href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-9 items-center gap-1.5 text-sm text-fg-soft underline-offset-4 hover:text-fg hover:underline"
          >
            {source.label}
            <ExternalLink size={14} aria-hidden />
          </a>
          <Button type="submit" disabled={saving || (isOn && !changed)}>
            {saving ? "Saving…" : isOn ? "Save" : "Save and turn on"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
