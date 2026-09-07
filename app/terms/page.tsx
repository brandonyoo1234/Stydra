import Link from "next/link";
import { NavLogo } from "@/components/NavLogo";
import { CopyEmail } from "@/components/CopyEmail";
import { BILLING_TERMS, FAIR_USE_SCOPE, PLAN_CONTRACT } from "@/lib/plan";
import { S } from "@/lib/theme-tokens";
import { shareMeta } from "@/lib/public-pages";

export const metadata = {
  // Bare title: the root layout appends " · Stydra" via its title template.
  title: "Terms of Service",
  description: "The terms that govern your use of Stydra, including plans, billing and acceptable use.",
  // See the note in app/privacy/page.tsx: with no `openGraph` of its own this
  // page inherited the root layout's, whose `og:url` was the homepage's.
  ...shareMeta({
    path: "/terms",
    title: "Terms of Service · Stydra",
    description: "The terms that govern your use of Stydra, including plans, billing and acceptable use.",
  }),
};

export default function TermsPage() {
  return (
    <div style={{ background: S.bg, color: S.text, minHeight: "100vh", fontFamily: "var(--font-geist-sans), -apple-system, sans-serif" }}>
      {/* Nav */}
      <nav style={{ borderBottom: `1px solid ${S.border}` }}>
        <div style={{ maxWidth: 800, margin: "0 auto", padding: "20px 24px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Link href="/" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none" }}>
            <NavLogo size={32} />
            <span style={{ fontSize: 18, fontWeight: 600, color: S.text }}>Stydra</span>
          </Link>
          <Link href="/" style={{ fontSize: 13, color: S.muted, textDecoration: "none" }}>← Back to home</Link>
        </div>
      </nav>

      {/* Content */}
      <main id="main" tabIndex={-1} style={{ maxWidth: 800, margin: "0 auto", padding: "56px 24px 96px" }}>
        <div style={{ marginBottom: 40 }}>
          <div style={{
            display: "inline-block",
            background: "color-mix(in srgb, var(--primary) 10%, transparent)",
            border: "1px solid color-mix(in srgb, var(--primary) 25%, transparent)",
            borderRadius: 99,
            padding: "4px 14px",
            fontSize: 12,
            color: "var(--primary)",
            marginBottom: 16,
            fontWeight: 500,
          }}>Legal</div>
          <h1 style={{ fontSize: 36, fontWeight: 700, color: S.text, marginBottom: 12, lineHeight: 1.2 }}>
            Terms of Service
          </h1>
          <p style={{ color: S.muted, fontSize: 14 }}>
            Last updated: <strong style={{ color: S.accent }}>July 28, 2026</strong>
          </p>
        </div>

        <div style={{ fontSize: 15, lineHeight: 1.8, color: S.prose }}>

          <Section title="1. Acceptance of Terms">
            <p>By accessing or using Stydra (&ldquo;the Service&rdquo;), you agree to be bound by these Terms of Service (&ldquo;Terms&rdquo;). If you do not agree to these Terms, do not use the Service.</p>
            <p>These Terms apply to all users worldwide, including users based in the Republic of Korea. Nothing in them limits the rights you have under mandatory consumer law where you live; for consumers in Korea that includes the Act on the Consumer Protection in Electronic Commerce (전자상거래 등에서의 소비자보호에 관한 법률) and other Korean consumer protection law, which apply whatever these Terms say.</p>
            <p>We reserve the right to update these Terms at any time. Continued use of the Service after changes constitutes acceptance of the new Terms. We will notify users of material changes by email or via an in-app notice.</p>
          </Section>

          <Section title="2. Description of Service">
            <p>Stydra is an AI-powered study platform that allows users to:</p>
            <ul>
              <li>Upload notes, PDFs, YouTube links, and images to generate study materials</li>
              <li>Create and study flashcard packs with spaced repetition</li>
              <li>Take AI-generated quizzes based on their content</li>
              <li>Chat with an AI tutor for personalised explanations</li>
              <li>Generate audio podcast summaries of their study content</li>
              <li>Solve problems by submitting photos</li>
            </ul>
            <p>The Service is powered by third-party AI models (Anthropic Claude). AI-generated content may contain inaccuracies. You are responsible for verifying any information before relying on it for exams, professional decisions, or other high-stakes purposes.</p>
          </Section>

          <Section title="3. Eligibility">
            <p>You must be at least 14 years of age to use the Service. If you are under 18, you represent that you have your parent or legal guardian&rsquo;s permission to use the Service and that they have read and agreed to these Terms on your behalf.</p>
            <p>By using the Service, you represent that all registration information you provide is truthful, accurate, and complete, and that you will maintain its accuracy.</p>
          </Section>

          <Section title="4. Accounts">
            <p>You must create an account to access the Service. You are responsible for:</p>
            <ul>
              <li>Keeping your password secure and confidential</li>
              <li>All activity that occurs under your account</li>
              <li>Notifying us immediately of any unauthorised use at <CopyEmail style={{ color: S.accent }} /></li>
            </ul>
            <p>You may not share your account with others or create multiple accounts to circumvent plan limits. We reserve the right to suspend or terminate accounts that violate these Terms.</p>
          </Section>

          <Section title="5. Subscriptions and Payments">
            <p>Stydra offers the following plans:</p>
            <div style={{ background: S.surface, border: `1px solid ${S.border}`, borderRadius: 16, padding: "20px 24px", margin: "16px 0" }}>
              {PLAN_CONTRACT.map((row, i) => (
                <PlanRow
                  key={row.plan}
                  name={row.name}
                  price={row.price}
                  features={row.features}
                  trial={row.trial}
                  last={i === PLAN_CONTRACT.length - 1}
                />
              ))}
            </div>
            <p><strong style={{ color: S.text }}>Fair use:</strong> Reasonable fair-use limits protect the Service from automated or abusive use. They apply to {FAIR_USE_SCOPE}, including any plan described above as unlimited, and they cover features beyond the allowances listed above. They are set well above normal study activity, and ordinary use will not reach them. If you do hit one, you will see a clear message and the limit resets at the start of the next month — contact us if you genuinely need more.</p>
            <p>Payments are processed securely by <strong style={{ color: S.accent }}>Lemon Squeezy</strong>. By subscribing, you agree to Lemon Squeezy&rsquo;s terms of service. Stydra does not store your payment card information.</p>
            <p><strong style={{ color: S.text }}>Billing:</strong> {BILLING_TERMS}</p>
            <p><strong style={{ color: S.text }}>Taxes:</strong> Applicable taxes are calculated and shown at checkout by our payment provider, Lemon Squeezy.</p>
            <p><strong style={{ color: S.text }}>Introductory pricing:</strong> Introductory discounts apply to the first payment only; renewals are charged at the listed price.</p>
            <p><strong style={{ color: S.text }}>Cancellation:</strong> You may cancel your subscription at any time. Cancellation takes effect at the end of the current billing period. You will continue to have access to paid features until the period ends.</p>
            <p><strong style={{ color: S.text }}>Refunds:</strong> We offer refunds within 7 days of initial purchase if you are not satisfied with the Service. To request a refund, contact us at <CopyEmail style={{ color: S.accent }} />. Refunds are not available for renewals after the initial billing period. Korean consumers may also have statutory cancellation rights under the Act on the Consumer Protection in Electronic Commerce.</p>
            <p><strong style={{ color: S.text }}>Price changes:</strong> We may change subscription prices with 30 days&rsquo; advance notice. Continued use after a price change constitutes acceptance of the new price.</p>
          </Section>

          <Section title="6. Free Plan Limits">
            <p>Free plan users are subject to usage limits as described in Section 5. We reserve the right to adjust free plan limits at any time with reasonable notice. Attempting to circumvent limits (e.g., creating multiple accounts) is a violation of these Terms and may result in account termination.</p>
          </Section>

          <Section title="7. Acceptable Use">
            <p>You agree not to use the Service to:</p>
            <ul>
              <li>Upload content that is illegal, harmful, defamatory, obscene, or infringes third-party intellectual property rights</li>
              <li>Attempt to reverse-engineer, decompile, or extract our AI models or proprietary systems</li>
              <li>Scrape, crawl, or otherwise systematically extract data from the Service</li>
              <li>Use the Service for academic dishonesty in violation of your institution&rsquo;s honour code — Stydra is a study aid, not a cheating tool</li>
              <li>Transmit malware, viruses, or other malicious code</li>
              <li>Impersonate any person or entity</li>
              <li>Use automated tools (bots, scripts) to access the Service in a way that places unreasonable load on our infrastructure</li>
            </ul>
            <p>We reserve the right to remove any content and suspend or terminate any account that we determine, in our sole discretion, violates these rules or is otherwise harmful.</p>
          </Section>

          <Section title="8. Your Content">
            <p><strong style={{ color: S.text }}>Ownership:</strong> You retain full ownership of any notes, files, images, and other content you upload to Stydra (&ldquo;Your Content&rdquo;).</p>
            <p><strong style={{ color: S.text }}>Licence to us:</strong> By uploading Your Content, you grant Stydra a limited, non-exclusive, worldwide, royalty-free licence to process, store, and display Your Content solely for the purpose of providing the Service to you. We do not sell or share your content with third parties for advertising purposes.</p>
            <p><strong style={{ color: S.text }}>Responsibility:</strong> You are solely responsible for ensuring that Your Content does not infringe any third-party rights (including copyright) and does not violate any applicable laws.</p>
            <p><strong style={{ color: S.text }}>Deletion:</strong> When you delete content or close your account, we will delete Your Content from our servers within 30 days, except where we are legally required to retain it.</p>
          </Section>

          <Section title="9. AI-Generated Content Disclaimer">
            <p>Stydra uses large language models to generate flashcards, quiz questions, explanations, podcast scripts, and tutoring responses. You acknowledge that:</p>
            <ul>
              <li>AI-generated content may contain errors, hallucinations, or outdated information</li>
              <li>AI output is not a substitute for professional advice (medical, legal, financial, etc.)</li>
              <li>You should verify important information from primary sources before relying on it</li>
              <li>Stydra is not responsible for decisions made based on AI-generated content</li>
            </ul>
          </Section>

          <Section title="10. Intellectual Property">
            <p><strong style={{ color: S.text }}>Stydra&rsquo;s IP:</strong> All software, designs, logos, trademarks, and proprietary technology that are part of the Service are owned by Stydra or its licensors. You may not copy, modify, or redistribute any part of the Service without our written permission.</p>
            <p><strong style={{ color: S.text }}>Feedback:</strong> If you submit feedback or suggestions about the Service, you grant us the right to use that feedback without restriction or compensation to you.</p>
          </Section>

          <Section title="11. Third-Party Services">
            <p>The Service integrates with third-party services including:</p>
            <ul>
              <li><strong style={{ color: S.accent }}>Anthropic</strong> — AI model provider (claude.ai/legal)</li>
              <li><strong style={{ color: S.accent }}>Supabase</strong> — Database and authentication (supabase.com/terms)</li>
              <li><strong style={{ color: S.accent }}>Lemon Squeezy</strong> — Payment processing (lemonsqueezy.com/terms)</li>
              <li><strong style={{ color: S.accent }}>Vercel</strong> — Hosting infrastructure (vercel.com/legal/terms)</li>
              <li><strong style={{ color: S.accent }}>Supadata</strong> — YouTube transcript retrieval, used only when you import a video (supadata.ai/terms)</li>
              <li><strong style={{ color: S.accent }}>Resend</strong> — Sending study reminder emails, used only if you turn them on (resend.com/legal/terms-of-service)</li>
            </ul>
            <p>Text-to-speech is not in this list on purpose: the podcast recap, the tutor&rsquo;s spoken replies and the voice tutor all use the speech engine already built into your browser, so no audio and no text from those features leaves your device.</p>
            <p>Your use of these third-party services is subject to their respective terms. We are not responsible for the practices of these third parties.</p>
          </Section>

          <Section title="12. Privacy">
            <p>Your use of the Service is also governed by our <Link href="/privacy" style={{ color: "var(--primary)", textDecoration: "underline" }}>Privacy Policy</Link>, which is incorporated into these Terms by reference. By using the Service, you consent to the collection and use of your information as described in the Privacy Policy.</p>
          </Section>

          <Section title="13. Disclaimers">
            <p>THE SERVICE IS PROVIDED &ldquo;AS IS&rdquo; AND &ldquo;AS AVAILABLE&rdquo; WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT.</p>
            <p>We do not warrant that the Service will be uninterrupted, error-free, or free of viruses or harmful components. We do not guarantee that AI-generated study content is accurate, complete, or suitable for any particular exam or curriculum.</p>
          </Section>

          <Section title="14. Limitation of Liability">
            <p>TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, STYDRA AND ITS FOUNDERS, EMPLOYEES, AND LICENSORS SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES, INCLUDING LOSS OF PROFITS, DATA, OR GOODWILL, ARISING OUT OF OR IN CONNECTION WITH YOUR USE OF OR INABILITY TO USE THE SERVICE.</p>
            <p>IN NO EVENT SHALL OUR TOTAL LIABILITY TO YOU EXCEED THE GREATER OF (A) THE AMOUNT YOU PAID TO STYDRA IN THE 12 MONTHS PRECEDING THE CLAIM, OR (B) USD $10.</p>
            <p>Some jurisdictions do not allow the exclusion or limitation of certain damages, so the above limitations may not apply to you in full.</p>
          </Section>

          <Section title="15. Indemnification">
            <p>You agree to indemnify and hold harmless Stydra and its founders, employees, and licensors from any claims, damages, costs, and expenses (including reasonable legal fees) arising from: (a) your use of the Service; (b) Your Content; (c) your violation of these Terms; or (d) your violation of any third-party rights.</p>
          </Section>

          <Section title="16. Termination">
            <p><strong style={{ color: S.text }}>By you:</strong> You may stop using the Service and close your account at any time by contacting us at <CopyEmail style={{ color: S.accent }} />, or from the Danger Zone in Settings. <strong style={{ color: S.text }}>Closing your account does not cancel a paid subscription.</strong> Cancel the subscription first — <strong style={{ color: S.text }}>Manage billing</strong> in Settings opens Lemon Squeezy&rsquo;s cancellation page for it — or email us and we will cancel it for you. Closing the account removes the stored link to that page, so a subscription still running afterwards has to be cancelled through us or through Lemon Squeezy directly, and until it is cancelled it keeps billing.</p>
            <p><strong style={{ color: S.text }}>By us:</strong> We may suspend or terminate your account immediately and without notice if you violate these Terms, engage in fraudulent activity, or if we discontinue the Service. Upon termination, your right to use the Service ceases immediately.</p>
            <p>Sections 5 (amounts already due, and the refund window), 8 (Your Content — deletion provisions), 9, 10, 13, 14, 15, and 17 survive termination.</p>
          </Section>

          <Section title="17. Governing Law and Disputes">
            <p>These Terms are governed by the laws of the Republic of Korea, without regard to its conflict of law provisions. Korean consumers have rights under Korean consumer protection laws that these Terms do not override.</p>
            <p>For users outside Korea, we will make reasonable efforts to resolve disputes informally first. Contact us at <CopyEmail style={{ color: S.accent }} /> and we will try to resolve the issue within 30 days.</p>
            <p>If informal resolution fails, disputes shall be submitted to the competent courts of Seoul, Republic of Korea, except where mandatory local law requires otherwise.</p>
          </Section>

          <Section title="18. Severability">
            <p>If any provision of these Terms is found to be unenforceable or invalid, that provision will be limited or eliminated to the minimum extent necessary so that the remainder of the Terms remain in full force and effect.</p>
          </Section>

          <Section title="19. Entire Agreement">
            <p>These Terms, together with our <Link href="/privacy" style={{ color: "var(--primary)", textDecoration: "underline" }}>Privacy Policy</Link>, constitute the entire agreement between you and Stydra regarding the Service and supersede all prior agreements.</p>
          </Section>

          <Section title="20. Contact">
            <p>For questions about these Terms, please contact us:</p>
            <div style={{ background: S.surface, border: `1px solid ${S.border}`, borderRadius: 12, padding: "16px 20px", marginTop: 12 }}>
              <p style={{ margin: 0, color: S.text }}><strong>Stydra</strong></p>
              <CopyEmail style={{ display: "block", margin: "4px 0 0", color: S.accent }} />
              <p style={{ margin: "4px 0 0", color: S.muted }}>Seoul, Republic of Korea</p>
            </div>
            <p style={{ marginTop: 12 }}>Stydra is operated by an individual based in Seoul, Republic of Korea, rather than by a company, and &ldquo;Stydra&rdquo; is the name of the service rather than of a registered business. Email is the only contact channel and it reaches that person directly. All payments are taken and invoiced by Lemon Squeezy, as described in Section 5; Stydra never receives or stores your card details.</p>
          </Section>

        </div>

        {/* Footer links */}
        <div style={{ marginTop: 64, paddingTop: 32, borderTop: `1px solid ${S.border}`, display: "flex", gap: 24, flexWrap: "wrap" }}>
          <Link href="/privacy" style={{ fontSize: 13, color: S.muted, textDecoration: "none" }}>Privacy Policy</Link>
          <Link href="/" style={{ fontSize: 13, color: S.muted, textDecoration: "none" }}>Back to Stydra</Link>
        </div>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginBottom: 40 }}>
      <h2 style={{ fontSize: 18, fontWeight: 600, color: S.text, marginBottom: 12, paddingBottom: 8, borderBottom: `1px solid ${S.border}` }}>
        {title}
      </h2>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {children}
      </div>
    </section>
  );
}

function PlanRow({ name, price, features, trial, last = false }: { name: string; price: string; features: string; trial: string; last?: boolean }) {
  return (
    <div style={{
      display: "flex",
      alignItems: "flex-start",
      gap: 16,
      paddingBottom: last ? 0 : 14,
      marginBottom: last ? 0 : 14,
      borderBottom: last ? "none" : `1px solid ${S.border}`,
    }}>
      <div style={{ minWidth: 56 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--primary)", background: "color-mix(in srgb, var(--primary) 10%, transparent)", padding: "2px 8px", borderRadius: 99 }}>{name}</span>
      </div>
      <div>
        <p style={{ margin: 0, color: S.text, fontWeight: 600, fontSize: 14 }}>
          {price}
          {/* Only when the plan is sold on one: an empty string here is "we do
              not offer a trial on this plan", not "we forgot to say". */}
          {trial && <span style={{ fontWeight: 500, fontSize: 13, color: "var(--primary)" }}> · {trial}</span>}
        </p>
        <p style={{ margin: "2px 0 0", color: S.muted, fontSize: 13 }}>{features}</p>
      </div>
    </div>
  );
}
