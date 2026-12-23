"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";
import { api } from "@/lib/api";
import { AUTH_TOKEN_STORAGE_KEY, COOKIE_SESSION, useAuth } from "@/lib/auth";
import type { AuthUser } from "@/types/shared";
import { Button, Card, FieldLabel, Input } from "@/components/ui";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";

/** The API's own words for a refused change, e.g. "Your current password is incorrect." */
function errorMessage(err: unknown): string {
  const body = (err as { body?: { error?: unknown } }).body;
  if (typeof body?.error === "string") return body.error;
  if ((err as { status?: number }).status === 401) {
    return "Your session has expired. Please sign in again.";
  }
  return "Something went wrong. Please try again.";
}

const ROLE_LABEL: Record<string, string> = {
  admin: "Admin",
  staff: "Staff",
  customer: "Customer",
};

export default function AdminProfilePage() {
  const setSession = useAuth((s) => s.setSession);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then(({ user }) => {
        if (!cancelled) setUser(user);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function saved(next: AuthUser, token?: string) {
    setUser(next);
    // Keep the sidebar's name and email in step. A token kept in local
    // storage (rather than the cookie) is swapped for the reissued one.
    const stored =
      typeof window !== "undefined" &&
      window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    setSession({ token: stored && token ? token : COOKIE_SESSION, user: next });
  }

  return (
    <div>
      <AdminPageHeader
        title="Your profile"
        description="Your name, contact details and password for signing in to the admin."
      />

      {loadError && (
        <Card tone="soft" padding="lg" className="mt-4 max-w-2xl">
          <p className="text-sm text-red-600">{loadError}</p>
        </Card>
      )}

      {!user && !loadError && (
        <p className="mt-6 text-sm text-fg-muted">Loading…</p>
      )}

      {user && (
        <div className="mt-4 grid max-w-2xl gap-4">
          <DetailsForm key={user.id} user={user} onSaved={saved} />
          <PasswordForm hasPassword={user.hasPassword !== false} onSaved={saved} />
        </div>
      )}
    </div>
  );
}

function Notice({ ok, text }: { ok: boolean; text: string }) {
  return (
    <p
      role={ok ? "status" : "alert"}
      className={
        ok
          ? "flex items-center gap-1.5 text-sm text-emerald-700"
          : "text-sm text-red-600"
      }>
      {ok && <CheckCircle2 size={15} />}
      {text}
    </p>
  );
}

function DetailsForm({
  user,
  onSaved,
}: {
  user: AuthUser;
  onSaved: (user: AuthUser, token?: string) => void;
}) {
  const [name, setName] = useState(user.name ?? "");
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState(user.phone ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const emailChanged = email.trim() !== user.email;
  const needsPassword = emailChanged && user.hasPassword !== false;
  const changed =
    emailChanged ||
    name.trim() !== (user.name ?? "") ||
    phone.trim() !== (user.phone ?? "");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const { user: next, token } = await api.updateProfile({
        name: name.trim(),
        phone: phone.trim(),
        ...(emailChanged ? { email: email.trim(), currentPassword } : {}),
      });
      setCurrentPassword("");
      setNotice({
        ok: true,
        text: emailChanged
          ? "Saved. Sign in with your new email from now on."
          : "Your details are saved.",
      });
      onSaved(next, token);
    } catch (err) {
      setNotice({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card padding="lg">
      <form onSubmit={submit} className="space-y-4">
        <div className="flex items-center gap-4">
          <span
            aria-hidden
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-foreground text-lg font-semibold uppercase text-background">
            {(user.name?.trim() || user.email).slice(0, 1)}
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold">{user.name || "No name yet"}</p>
            <p className="truncate text-sm text-fg-soft">
              {ROLE_LABEL[user.role] ?? user.role} · {user.email}
            </p>
          </div>
        </div>

        <FieldLabel label="Name">
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNotice(null);
            }}
            autoComplete="name"
            maxLength={80}
          />
        </FieldLabel>
        <FieldLabel label="Email" hint="you sign in with this">
          <Input
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setNotice(null);
            }}
            autoComplete="email"
            required
          />
        </FieldLabel>
        {needsPassword && (
          <FieldLabel label="Current password" hint="needed to change your email">
            <Input
              type="password"
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                setNotice(null);
              }}
              autoComplete="current-password"
              required
            />
          </FieldLabel>
        )}
        <FieldLabel label="Phone">
          <Input
            type="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setNotice(null);
            }}
            autoComplete="tel"
            placeholder="01XXXXXXXXX"
            maxLength={20}
          />
        </FieldLabel>

        {notice && <Notice {...notice} />}
        <div className="flex justify-end">
          <Button type="submit" disabled={busy || !changed}>
            {busy ? "Saving…" : "Save details"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordForm({
  hasPassword,
  onSaved,
}: {
  hasPassword: boolean;
  onSaved: (user: AuthUser) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const tooShort = newPassword.length > 0 && newPassword.length < 8;
  const mismatch = confirm.length > 0 && confirm !== newPassword;
  const ready =
    newPassword.length >= 8 &&
    confirm === newPassword &&
    (!hasPassword || currentPassword.length > 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const { user } = await api.changePassword({
        ...(hasPassword ? { currentPassword } : {}),
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirm("");
      setNotice({ ok: true, text: "Your password is changed." });
      onSaved(user);
    } catch (err) {
      setNotice({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card padding="lg">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h2 className="font-semibold">{hasPassword ? "Change password" : "Set a password"}</h2>
          <p className="mt-0.5 text-sm text-fg-soft">
            {hasPassword
              ? "Use at least 8 characters."
              : "You signed up with Google or Facebook. Add a password to also sign in with your email."}
          </p>
        </div>

        {hasPassword && (
          <FieldLabel label="Current password">
            <Input
              type="password"
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                setNotice(null);
              }}
              autoComplete="current-password"
            />
          </FieldLabel>
        )}
        <FieldLabel label="New password">
          <Input
            type="password"
            value={newPassword}
            onChange={(e) => {
              setNewPassword(e.target.value);
              setNotice(null);
            }}
            autoComplete="new-password"
            aria-invalid={tooShort || undefined}
          />
        </FieldLabel>
        {tooShort && <p className="-mt-2 text-xs text-red-600">Use at least 8 characters.</p>}
        <FieldLabel label="Confirm new password">
          <Input
            type="password"
            value={confirm}
            onChange={(e) => {
              setConfirm(e.target.value);
              setNotice(null);
            }}
            autoComplete="new-password"
            aria-invalid={mismatch || undefined}
          />
        </FieldLabel>
        {mismatch && <p className="-mt-2 text-xs text-red-600">The passwords don&apos;t match.</p>}

        {notice && <Notice {...notice} />}
        <div className="flex justify-end">
          <Button type="submit" disabled={busy || !ready}>
            {busy ? "Saving…" : hasPassword ? "Change password" : "Set password"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
