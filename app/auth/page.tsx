"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function AuthPage() {
  const router = useRouter();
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
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) throw signInError;
        router.push("/upload");
        return;
      }

      const { error: signUpError } = await supabase.auth.signUp({
        email,
        password,
      });
      if (signUpError) throw signUpError;
      setMessage("Check your email to confirm your account.");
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
    <div className="min-h-full bg-white font-sans text-zinc-900">
      <nav className="mx-auto flex max-w-md items-center justify-between px-6 py-6">
        <Link
          href="/"
          className="text-xl font-semibold tracking-tight transition-colors hover:text-violet-600"
        >
          Memora
        </Link>
      </nav>

      <main className="mx-auto max-w-md px-6 pb-24">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-900">
          Welcome back
        </h1>
        <p className="mt-2 text-sm text-zinc-500">
          Sign in or create an account to start studying.
        </p>

        <form className="mt-8 space-y-4" onSubmit={handleSubmit}>
          <div>
            <label
              htmlFor="email"
              className="block text-sm font-medium text-zinc-700"
            >
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="mt-2 w-full rounded-2xl border border-zinc-200 bg-zinc-50/50 px-4 py-3 text-base text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-violet-300 focus:bg-white focus:ring-2 focus:ring-violet-100"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium text-zinc-700"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoComplete="current-password"
              placeholder="••••••••"
              className="mt-2 w-full rounded-2xl border border-zinc-200 bg-zinc-50/50 px-4 py-3 text-base text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-violet-300 focus:bg-white focus:ring-2 focus:ring-violet-100"
            />
          </div>

          <div className="flex flex-col gap-3 pt-2 sm:flex-row">
            <button
              type="button"
              disabled={loading !== null}
              onClick={() => void handleAuth("login")}
              className="flex-1 rounded-full bg-violet-600 px-6 py-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading === "login" ? "Logging in..." : "Login"}
            </button>
            <button
              type="button"
              disabled={loading !== null}
              onClick={() => void handleAuth("signup")}
              className="flex-1 rounded-full border border-violet-200 bg-violet-50 px-6 py-3 text-sm font-medium text-violet-700 transition-colors hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading === "signup" ? "Signing up..." : "Sign up"}
            </button>
          </div>
        </form>

        {error && (
          <p className="mt-6 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
            {error}
          </p>
        )}

        {message && (
          <p className="mt-6 rounded-2xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm text-violet-700">
            {message}
          </p>
        )}
      </main>
    </div>
  );
}
