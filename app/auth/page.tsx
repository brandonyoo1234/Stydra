"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useState, Suspense } from "react";
import { supabase } from "@/lib/supabase";
import { NavLogo } from "@/components/NavLogo";

function AuthForm() {
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = searchParams.get("redirect");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState<"login" | "signup" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleAuth(action: "login" | "signup") {
    if (!email || !password) {
      setError("Please enter your email and password.");
      return;
    }
    setLoading(action);
    setError(null);
    setMessage(null);
    try {
      if (action === "login") {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        router.push(redirect ?? "/");
        return;
      }
      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({ email, password });
      if (signUpError) throw signUpError;
      if (signUpData.user && !signUpData.user.email_confirmed_at) {
        setMessage("Check your email to confirm your account.");
      } else {
        router.push("/onboarding");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(null);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
  }

  return (
    <div className="min-h-screen font-sans relative" style={{ background: "var(--bg)", color: "var(--text)" }}>
      {/* Theme-tinted backdrop glow, matches the landing hero */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px]" aria-hidden
        style={{ background: "radial-gradient(480px 320px at 50% 0%, color-mix(in srgb, var(--primary) 10%, transparent), transparent 70%)" }} />
      <nav className="relative mx-auto flex max-w-md items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight font-display">Stydra</span>
        </Link>
      </nav>

      <main className="relative mx-auto max-w-md px-6 pb-24">
        <h1 className="font-display text-3xl font-bold tracking-tight" style={{ color: "var(--text)" }}>
          Welcome back
        </h1>
        <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>
          Sign in or create an account to start studying.
        </p>

        <form className="mt-8 space-y-4" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="email" className="block text-sm font-medium mb-2" style={{ color: "var(--accent)" }}>
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="w-full rounded-2xl px-4 py-3 text-base outline-none transition-colors"
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
          </div>

         <div>
          <label htmlFor="password" className="block text-sm font-medium mb-2" style={{ color: "var(--accent)" }}>
            Password
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="••••••••"
              className="w-full rounded-2xl px-4 py-3 text-base outline-none transition-colors"
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-sm transition"
              style={{ color: "var(--muted)" }}>
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

          <div className="flex flex-col gap-3 pt-2 sm:flex-row">
            <button
              type="button"
              disabled={loading !== null}
              onClick={() => void handleAuth("login")}
              className="btn-glow flex-1 rounded-full px-6 py-3 text-sm font-medium disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: "var(--primary)", color: "var(--primary-dark)", fontWeight: 600 }}
            >
              {loading === "login" ? "Logging in..." : "Login"}
            </button>
            <button
              type="button"
              disabled={loading !== null}
              onClick={() => void handleAuth("signup")}
              className="flex-1 rounded-full px-6 py-3 text-sm font-medium transition disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ border: "1px solid var(--primary)", color: "var(--primary)", background: "transparent" }}
            >
              {loading === "signup" ? "Signing up..." : "Sign up"}
            </button>
          </div>

          <p className="pt-3 text-center text-xs leading-relaxed" style={{ color: "var(--muted)" }}>
            By signing up, you agree to our{" "}
            <Link href="/terms" className="underline transition hover:opacity-70" style={{ color: "var(--muted)" }}>
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="underline transition hover:opacity-70" style={{ color: "var(--muted)" }}>
              Privacy Policy
            </Link>
            .
          </p>
        </form>

        {error && (
          <p className="mt-6 rounded-2xl px-4 py-3 text-sm" style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))", color: "#F87171" }}>
            {error}
          </p>
        )}

        {message && (
          <p className="mt-6 rounded-2xl px-4 py-3 text-sm" style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--accent)" }}>
            {message}
          </p>
        )}
      </main>
    </div>
  );
}
export default function AuthPage() {
  return (
    <Suspense>
      <AuthForm />
    </Suspense>
  );
}
