"use client";
import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui";

/** Something to paste elsewhere, with a Copy button. `secret` hides it at first. */
export function CopyRow({
  label,
  value,
  secret,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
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
