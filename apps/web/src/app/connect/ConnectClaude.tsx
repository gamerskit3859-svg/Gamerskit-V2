"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Eye, PencilLine } from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { Button, Card, LinkButton, Loader } from "@/components/ui";

type Access = "full" | "view";

const CHOICES: Array<{ value: Access; title: string; text: string; Icon: typeof Eye }> = [
  {
    value: "full",
    title: "Look and make changes",
    text: "Everything below, plus adding and changing products, categories, stock, coupons, orders and expenses, and sending parcels to Steadfast.",
    Icon: PencilLine,
  },
  {
    value: "view",
    title: "Only look",
    text: "Sales, accounts, Steadfast payouts, stock, orders and customers. Nothing can be changed.",
    Icon: Eye,
  },
];

/** Claude sends the admin here to be let in. */
export function ConnectClaude() {
  const request = useSearchParams().get("request") ?? "";
  // Signing in happens in the header's drawer; look again once it is done.
  const userId = useAuth((s) => s.user?.id);
  const [state, setState] = useState<"loading" | "signin" | "notadmin" | "ready" | "leaving">(
    "loading",
  );
  const [details, setDetails] = useState<{
    clientName: string;
    sendsTo: string;
    thisComputer: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [access, setAccess] = useState<Access>("full");

  useEffect(() => {
    let stale = false;
    api
      .getConnectRequest(request || "none")
      .then((found) => {
        if (stale) return;
        setDetails(found);
        setState("ready");
      })
      .catch((err) => {
        if (stale) return;
        const { status } = err as { status?: number };
        if (status === 401) setState("signin");
        else if (status === 403) setState("notadmin");
        else setError(apiErrorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [request, userId]);

  const answer = async (choice: Access | null) => {
    setState("leaving");
    setError(null);
    try {
      const { redirectTo } = await api.answerConnectRequest(request, choice);
      window.location.assign(redirectTo);
    } catch (err) {
      setError(apiErrorMessage(err));
      setState("ready");
    }
  };

  return (
    <Card padding="md">
      <h1 className="heading text-xl sm:text-2xl">Connect Claude to your shop</h1>
      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}
      {!error && state === "loading" && <Loader />}
      {state === "signin" && (
        <>
          <p className="mt-3 text-sm text-fg-soft">Sign in with your admin account to continue.</p>
          <LinkButton
            className="mt-5 w-full"
            href={`/?auth=login&next=${encodeURIComponent(`/connect?request=${request}`)}`}
          >
            Sign in
          </LinkButton>
        </>
      )}
      {state === "notadmin" && (
        <p className="mt-3 text-sm text-fg-soft">
          Only an admin can connect Claude. Sign out, then open the link from Claude again with an
          admin account.
        </p>
      )}
      {details && (state === "ready" || state === "leaving") && (
        <>
          <p className="mt-3 text-sm text-fg-soft">
            <strong className="font-semibold text-fg">{details.clientName}</strong> wants to work
            with this shop. You will be sent back to{" "}
            <strong className="font-semibold text-fg">
              {details.thisComputer ? "a program on this computer" : details.sendsTo}
            </strong>
            .
          </p>
          <fieldset className="mt-5 space-y-3">
            <legend className="sr-only">What Claude may do</legend>
            {CHOICES.map(({ value, title, text, Icon }) => (
              <label
                key={value}
                className={cn(
                  "flex cursor-pointer gap-3 rounded-2xl border p-4 transition-colors",
                  access === value ? "border-fg bg-bg-soft" : "border-line hover:bg-bg-soft",
                )}
              >
                <input
                  type="radio"
                  name="access"
                  className="mt-1"
                  checked={access === value}
                  onChange={() => setAccess(value)}
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <Icon size={15} aria-hidden /> {title}
                  </span>
                  <span className="mt-1 block text-xs text-fg-soft">{text}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="mt-4 text-xs text-fg-muted">
            Only continue if you started this from Claude yourself. It includes your customers’
            names, phone numbers and addresses. You can disconnect any time from Claude in your
            admin menu.
          </p>
          <div className="mt-5 flex gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={state === "leaving"}
              onClick={() => answer(null)}
            >
              Cancel
            </Button>
            <Button
              className="flex-1"
              disabled={state === "leaving"}
              onClick={() => answer(access)}
            >
              {state === "leaving" ? "One moment…" : "Allow"}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
