"use client";

import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Eye, EyeOff } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { setAdminToken } from "@/lib/admin-token";
import { track } from "@/lib/tracking";
import { GoogleIcon } from "@/components/BrandIcon";
import type { AuthUser } from "@/types/shared";
import { Button } from "@/components/ui";

interface AuthDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: "login" | "register";
  nextParam?: string | null;
}

export function AuthDrawer({
  isOpen,
  onClose,
  initialTab = "login",
  nextParam,
}: AuthDrawerProps) {
  const router = useRouter();
  const setSession = useAuth((s) => s.setSession);

  const [activeTab, setActiveTab] = useState<"login" | "register">(initialTab);
  const [showPassword, setShowPassword] = useState(false);

  // States
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [registerName, setRegisterName] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPhone, setRegisterPhone] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerLoading, setRegisterLoading] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  function redirectByRole(token: string, user: AuthUser) {
    setSession({ token, user });
    if (user.role === "admin" || user.role === "staff") {
      setAdminToken();
      router.replace(nextParam ?? "/admin");
    } else {
      router.replace(
        nextParam === "/admin" ? "/account" : (nextParam ?? "/account"),
      );
    }
    onClose();
  }

  // --- Social Login Handlers ---

  function handleGoogleLogin() {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    const setLoading =
      activeTab === "login" ? setLoginLoading : setRegisterLoading;
    const setError = activeTab === "login" ? setLoginError : setRegisterError;

    if (!clientId) {
      setError("Google Client ID is missing.");
      return;
    }

    setLoading(true);
    setError(null);

    const state = crypto.randomUUID();
    const redirectUri =
      process.env.NEXT_PUBLIC_GOOGLE_REDIRECT_URI ||
      `${window.location.origin}/auth/google/callback`;
    sessionStorage.setItem("gk_google_oauth_state", state);
    sessionStorage.setItem("gk_google_next", nextParam ?? "");
    sessionStorage.setItem("gk_google_mode", activeTab);

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "token");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("prompt", "select_account");
    authUrl.searchParams.set("state", state);

    window.location.assign(authUrl.toString());
  }

  // --- Form Handlers ---

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);
    try {
      const r = await api.login(loginEmail, loginPassword);
      track({
        event: "Lead",
        contentName: "User Login",
        user: {
          email: loginEmail,
        },
      });
      redirectByRole(r.token, r.user);
    } catch (err) {
      const status = (err as { status?: number }).status;
      setLoginError(
        status === 401
          ? "Email or password is incorrect."
          : "Sign-in failed. Please try again.",
      );
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setRegisterLoading(true);
    setRegisterError(null);
    try {
      const r = await api.register({
        email: registerEmail,
        password: registerPassword,
        name: registerName,
        phone: registerPhone,
      });
      track({
        event: "CompleteRegistration",
        contentName: "User Registration",
        user: {
          email: registerEmail,
          firstName: registerName.split(" ")[0],
          lastName: registerName.split(" ").slice(1).join(" "),
          phone: registerPhone,
        },
      });
      setSession({ token: r.token, user: r.user });
      router.replace(nextParam ?? "/account");
      onClose();
    } catch (err) {
      const status = (err as { status?: number }).status;
      setRegisterError(
        status === 409
          ? "An account with that email already exists."
          : "Sign-up failed. Please try again.",
      );
    } finally {
      setRegisterLoading(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-gray-900 focus:bg-white focus:ring-4 focus:ring-gray-100";
  const labelClass =
    "block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5";

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 998,
              background: "rgba(0,0,0,0.45)",
              backdropFilter: "blur(6px)",
              WebkitBackdropFilter: "blur(6px)",
            }}
            onClick={onClose}
          />

          {/* Drawer */}
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 260 }}
            style={{
              position: "fixed",
              top: 0,
              right: 0,
              bottom: 0,
              zIndex: 999,
              width: "min(100vw, 480px)",
              display: "flex",
              flexDirection: "column",
              background: "var(--color-white)",
              boxShadow: "-8px 0 60px rgba(0,0,0,0.14)",
            }}>
            {/* Header */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "20px 24px",
                borderBottom: "1px solid var(--line)",
                flexShrink: 0,
              }}>
              <div>
                <p
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: "0.12em",
                    textTransform: "uppercase",
                    color: "var(--fg-muted)",
                    margin: 0,
                  }}>
                  GK Shop
                </p>
                <h2
                  className="heading"
                  style={{
                    fontSize: 20,
                    color: "var(--fg)",
                    margin: "2px 0 0",
                  }}>
                  {activeTab === "login" ? "Welcome back" : "Create account"}
                </h2>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: "50%",
                  border: "1px solid var(--line)",
                  background: "var(--bg-soft)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}>
                <X size={16} color="var(--fg-soft)" />
              </button>
            </div>

            {/* Tab switcher */}
            <div
              style={{
                display: "flex",
                borderBottom: "1px solid var(--line)",
                flexShrink: 0,
              }}>
              {(["login", "register"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  style={{
                    flex: 1,
                    padding: "14px 0",
                    fontSize: 13,
                    fontWeight: 600,
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: activeTab === tab ? "var(--fg)" : "var(--fg-muted)",
                    borderBottom:
                      activeTab === tab
                        ? "2px solid var(--fg)"
                        : "2px solid transparent",
                    transition: "all 0.15s ease",
                  }}>
                  {tab === "login" ? "Sign in" : "Register"}
                </button>
              ))}
            </div>

            {/* Scrollable content */}
            <div style={{ flex: 1, overflowY: "auto", padding: "28px 24px" }}>
              <div
                style={{ display: "flex", flexDirection: "column", gap: 24 }}>
                {/* Error Alert */}
                {(activeTab === "login" ? loginError : registerError) && (
                  <div
                    style={{
                      borderRadius: 12,
                      border: "1px solid var(--color-red-200)",
                      background: "var(--color-red-50)",
                      padding: "12px 16px",
                      fontSize: 13,
                      color: "var(--color-red-600)",
                    }}>
                    {activeTab === "login" ? loginError : registerError}
                  </div>
                )}

                {/* Google sign-in */}
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full rounded-xl text-gray-700"
                    onClick={() => handleGoogleLogin()}
                    disabled={loginLoading || registerLoading}>
                    <GoogleIcon />
                    {loginLoading || registerLoading
                      ? "Please wait..."
                      : "Continue with Google"}
                  </Button>

                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ flex: 1, height: 1, background: "var(--line)" }} />
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      letterSpacing: "0.1em",
                      textTransform: "uppercase",
                      color: "var(--fg-muted)",
                    }}>
                    or
                  </span>
                  <div style={{ flex: 1, height: 1, background: "var(--line)" }} />
                </div>

                {activeTab === "login" ? (
                  <form
                    onSubmit={handleLoginSubmit}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 16,
                    }}>
                    <div>
                      <label htmlFor="login-email" className={labelClass}>
                        Email address
                      </label>
                      <input
                        id="login-email"
                        className={inputClass}
                        type="email"
                        required
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        autoComplete="email"
                        placeholder="you@example.com"
                      />
                    </div>
                    <div>
                      <label htmlFor="login-password" className={labelClass}>
                        Password
                      </label>
                      <div style={{ position: "relative" }}>
                        <input
                          id="login-password"
                          className={inputClass}
                          style={{ paddingRight: 44 }}
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={6}
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          autoComplete="current-password"
                          placeholder="••••••••"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          style={{
                            position: "absolute",
                            right: 14,
                            top: "50%",
                            transform: "translateY(-50%)",
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                            color: "var(--fg-muted)",
                            display: "flex",
                          }}>
                          {showPassword ? (
                            <EyeOff size={15} />
                          ) : (
                            <Eye size={15} />
                          )}
                        </button>
                      </div>
                    </div>
                    <Button
                      type="submit"
                      disabled={loginLoading}
                      className="w-full rounded-xl">
                      {loginLoading ? "Signing in…" : "Sign in"}
                    </Button>
                  </form>
                ) : (
                  <form
                    onSubmit={handleRegisterSubmit}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 16,
                    }}>
                    <div>
                      <label htmlFor="register-name" className={labelClass}>
                        Full name
                      </label>
                      <input
                        id="register-name"
                        className={inputClass}
                        type="text"
                        required
                        value={registerName}
                        onChange={(e) => setRegisterName(e.target.value)}
                        autoComplete="name"
                        placeholder="John Doe"
                      />
                    </div>
                    <div>
                      <label htmlFor="register-phone" className={labelClass}>
                        Phone{" "}
                        <span
                          style={{
                            color: "var(--fg-muted)",
                            fontWeight: 400,
                            textTransform: "none",
                            letterSpacing: 0,
                          }}>
                          (optional)
                        </span>
                      </label>
                      <input
                        id="register-phone"
                        className={inputClass}
                        type="tel"
                        value={registerPhone}
                        onChange={(e) => setRegisterPhone(e.target.value)}
                        autoComplete="tel"
                        placeholder="+880 1234 567890"
                      />
                    </div>
                    <div>
                      <label htmlFor="register-email" className={labelClass}>
                        Email address
                      </label>
                      <input
                        id="register-email"
                        className={inputClass}
                        type="email"
                        required
                        value={registerEmail}
                        onChange={(e) => setRegisterEmail(e.target.value)}
                        autoComplete="email"
                        placeholder="you@example.com"
                      />
                    </div>
                    <div>
                      <label htmlFor="register-password" className={labelClass}>
                        Password
                      </label>
                      <div style={{ position: "relative" }}>
                        <input
                          id="register-password"
                          className={inputClass}
                          style={{ paddingRight: 44 }}
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={6}
                          value={registerPassword}
                          onChange={(e) => setRegisterPassword(e.target.value)}
                          autoComplete="new-password"
                          placeholder="Min. 6 characters"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          style={{
                            position: "absolute",
                            right: 14,
                            top: "50%",
                            transform: "translateY(-50%)",
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                            color: "var(--fg-muted)",
                            display: "flex",
                          }}>
                          {showPassword ? (
                            <EyeOff size={15} />
                          ) : (
                            <Eye size={15} />
                          )}
                        </button>
                      </div>
                    </div>
                    <Button
                      type="submit"
                      disabled={registerLoading}
                      className="w-full rounded-xl">
                      {registerLoading ? "Creating account…" : "Create account"}
                    </Button>
                  </form>
                )}
              </div>
            </div>

            {/* Footer */}
            <div
              style={{
                padding: "16px 24px",
                borderTop: "1px solid var(--line)",
                flexShrink: 0,
                textAlign: "center",
              }}>
              <p style={{ margin: 0, fontSize: 12, color: "var(--fg-muted)" }}>
                {activeTab === "login"
                  ? "Don't have an account? "
                  : "Already have an account? "}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setActiveTab(activeTab === "login" ? "register" : "login")
                  }
                  className="h-auto rounded-md px-1 py-0 text-xs text-neutral-950">
                  {activeTab === "login" ? "Register" : "Sign in"}
                </Button>
              </p>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
