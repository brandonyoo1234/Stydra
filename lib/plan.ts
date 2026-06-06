import Link from "next/link";

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

type Props = {
  feature: string;
  requiredPlan: "pro" | "max";
  description: string;
};

export default function UpgradeWall({ feature, requiredPlan, description }: Props) {
  const proLink = "https://stydra.lemonsqueezy.com/checkout/buy/8cc7d7d1-a62b-4882-9ef5-c354ed1a53ac";
  const maxLink = "https://stydra.lemonsqueezy.com/checkout/buy/d2baf7bb-636e-421c-85bc-7b2b77ba881e";

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-6">
      <div className="max-w-md w-full text-center">
        <div className="text-5xl mb-4">🔒</div>
        <h2 className="text-2xl font-semibold tracking-tight" style={{ color: S.text }}>
          {feature} is a {requiredPlan === "max" ? "Max" : "Pro"} feature
        </h2>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
          {description}
        </p>
        <div className="mt-8 rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
          <div className="space-y-3">
            {requiredPlan === "pro" && (
              <a href={proLink} target="_blank" rel="noopener noreferrer"
                className="block w-full rounded-full py-3 text-sm font-medium transition"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
                Upgrade to Pro — $7.99/mo
              </a>
            )}
            <a href={maxLink} target="_blank" rel="noopener noreferrer"
              className="block w-full rounded-full py-3 text-sm font-medium transition"
              style={{
                background: requiredPlan === "max" ? S.primary : "transparent",
                color: requiredPlan === "max" ? S.primaryDark : S.accent,
                border: requiredPlan === "max" ? "none" : `1px solid ${S.border}`,
                fontWeight: requiredPlan === "max" ? 700 : 400,
              }}>
              Upgrade to Max — $24.99/mo
            </a>
            <p className="text-xs" style={{ color: S.muted }}>
              Use code <span className="font-bold" style={{ color: S.primary }}>LAUNCH30</span> for 30% off
            </p>
          </div>
        </div>
        <Link href="/" className="mt-4 inline-block text-sm transition" style={{ color: S.muted }}>
          ← Back to home
        </Link>
      </div>
    </div>
  );
}