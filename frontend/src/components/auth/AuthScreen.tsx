"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  Film,
  Lock,
  Loader2,
  Mail,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  Zap,
} from "lucide-react";
import { useAuth } from "@frontend/components/auth/AuthProvider";
import { useTheme } from "@frontend/components/layout/ThemeProvider";
import { useToast } from "@frontend/components/layout/ToastProvider";

type AuthMode = "login" | "register";

function evaluatePasswordStrength(pw: string): {
  score: number;
  label: string;
  barColor: string;
  checks: { len: boolean; mix: boolean; numOrSym: boolean };
} {
  const len = pw.length >= 8;
  const mix = /[a-z]/.test(pw) && /[A-Z]/.test(pw);
  const numOrSym = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pw);
  const longBonus = pw.length >= 12;
  const score = [len, mix, numOrSym, longBonus].filter(Boolean).length;

  if (!pw) {
    return {
      score: 0,
      label: "",
      barColor: "bg-zinc-600",
      checks: { len, mix, numOrSym },
    };
  }
  if (score <= 1) {
    return {
      score: 1,
      label: "Weak",
      barColor: "bg-rose-500",
      checks: { len, mix, numOrSym },
    };
  }
  if (score === 2) {
    return {
      score: 2,
      label: "Fair",
      barColor: "bg-amber-500",
      checks: { len, mix, numOrSym },
    };
  }
  if (score === 3) {
    return {
      score: 3,
      label: "Good",
      barColor: "bg-sky-500",
      checks: { len, mix, numOrSym },
    };
  }
  return {
    score: 4,
    label: "Strong",
    barColor: "bg-emerald-500",
    checks: { len, mix, numOrSym },
  };
}

export function AuthLoadingScreen({
  message = "Verifying secure workspace session...",
}: {
  message?: string;
}) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[var(--bg-canvas)] px-4 text-[var(--text-primary)]">
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_65%_50%_at_50%_20%,rgba(99,102,241,0.18),transparent)]"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.25 }}
        className="relative z-10 flex w-full max-w-sm flex-col items-center rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 p-8 text-center shadow-2xl backdrop-blur-2xl"
      >
        <div className="relative mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
          <Zap className="h-7 w-7" />
          <span className="absolute -inset-1.5 animate-ping rounded-2xl border border-indigo-400/35" />
        </div>
        <h1 className="font-display text-lg font-bold tracking-tight">
          PulseCraft AI
        </h1>
        <p className="mt-1.5 text-xs text-[var(--text-muted)]">{message}</p>

        <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <motion.div
            initial={{ x: "-100%" }}
            animate={{ x: "100%" }}
            transition={{ repeat: Infinity, duration: 1.25, ease: "easeInOut" }}
            className="h-full w-1/2 rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-cyan-400"
          />
        </div>
      </motion.div>
    </div>
  );
}

