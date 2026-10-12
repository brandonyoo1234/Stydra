import Link from "next/link";
import { NavLogo } from "@/components/NavLogo";
import { CopyEmail } from "@/components/CopyEmail";
import { BILLING_TERMS, FAIR_USE_SCOPE, FIRST_PACK_TERMS, PLAN_CONTRACT, stateYearlyBilling } from "@/lib/plan";
import { YEARLY_AVAILABLE } from "@/lib/checkout";
import { S } from "@/lib/theme-tokens";
import { shareMeta } from "@/lib/public-pages";
import { TERMS_UPDATED, longDate } from "@/lib/legal-dates";

/**
 * The yearly plan, stated only where it is sold: lib/checkout.ts decides
 * whether a year is on sale, lib/plan.ts writes the sentence and its price.
 * Empty on a deploy with no yearly variant.
 */
const YEARLY_BILLING_TERMS: string = stateYearlyBilling(YEARLY_AVAILABLE);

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

/**
 * The reading column, in one number because the nav and the document have to
 * share a left edge.
 *
 * It was 800, and the paragraphs inside it were capped at 72ch on top of that.
 * Both were wrong in the same way: a `ch` is the width of a zero, and Geist
 * sets a zero at 9.94px here against an average letter of 6.46px, so 72ch is
 * 716px of line and 111 characters on it — against the 65 to 75 a reader can
 * return from without losing the row. Measured in a headless 1440px viewport
 * with canvas measureText over this page's own sentences, not estimated.
 *
 * 512 minus the 24px either side is 464px, which is 69 characters. The cap
 * inside `Section` is gone with it: two ways to set one measure is how the
 * two ended up disagreeing. app/privacy/page.tsx is the same column.
 */
const COLUMN = 512;

