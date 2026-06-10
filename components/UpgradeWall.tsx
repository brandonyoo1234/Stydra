"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import {
  CHECKOUT_PRO,
  CHECKOUT_MAX,
  MANAGE_SUBSCRIPTION,
  checkoutWithUser,
} from "@/lib/checkout";

type Props = {
  feature: string;
  requiredPlan: "pro" | "max";
  description: string;
  /** The viewer's current plan — lets a Pro user switch (prorated) instead of double-buying. */
  currentPlan?: "free" | "pro" | "max";
};

export default function UpgradeWall({ feature, requiredPlan, description, currentPlan = "free" }: Props) {
  const [proLink, setProLink] = useState(CHECKOUT_PRO);
  const [maxLink, setMaxLink] = useState(CHECKOUT_MAX);

  // Attach the signed-in user to the checkout so the webhook can update
  // their plan automatically after payment.
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const user = session?.user;
      if (user) {
        setProLink(checkoutWithUser(CHECKOUT_PRO, user.id, user.email));
        setMaxLink(checkoutWithUser(CHECKOUT_MAX, user.id, user.email));
      }
    });
  }, []);

  const isProUpgradingToMax = requiredPlan === "max" && currentPlan === "pro";

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-6">
      <div className="max-w-md w-full text-center">
        <div className="text-5xl mb-4">🔒</div>
        <h2 className="text-2xl font-semibold tracking-tight" style={{ color: S.text }}>
          {feature} is a {requiredPlan === "max" ? "Max" : "Pro"} feature
        </h2>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>{description}</p>
        <div className="mt-8 rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
          {isProUpgradingToMax ? (
            <div className="space-y-3">
              <a href={MANAGE_SUBSCRIPTION} target="_blank" rel="noopener noreferrer"
                className="block w-full rounded-full py-3 text-sm transition"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                Switch to Max — prorated
              </a>
              <p className="text-xs leading-relaxed" style={{ color: S.muted }}>
                You&rsquo;re on Pro, so don&rsquo;t buy a second subscription — open your customer portal,
                choose &ldquo;Change plan&rdquo; and pick Max. The unused part of your Pro month is
                credited automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {requiredPlan === "pro" && (
                <a href={proLink} target="_blank" rel="noopener noreferrer"
                  className="block w-full rounded-full py-3 text-sm transition"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  Upgrade to Pro — $7.99/mo
                </a>
              )}
              <a href={maxLink} target="_blank" rel="noopener noreferrer"
                className="block w-full rounded-full py-3 text-sm transition"
                style={{
                  background: requiredPlan === "max" ? S.primary : "transparent",
                  color: requiredPlan === "max" ? S.primaryDark : S.accent,
                  border: requiredPlan === "max" ? "none" : `1px solid ${S.border}`,
                  fontWeight: requiredPlan === "max" ? 600 : 400,
                }}>
                Upgrade to Max — $24.99/mo
              </a>
              <p className="text-xs" style={{ color: S.muted }}>
                Use code <span className="font-bold" style={{ color: S.primary }}>LAUNCH30</span> for 30% off
              </p>
            </div>
          )}
        </div>
        <Link href="/" className="mt-4 inline-block text-sm" style={{ color: S.muted }}>Back to home</Link>
      </div>
    </div>
  );
}
