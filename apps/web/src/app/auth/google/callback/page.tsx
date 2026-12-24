"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { setAdminToken } from "@/lib/admin-token";
import { track } from "@/lib/tracking";

export default function GoogleCallbackPage() {
  const router = useRouter();
  const setSession = useAuth((s) => s.setSession);
  const [message, setMessage] = useState("Finishing Google sign-in...");

  useEffect(() => {
    let cancelled = false;

    async function finishGoogleSignIn() {
      try {
        const params = new URLSearchParams(
          window.location.hash
            ? window.location.hash.slice(1)
            : window.location.search.slice(1),
        );
        const error = params.get("error");
        if (error) {
          throw new Error(params.get("error_description") || error);
        }

        const state = params.get("state");
        const expectedState = sessionStorage.getItem("gk_google_oauth_state");
        if (!state || !expectedState || state !== expectedState) {
          throw new Error("Google sign-in state could not be verified.");
        }

        const accessToken = params.get("access_token");
        if (!accessToken) {
          throw new Error("Google did not return an access token.");
        }

        // Our server asks Google who this is; the browser's word is not enough.
        const result = await api.loginGoogle(accessToken);

        const mode = sessionStorage.getItem("gk_google_mode");
        track({
          event: mode === "register" ? "CompleteRegistration" : "Lead",
          contentName: `Google ${mode === "register" ? "Registration" : "Login"}`,
          user: {
            email: result.user.email,
            firstName: result.user.name?.split(" ")[0],
            lastName: result.user.name?.split(" ").slice(1).join(" "),
          },
        });

        sessionStorage.removeItem("gk_google_oauth_state");
        const next = sessionStorage.getItem("gk_google_next");
        sessionStorage.removeItem("gk_google_next");
        sessionStorage.removeItem("gk_google_mode");

        if (cancelled) return;

        setSession({ token: result.token, user: result.user });
        if (result.user.role === "admin" || result.user.role === "staff") {
          setAdminToken();
          router.replace(next || "/admin");
        } else {
          router.replace(next === "/admin" ? "/account" : next || "/account");
        }
      } catch (err) {
        if (process.env.NODE_ENV !== "production") {
          console.error("[auth] Google redirect sign-in failed", err);
        }
        if (!cancelled) {
          setMessage("Google sign-in did not work. Please try again, or use your email.");
          window.setTimeout(() => router.replace("/?auth=login"), 2500);
        }
      }
    }

    void finishGoogleSignIn();
    return () => {
      cancelled = true;
    };
  }, [router, setSession]);

  return (
    <main className="flex min-h-[60vh] items-center justify-center px-4 text-center text-sm text-fg-muted">
      {message}
    </main>
  );
}