export function AuthScreen() {
  const { hasUsers, dbConfigured, login, register } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();

  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (hasUsers === false) {
      setMode("register");
    }
  }, [hasUsers]);

  const strength = useMemo(
    () => evaluatePasswordStrength(password),
    [password]
  );

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }
    if (!password) {
      setErrorMsg("Please enter your password.");
      return;
    }

    if (mode === "register") {
      if (name.trim().length < 2) {
        setErrorMsg("Please enter your full name (at least 2 characters).");
        return;
      }
      if (password.length < 8) {
        setErrorMsg("Password must be at least 8 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg("Passwords do not match.");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(cleanEmail, password);
        toast({
          title: "Welcome back to PulseCraft AI",
          description: "Secure session verified.",
          kind: "success",
        });
      } else {
        await register(name.trim(), cleanEmail, password);
        toast({
          title: "Workspace Account Created",
          description: "Your dashboard and AI studio are unlocked.",
          kind: "success",
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Authentication failed.";
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] lg:flex-row">
      {/* Ambient Background Glow */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_75%_55%_at_25%_15%,rgba(99,102,241,0.16),transparent),radial-gradient(ellipse_60%_50%_at_80%_85%,rgba(139,92,246,0.12),transparent)]"
      />

      {/* Theme Toggle Corner Button */}
      <button
        type="button"
        onClick={toggleTheme}
        aria-label="Toggle color theme"
        className="fixed right-4 top-4 z-30 flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 text-[var(--text-secondary)] shadow-sm backdrop-blur-xl transition hover:border-indigo-500/40 hover:text-[var(--text-primary)]"
      >
        {theme === "dark" ? (
          <Sun className="h-4 w-4 text-amber-400" />
        ) : (
          <Moon className="h-4 w-4 text-indigo-500" />
        )}
      </button>

      {/* Left Product Showcase Panel (Desktop) */}
      <section className="relative z-10 hidden flex-col justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/45 p-10 backdrop-blur-xl lg:flex lg:w-[48%] xl:p-14">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/25">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <span className="block font-display text-base font-bold tracking-tight">
              PulseCraft AI
            </span>
            <span className="block text-xs text-[var(--text-muted)]">
              Autonomous Content &amp; 9:16 Reels Platform
            </span>
          </div>
        </div>

        <div className="my-auto max-w-lg space-y-7 py-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-1 text-xs font-semibold text-indigo-500 dark:text-indigo-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Protected Workspace Access
          </div>

          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight xl:text-4xl">
            Write human posts, render pro Hindi &amp; English Reels, and automate growth.
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            Sign in to unlock your AI Content Studio, multi-source Automation Agent, 5-scene FFmpeg video generator, Analytics, and Facebook Page scheduler.
          </p>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {[
              {
                icon: Sparkles,
                title: "Human Copy Engine",
                desc: "Anti-slop Hindi & English hooks built for Facebook dwell time.",
              },
              {
                icon: Film,
                title: "9:16 FFmpeg Reels",
                desc: "5 synced scenes, neural voiceover & dynamic typing captions.",
              },
              {
                icon: Bot,
                title: "24/7 Auto-Pilot",
                desc: "Scans YouTube, RSS, Bluesky & Reddit with zero duplicates.",
              },
              {
                icon: ShieldCheck,
                title: "Server-Grade Security",
                desc: "Salted scrypt passwords, HMAC-SHA256 tokens & API route locks.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/75 p-4"
                >
                  <Icon className="mb-2 h-4 w-4 text-indigo-400" />
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {item.title}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          All Studio, Automation Agent, Vault, Analytics &amp; API endpoints stay locked until verified authentication.
        </p>
      </section>

      {/* Right Login / Sign-Up Card */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6">
        <div className="mb-6 flex items-center gap-2.5 lg:hidden">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/25">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <span className="block font-display text-base font-bold leading-tight">
              PulseCraft AI
            </span>
            <span className="block text-[11px] text-[var(--text-muted)]">
              Protected Workspace
            </span>
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28 }}
          className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 p-6 shadow-2xl backdrop-blur-2xl sm:p-8"
        >
          {/* Mode Tabs */}
          <div className="relative mb-6 grid grid-cols-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-1">
            {(
              [
                { id: "login", label: "Sign In" },
                { id: "register", label: "Create Account" },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => switchMode(tab.id)}
                  className={`relative z-10 min-h-[42px] rounded-xl text-xs font-semibold transition ${
                    active
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="auth-mode-pill"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 -z-10 rounded-xl bg-[var(--bg-surface)] shadow-sm ring-1 ring-[var(--border-subtle)]"
                    />
                  ) : null}
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="mb-5">
            <h2 className="font-display text-xl font-bold tracking-tight">
              {mode === "login"
                ? "Sign in to your workspace"
                : hasUsers === false
                  ? "Create your Admin account"
                  : "Create a workspace account"}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {mode === "login"
                ? "Enter your registered credentials to access Studio & Automation."
                : "Your password is salted and hashed with scrypt on the backend."}
            </p>
          </div>

          {!dbConfigured ? (
            <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-500">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Backend reported <code>MONGODB_URI</code> is missing. Configure MongoDB Atlas in <code>backend/.env</code> to enable accounts.
              </span>
            </div>
          ) : null}

          {hasUsers === false && mode === "register" ? (
            <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-400">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Fresh workspace detected — the first registered account automatically receives Workspace Admin access.
              </span>
            </div>
          ) : null}

          {errorMsg ? (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-400"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" ? (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Full Name
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alok Kumar"
                    className="min-h-[46px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 pl-10 pr-3.5 text-sm text-[var(--text-primary)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>
            ) : null}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="min-h-[46px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 pl-10 pr-3.5 text-sm text-[var(--text-primary)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === "login" ? "Enter your password" : "Min. 8 characters"
                  }
                  className="min-h-[46px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 pl-10 pr-11 text-sm text-[var(--text-primary)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>

              {mode === "register" && password.length > 0 ? (
                <div className="mt-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">
                      Password strength
                    </span>
                    <span className="font-semibold text-[var(--text-secondary)]">
                      {strength.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((idx) => (
                      <div
                        key={idx}
                        className={`h-1.5 rounded-full transition-colors ${
                          strength.score >= idx
                            ? strength.barColor
                            : "bg-[var(--bg-subtle)]"
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-3 pt-0.5 text-[10px] text-[var(--text-muted)]">
                    <span
                      className={`inline-flex items-center gap-1 ${
                        strength.checks.len ? "text-emerald-400" : ""
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" /> 8+ chars
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        strength.checks.mix ? "text-emerald-400" : ""
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" /> Upper &amp; lower
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        strength.checks.numOrSym ? "text-emerald-400" : ""
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" /> Number/symbol
                    </span>
                  </div>
                </div>
              ) : null}
            </div>

            {mode === "register" ? (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="min-h-[46px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 pl-10 pr-3.5 text-sm text-[var(--text-primary)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {mode === "login"
                    ? "Verifying credentials..."
                    : "Creating account..."}
                </>
              ) : (
                <>
                  {mode === "login" ? "Sign In Securely" : "Create Account & Enter"}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          <p className="mt-5 text-center text-[11px] text-[var(--text-muted)]">
            {mode === "login"
              ? "Need a new workspace account? "
              : "Already have an account? "}
            <button
              type="button"
              onClick={() =>
                switchMode(mode === "login" ? "register" : "login")
              }
              className="font-semibold text-indigo-400 hover:underline"
            >
              {mode === "login" ? "Create Account" : "Sign In"}
            </button>
          </p>
        </motion.div>
      </main>
    </div>
  );
}