export default function TermsPage() {
  return (
    <div style={{ background: S.bg, color: S.text, minHeight: "100vh", fontFamily: "var(--font-geist-sans), -apple-system, sans-serif" }}>
      {/* The same nav as app/privacy/page.tsx, down to the logo size and the
          shape of the link, because these two are one document in two files
          and a reader who opens both should not find two different headers.
          What it had instead: a 32px logo against that page's 36, an 18px
          wordmark against that page's 20, and a full-viewport rule under it —
          1440px of border on a page where every other rule is the 464px of
          the column, which made the one horizontal line that is not part of
          the document the widest thing on it. */}
      <nav>
        <div style={{ maxWidth: COLUMN, margin: "0 auto", padding: "24px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Link href="/" className="relative tap flex min-w-0 items-center gap-2" style={{ textDecoration: "none" }}>
            <NavLogo size={36} />
            <span className="truncate text-xl font-semibold tracking-tight" style={{ color: S.text }}>Stydra</span>
          </Link>
          {/* The typed arrow in front of this is gone and nothing has taken
              its place. An <Icon> would have been the obvious replacement, and
              it is the wrong thing here: tests/contract-limits.test.ts reads
              this file for any `name="…"`, `price="…"` or `features="…"`
              typed into it, because a plan term written by hand on this page
              is a term no table in lib/plan.ts can ever correct. That guard is
              worth more than an arrow, and the label already says where the
              link goes.

              The pill around it is not decoration either. This was 13px of
              muted text in a corner — the same size, weight and colour as the
              "Last updated" line below it, which is not a control — so the one
              way off this page read as a caption. btn-ghost is the app's own
              quiet button and is what the same link wears on /privacy. */}
          <Link href="/" className="btn-ghost inline-flex items-center px-4 py-2 text-sm no-underline">
            Back to home
          </Link>
        </div>
      </nav>

      {/* Content */}
      <main id="main" tabIndex={-1} style={{ maxWidth: COLUMN, margin: "0 auto", padding: "24px 24px 96px" }}>
        <div style={{ marginBottom: 40 }}>
          {/* A tinted pill reading "Legal", in the shape this app uses for a
              plan status, sitting above a heading that reads "Terms of
              Service". It named the category of the page the reader had
              already chosen to open. The heading was never ambiguous, and the
              pill was the only decoration on the page. */}
          <h1 className="font-display" style={{ fontSize: 32, fontWeight: 700, color: S.text, marginBottom: 12, lineHeight: 1.2, textWrap: "balance" }}>
            Terms of Service
          </h1>
          <p style={{ color: S.muted, fontSize: 14, fontWeight: 600 }}>
            Last updated: {longDate(TERMS_UPDATED)}
          </p>
        </div>

        <div style={{ fontSize: 15, lineHeight: 1.7, color: S.prose }}>

          <Section title="1. Acceptance of Terms">
            <p>By accessing or using Stydra (&ldquo;the Service&rdquo;), you agree to be bound by these Terms of Service (&ldquo;Terms&rdquo;). If you do not agree to these Terms, do not use the Service.</p>
            <p>These Terms apply to all users worldwide, including users based in the Republic of Korea. Nothing in them limits the rights you have under mandatory consumer law where you live; for consumers in Korea that includes the Act on the Consumer Protection in Electronic Commerce (전자상거래 등에서의 소비자보호에 관한 법률) and other Korean consumer protection law, which apply whatever these Terms say.</p>
            <p>We reserve the right to update these Terms at any time. Continued use of the Service after changes constitutes acceptance of the new Terms. We will notify users of material changes by email or via an in-app notice.</p>
          </Section>

          <Section title="2. Description of Service">
            <p>Stydra is an AI-powered study platform that allows users to:</p>
            <ul style={{ listStyle: "disc", paddingLeft: 22, margin: "2px 0" }}>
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
            <ul style={{ listStyle: "disc", paddingLeft: 22, margin: "2px 0" }}>
              <li>Keeping your password secure and confidential</li>
              <li>All activity that occurs under your account</li>
              <li>Notifying us immediately of any unauthorised use at <CopyEmail style={{ color: S.accent }} /></li>
            </ul>
            <p>You may not share your account with others or create multiple accounts to circumvent plan limits. We reserve the right to suspend or terminate accounts that violate these Terms.</p>
          </Section>

          <Section title="5. Subscriptions and payments">
            <p>Stydra offers the following plans:</p>
            <div style={{ background: S.surface, border: `1px solid ${S.border}`, borderRadius: "var(--r-panel)", padding: "20px 24px", margin: "16px 0" }}>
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
            <p><strong style={{ color: S.text }}>First pack:</strong> {FIRST_PACK_TERMS}</p>
            <p id="fair-use"><strong style={{ color: S.text }}>Fair use:</strong> Reasonable fair-use limits protect the Service from automated or abusive use. They apply to {FAIR_USE_SCOPE}, including any plan described above as unlimited, and they cover features beyond the allowances listed above. They are set well above normal study activity, and ordinary use will not reach them. If you do hit one, you will see a clear message and the limit resets at the start of the next month — contact us if you genuinely need more.</p>
            <p>Payments are processed securely by <strong style={{ color: S.accent }}>Lemon Squeezy</strong>. By subscribing, you agree to Lemon Squeezy&rsquo;s terms of service. Stydra does not store your payment card information.</p>
            {/* Two whole paragraphs rather than one with an optional tail: with
                no yearly variant on sale the tree is the one it always was, so
                the prerendered page and its payload are the same bytes. */}
            {YEARLY_BILLING_TERMS
              ? <p><strong style={{ color: S.text }}>Billing:</strong> {BILLING_TERMS} {YEARLY_BILLING_TERMS}</p>
              : <p><strong style={{ color: S.text }}>Billing:</strong> {BILLING_TERMS}</p>}
            <p><strong style={{ color: S.text }}>Taxes:</strong> Applicable taxes are calculated and shown at checkout by our payment provider, Lemon Squeezy.</p>
            <p><strong style={{ color: S.text }}>Introductory pricing:</strong> Introductory discounts apply to the first payment only; renewals are charged at the listed price.</p>
            <p><strong style={{ color: S.text }}>Cancellation:</strong> You may cancel your subscription at any time. Cancellation takes effect at the end of the current billing period. You will continue to have access to paid features until the period ends.</p>
            <p><strong style={{ color: S.text }}>Refunds:</strong> We offer refunds within 7 days of initial purchase if you are not satisfied with the Service. To request a refund, contact us at <CopyEmail style={{ color: S.accent }} />. Refunds are not available for renewals after the initial billing period. Korean consumers may also have statutory cancellation rights under the Act on the Consumer Protection in Electronic Commerce.</p>
            <p><strong style={{ color: S.text }}>Price changes:</strong> We may change subscription prices with 30 days&rsquo; advance notice. Continued use after a price change constitutes acceptance of the new price.</p>
          </Section>

          <Section title="6. Free plan limits">
            <p>Free plan users are subject to usage limits as described in Section 5. We reserve the right to adjust free plan limits at any time with reasonable notice. Attempting to circumvent limits (e.g., creating multiple accounts) is a violation of these Terms and may result in account termination.</p>
          </Section>

          <Section title="7. Acceptable use">
            <p>You agree not to use the Service to:</p>
            <ul style={{ listStyle: "disc", paddingLeft: 22, margin: "2px 0" }}>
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

          <Section title="8. Your content">
            <p><strong style={{ color: S.text }}>Ownership:</strong> You retain full ownership of any notes, files, images, and other content you upload to Stydra (&ldquo;Your Content&rdquo;).</p>
            <p><strong style={{ color: S.text }}>Licence to us:</strong> By uploading Your Content, you grant Stydra a limited, non-exclusive, worldwide, royalty-free licence to process, store, and display Your Content solely for the purpose of providing the Service to you. We do not sell or share your content with third parties for advertising purposes.</p>
            <p><strong style={{ color: S.text }}>Responsibility:</strong> You are solely responsible for ensuring that Your Content does not infringe any third-party rights (including copyright) and does not violate any applicable laws.</p>
            <p><strong style={{ color: S.text }}>Deletion:</strong> When you delete content or close your account, we will delete Your Content from our servers within 30 days, except where we are legally required to retain it.</p>
          </Section>

          <Section title="9. AI-generated content disclaimer">
            <p>Stydra uses large language models to generate flashcards, quiz questions, explanations, podcast scripts, and tutoring responses. You acknowledge that:</p>
            <ul style={{ listStyle: "disc", paddingLeft: 22, margin: "2px 0" }}>
              <li>AI-generated content may contain errors, hallucinations, or outdated information</li>
              <li>AI output is not a substitute for professional advice (medical, legal, financial, etc.)</li>
              <li>You should verify important information from primary sources before relying on it</li>
              <li>Stydra is not responsible for decisions made based on AI-generated content</li>
            </ul>
          </Section>

          <Section title="10. Intellectual property">
            <p><strong style={{ color: S.text }}>Stydra&rsquo;s IP:</strong> All software, designs, logos, trademarks, and proprietary technology that are part of the Service are owned by Stydra or its licensors. You may not copy, modify, or redistribute any part of the Service without our written permission.</p>
            <p><strong style={{ color: S.text }}>Feedback:</strong> If you submit feedback or suggestions about the Service, you grant us the right to use that feedback without restriction or compensation to you.</p>
          </Section>

          <Section title="11. Third-party services">
            <p>The Service integrates with third-party services including:</p>
            <ul style={{ listStyle: "disc", paddingLeft: 22, margin: "2px 0" }}>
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

          <Section title="14. Limitation of liability">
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

          <Section title="17. Governing law and disputes">
            <p>These Terms are governed by the laws of the Republic of Korea, without regard to its conflict of law provisions. Korean consumers have rights under Korean consumer protection laws that these Terms do not override.</p>
            <p>For users outside Korea, we will make reasonable efforts to resolve disputes informally first. Contact us at <CopyEmail style={{ color: S.accent }} /> and we will try to resolve the issue within 30 days.</p>
            <p>If informal resolution fails, disputes shall be submitted to the competent courts of Seoul, Republic of Korea, except where mandatory local law requires otherwise.</p>
          </Section>

          <Section title="18. Severability">
            <p>If any provision of these Terms is found to be unenforceable or invalid, that provision will be limited or eliminated to the minimum extent necessary so that the remainder of the Terms remain in full force and effect.</p>
          </Section>

          <Section title="19. Entire agreement">
            <p>These Terms, together with our <Link href="/privacy" style={{ color: "var(--primary)", textDecoration: "underline" }}>Privacy Policy</Link>, constitute the entire agreement between you and Stydra regarding the Service and supersede all prior agreements.</p>
          </Section>

          <Section title="20. Contact">
            <p>For questions about these Terms, please contact us:</p>
            <div style={{ background: S.surface, border: `1px solid ${S.border}`, borderRadius: "var(--r-card)", padding: "16px 20px", marginTop: 12 }}>
              <p style={{ margin: 0, color: S.text }}><strong>Stydra</strong></p>
              <CopyEmail style={{ display: "block", margin: "4px 0 0", color: S.accent }} />
              <p style={{ margin: "4px 0 0", color: S.muted }}>Seoul, Republic of Korea</p>
            </div>
            <p style={{ marginTop: 12 }}>Stydra is operated by an individual based in Seoul, Republic of Korea, rather than by a company, and &ldquo;Stydra&rdquo; is the name of the service rather than of a registered business. Email is the only contact channel and it reaches that person directly. All payments are taken and invoiced by Lemon Squeezy, as described in Section 5; Stydra never receives or stores your card details.</p>
          </Section>

        </div>

        {/* Footer links */}
        <div style={{ marginTop: 64, paddingTop: 32, borderTop: `1px solid ${S.border}`, display: "flex", gap: 24, flexWrap: "wrap" }}>
          <Link href="/privacy" style={{ display: "inline-block", padding: "6px 0", fontSize: 13, color: S.muted, textDecoration: "none" }}>Privacy Policy</Link>
          <Link href="/" style={{ display: "inline-block", padding: "6px 0", fontSize: 13, color: S.muted, textDecoration: "none" }}>Back to home</Link>
        </div>
      </main>
    </div>
  );
}

/*
 * 56 between sections and not 40, because the rule below belongs to the
 * heading under it and has to look like it does. At 40 the gap above the rule
 * was 40px and the gap from the rule down to the cap height of the heading was
 * 30 — near enough to even that the rule read as floating between two sections
 * rather than opening one.
 */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginBottom: 56 }}>
      {/* The rule is above the heading, not under it.
          Under it, at paddingBottom 10, it landed 15px below the heading and
          14px above the first paragraph: a line touching nothing, equidistant
          from the two things it was meant to relate. Measured on section 6 it
          was actually closer to the body than to its own heading, which reads
          as a rule that opens the paragraph rather than one that closes the
          heading. Above it, the 40px between sections does the separating and
          the 16px below does the grouping, so the heading sits with its own
          text — and it is the idiom app/privacy/page.tsx already uses, which
          is the other half of why it changed. 700 to match that page too. */}
      <h2 className="font-display" style={{ fontSize: 22, fontWeight: 700, color: S.text, marginTop: 0, marginBottom: 16, paddingTop: 24, borderTop: `1px solid ${S.border}`, textWrap: "balance" }}>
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
