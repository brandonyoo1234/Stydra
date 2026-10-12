import Link from "next/link";
import { NavLogo } from "@/components/NavLogo";
import { Icon } from "@/components/Icon";
import { CopyEmailDelegate } from "@/components/CopyEmail";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";
import { PrivacyChoices } from "@/components/PrivacyChoices";
import { S } from "@/lib/theme-tokens";
import { shareMeta } from "@/lib/public-pages";
import { PRIVACY_UPDATED, longDate } from "@/lib/legal-dates";

export const metadata = {
  // Bare title: the root layout appends " · Stydra" via its title template.
  title: "Privacy Policy",
  description: "How Stydra collects, stores and protects your notes, study packs and account data.",
  // This page wrote no `openGraph` at all, so it fell through to the root
  // layout's — which named the homepage's URL. Pasted into a chat, the privacy
  // link unfurled as the homepage while the `<link rel="canonical">` two lines
  // up pointed here. `shareMeta` states both off the one path.
  ...shareMeta({
    path: "/privacy",
    title: "Privacy Policy · Stydra",
    description: "How Stydra collects, stores and protects your notes, study packs and account data.",
  }),
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-lg items-center justify-between px-6 py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={36} />
          <span className="truncate text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        {/* A bordered pill in the accent colour, with a typed arrow in front
            of it, sitting where the app's own quiet button belongs.
            The label was "Back", which a screen reader reads out of context
            with no page to be back from. app/terms/page.tsx wears the same
            pill and the same words. */}
        <Link href="/" className="btn-ghost inline-flex items-center gap-1.5 px-4 py-2 text-sm no-underline">
          <Icon name="arrowLeft" size={14} weight={2} />
          Back to home
        </Link>
      </nav>

      {/* A reading column, not a card. `max-w-4xl` and `panel p-8 sm:p-12` gave
          the prose a 752px box, and the measure below says what that was worth:
          111 characters a line. The card was doing nothing else — `--surface`
          is a shade off `--bg` in every one of the five themes and its border
          is barely visible at 1440px, so what it added was a rounded rectangle
          around eighteen sections of legal text, which is the one shape a
          document should not be in. 32rem holds the measure and nothing else
          has to be capped to reach it. */}
      <main id="main" tabIndex={-1} className="mx-auto max-w-lg px-6 pb-24 pt-6">
        <div>
          <style>{`
            /* Eighteen numbered headings in the brand green and thirty-odd
               sub-headings in the accent: a privacy policy set like somebody
               had been through it with two highlighters. Size, weight and the
               rule above each section already carry the hierarchy, and they
               carry it in every one of the five themes; the colour was
               carrying nothing but the fact that colour was available. */
            .privacy-content h1, .privacy-content h2 { font-family: var(--font-display), var(--font-geist-sans), sans-serif; letter-spacing: -0.02em; }
            /* 2 / 1.35 / 1.1 over a 0.95rem body: steps of 1.48, 1.23 and
               1.16. The old ladder was 1.75 / 1.2 / 1 over 0.9, which put h3
               and the paragraph under it at the same size and left weight
               alone to say which was which. */
            .privacy-content h1 { font-size: 2rem; font-weight: 700; color: var(--text); margin-bottom: 0.5rem; }
            /* Balanced, because a 464px column breaks a question in the worst
               place available to it: section 3 broke after "rely" and section 4
               after "do we", both of them a preposition or an auxiliary left
               hanging at the end of a line. Nothing else on the page has lines
               short enough for the break to matter. */
            .privacy-content h1, .privacy-content h2, .privacy-content h3 { text-wrap: balance; }
            .privacy-content h2 { font-size: 1.35rem; font-weight: 700; color: var(--text); margin-top: 2.5rem; margin-bottom: 0.75rem; border-top: 1px solid var(--border); padding-top: 1.5rem; }
            .privacy-content h3 { font-size: 1.1rem; font-weight: 700; color: var(--text); margin-top: 1.75rem; margin-bottom: 0.5rem; }
            /* No cap, because the column is the measure now.
               There used to be one, at 72ch, and it is worth writing down why
               it did not work: a ch unit is the width of a zero, and in Geist a
               zero is 9.55px at this size while the average letter is 6.55px.
               So 72ch bought 687px of line and 105 characters on it, and it
               also stopped 65px short of the section rules above it — two
               right edges close enough to look like a mistake rather than two
               different widths. Measured in a headless 1440px viewport with
               canvas measureText over the policy's own text, not estimated.
               The column below lands at 464px, which is 68. */
            .privacy-content p, .privacy-content li { font-size: 0.95rem; line-height: 1.7; color: var(--prose); margin-bottom: 0.6rem; }
            .privacy-content ul { padding-left: 1.5rem; margin-bottom: 1rem; list-style-type: disc; }
            .privacy-content li { margin-bottom: 0.25rem; }
            .privacy-content a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
            /* Eighteen contents entries, each an <a> alone in its own <div> and
               nothing else on the page is shaped that way. Underlining every
               one of them turned the contents into eighteen ruled lines: the
               underline is there to tell a link from the prose around it, and
               in a list that is nothing but links it distinguishes nothing.
               Kept on hover, where it says which row the pointer is on. */
            /* And they are not eighteen green lines either. The accent is
               what tells a link from the prose it sits in; in a block that is
               nothing but links there is no prose to tell it from, so all the
               colour did was put the loudest object on the page at the top of
               it, above the policy it indexes. Prose colour at rest, accent on
               hover, which is the row the pointer is on. */
            /* A hanging indent, because two of the eighteen entries run to a
               second line and without one the list reads as a paragraph: the
               wrap of 3 sits under its own number and the entry under it
               begins in the same column, so there is nothing to say where one
               entry ends. 1.7em clears the widest marker, which is "18.". */
            .privacy-content div > a[data-custom-class="link"]:only-child {
              color: var(--prose) !important; text-decoration: none;
              display: block; padding: 0.15rem 0 0.15rem 1.7em; text-indent: -1.7em;
            }
            .privacy-content div > a[data-custom-class="link"]:only-child:hover { color: var(--accent) !important; text-decoration: underline; }
            .privacy-content a:hover { color: var(--text); }
            /* The "email us at ..." links — there are seven of them now.
               Styled here rather than inline on each one: they were seven copies
               of the same style attribute, so a colour fix meant seven edits and
               six chances to miss one.
               They were <button>s and are <a href="mailto:"> now, so a tap opens
               a composer as well as copying the address. That is what took the
               button reset out of this rule: background/border/padding/cursor/
               font-inherit existed to make a <button> look like the prose around
               it, and every one of those five is already the browser's own
               default for an anchor. What is left is what the control actually
               asks for, which is the same three declarations .privacy-content a
               gives every other link — said again here so the address is pinned
               rather than inherited. */
            .privacy-content .copy-email {
              color: var(--accent); text-decoration: underline; text-underline-offset: 2px;
            }
            .privacy-content .copy-email:hover { color: var(--text); }
            .privacy-content strong { color: var(--text); font-weight: 600; }
            .privacy-content em { color: var(--muted); }
            /* The one table in the pasted policy scrolls inside its own box.
               Three columns of legal prose have a min-content width of 324px,
               and the card holding them is 261px wide on a 375px phone — so
               the table used to overflow the card, the card's page, and the
               viewport, and /privacy was the one public page a phone could
               swipe sideways past its right edge (measured: 380px of document
               in a 375px window). The overflow-wrap rule in globals.css cannot
               help here: nothing is unbreakable, the table is simply wider than
               the room, and width:100% cannot shrink a table below min-content.
               Scrolled rather than squeezed. table-layout:fixed would fit it by
               giving each column ~86px, which at 0.85rem is eight characters a
               line — a CCPA disclosure nobody can read is worse than one that
               needs a swipe. This is also what the landing page's comparison
               table already does.
               (No backticks in here: this whole stylesheet is a template
               literal, so one would end it mid-sentence.) */
            .privacy-content .table-scroll { overflow-x: auto; margin: 1.25rem 0; }
            /* Out of the reading column, because it is the one thing on the
               page that is not reading. Three columns of legal prose have a
               min-content width near 970px and the column is 464px, so left
               where it was the CCPA disclosure would have been more scroll
               than table. Pulled out symmetrically about the column's own
               centre, so it stays centred on the page at every width, and
               bounded by the viewport so it cannot start the horizontal scroll
               this rule exists to avoid. Below 900px it stays in the column
               and scrolls, which is what a phone was always going to do. */
            @media (min-width: 900px) {
              .privacy-content .table-scroll { width: min(64rem, 92vw); margin-left: calc(50% - min(32rem, 46vw)); }
              /* And the line that names it goes with it, or the caption sits
                 280px right of the left edge of the thing it captions. */
              .privacy-content h3:has(+ .table-scroll) { width: min(64rem, 92vw); margin-left: calc(50% - min(32rem, 46vw)); }
            }
            .privacy-content table { width: 100%; border-collapse: collapse; margin: 0; font-size: 0.85rem; }
            .privacy-content th { background: var(--bg); color: var(--accent); padding: 0.6rem 0.75rem; text-align: left; border: 1px solid var(--border); }
            .privacy-content td { padding: 0.6rem 0.75rem; border: 1px solid var(--border); color: var(--prose); vertical-align: top; }
            .privacy-content bdt { display: none; }
            /* Links are inline in the prose, so they are normal-size text and need
               4.5:1 — which --primary only reaches in three of the five themes.
               --accent is the same hue and clears it in all five. Headings below
               keep --primary: at 19.2px bold they are large text, where 3:1 is
               the bar. */
            /* Override all inline color styles from Termly */
            .privacy-content [style*="color: rgb(89"] { color: var(--prose) !important; }
            .privacy-content [style*="color: rgb(127"] { color: var(--muted) !important; }
            .privacy-content [style*="color: rgb(0, 0, 0)"] { color: var(--text) !important; }
            .privacy-content [style*="color: rgb(0, 58, 250)"] { color: var(--accent) !important; }
            .privacy-content [data-custom-class="title"] { color: var(--text) !important; }
            /* Its own line and its own room: it is a date, and the sentence
               under it used to begin 4px below it as though it were the same
               paragraph. */
            .privacy-content [data-custom-class="subtitle"] { color: var(--muted) !important; display: inline-block; margin-bottom: 1.25rem; }
            .privacy-content [data-custom-class="heading_1"] { color: var(--primary) !important; }
            /* Was --accent, and it made a mess twice over. Termly puts this class on
               the h3 itself in eight places and on a span wrapping the h3 in one,
               and only the first kind took the !important — so the document had
               green subheads and white subheads at the same level. And accent is
               the colour a link is: on a page whose subheads are not links, and
               whose h2 above them is plain --text, colouring the smaller heading
               made the quieter level the louder one. Size and weight carry the
               three levels now, 2rem / 1.35rem / 1.1rem at 700, and the accent
               goes back to meaning "you can click this". */
            .privacy-content [data-custom-class="heading_2"] { color: var(--text) !important; }
            .privacy-content [data-custom-class="body_text"] { color: var(--prose) !important; }
            .privacy-content [data-custom-class="link"] { color: var(--accent) !important; }
            /* Hide Termly logo */
            .privacy-content > span:first-child { display: none !important; }
            /* Hide "created using Termly" line */
            .privacy-content > br + div { display: none; }
          `}</style>
          <div className="privacy-content">
            <div dangerouslySetInnerHTML={{ __html: PRIVACY_HTML_HEAD }} />
            {/* Section 13, in JSX because it is the section that has to work.
                See the note on PRIVACY_HTML_TAIL for why the document is cut
                here rather than the control being parked at the end. */}
            <div data-custom-class="body">
              <div id="choices">
                <strong><span data-custom-class="heading_1"><h2>13. Your privacy choices</h2></span></strong>
                <p data-custom-class="body_text"><em><strong>In Short:</strong> Measurement sits in one of three states, and this is where you can see which one you are in and change it.</em></p>
                <p data-custom-class="body_text">
                  <strong>In the EEA and the UK, we ask first.</strong> A strip appears the first time you
                  arrive and asks whether measurement is allowed. Until you accept, the Meta pixel is not
                  loaded, nothing is sent to Meta, and our own event log records nothing either — the log is
                  analytics too, and an exception carved out for our own database would not be a rule.
                </p>
                <p data-custom-class="body_text">
                  <strong>Everywhere else, you can opt out.</strong> Outside those countries we begin with
                  measurement on and the switch below turns it off. From the moment you press it, no further
                  report goes to Meta and no further row is written to our log from this browser.
                </p>
                <p data-custom-class="body_text">
                  <strong>Global Privacy Control is honoured.</strong> If your browser sends a GPC signal we
                  treat measurement as off before you have said anything at all. Pressing Allow below
                  overrides it, because a choice you made on this site is a more specific answer than a
                  browser-wide default.
                </p>
                <p data-custom-class="body_text">
                  Your answer is stored on this device rather than against an account, since most of the
                  people who need it do not have one. That means it is set per browser, and clearing this
                  site&rsquo;s data resets it to the default for your region.
                </p>
                <PrivacyChoices />
              </div>
            </div>
            <div dangerouslySetInnerHTML={{ __html: PRIVACY_HTML_TAIL }} />
          </div>

          <div
            className="mt-16 flex flex-wrap gap-6 pt-8"
            style={{ borderTop: `1px solid ${S.border}` }}
          >
            <Link href="/terms" className="inline-flex min-h-11 items-center text-[13px] no-underline" style={{ color: S.muted }}>
              Terms of Service
            </Link>
            <Link href="/" className="inline-flex min-h-11 items-center text-[13px] no-underline" style={{ color: S.muted }}>
              Back to home
            </Link>
          </div>
          <CopyEmailDelegate />
        </div>
      </main>
    </div>
  );
}

/**
 * The pasted policy, as HTML.
 *
 * The seven links in here go off to Lemon Squeezy, the ICO, the OAIC and our
 * own site, and every one of them opens a new tab. Elsewhere in the app that
 * disclosure comes from components/NewTabLink, which reads it out of the
 * dictionary — but this is a string handed to dangerouslySetInnerHTML, so there
 * is no component to put there and no `t()` to call. The sentence is written
 * out in English, in the anchor, the same way `sr-only` is already written on
 * the table caption below.
 *
 * English is the honest choice rather than the lazy one: this document is a
 * contract and it is untranslated in every locale, so a reader on /privacy is
 * reading English whichever language the app is set to. A Sinhala clause inside
 * an English notice would be the only translated words on the page — a stranger
 * thing to hear read aloud than the English one. So the choice holds in all ten
 * locales because the page does: it says the same thing to all ten readers.
 * components/CopyEmail makes the same call for the same reason, for the
 * copy-address feedback on this page.
 */
const PRIVACY_HTML_HEAD = `
<div data-custom-class="body">
<div><strong><span style="font-size: 26px;"><span data-custom-class="title"><h1>Privacy Policy</h1></span></span></strong></div>
<div><span style="color: rgb(127, 127, 127);"><strong><span style="font-size: 15px;"><span data-custom-class="subtitle">Last updated ${longDate(PRIVACY_UPDATED)}</span></span></strong></span></div>
<div style="line-height: 1.5;"><span data-custom-class="body_text">This Privacy Notice for Stydra (&ldquo;we,&rdquo; &ldquo;us,&rdquo; or &ldquo;our&rdquo;), describes how and why we might access, collect, store, use, and/or share (&ldquo;process&rdquo;) your personal information when you use our services (&ldquo;Services&rdquo;), including when you:</span></div>
<ul>
<li data-custom-class="body_text">Visit our website at <a target="_blank" rel="noopener noreferrer" data-custom-class="link" href="https://stydra.xyz">https://stydra.xyz<span class="sr-only"> (opens in a new tab)</span></a> or any website of ours that links to this Privacy Notice</li>
<li data-custom-class="body_text">Engage with us in other related ways, including any marketing or events</li>
</ul>
<div style="line-height: 1.5;"><span data-custom-class="body_text"><strong>Questions or concerns?</strong> Reading this Privacy Notice will help you understand your privacy rights and choices. If you do not agree with our policies and practices, please do not use our Services. If you still have any questions or concerns, please contact us at <a class="copy-email" href="${SUPPORT_MAILTO}">${SUPPORT_EMAIL}</a>.</span></div>

<div id="toc" style="line-height: 1.5;"><strong><span data-custom-class="heading_1"><h2>Table of contents</h2></span></strong></div>
<div><a data-custom-class="link" href="#infocollect">1. What information do we collect?</a></div>
<div><a data-custom-class="link" href="#infouse">2. How do we process your information?</a></div>
<div><a data-custom-class="link" href="#legalbases">3. What legal bases do we rely on to process your personal information?</a></div>
<div><a data-custom-class="link" href="#whoshare">4. When and with whom do we share your personal information?</a></div>
<div><a data-custom-class="link" href="#ai">5. Do we offer artificial intelligence-based products?</a></div>
<div><a data-custom-class="link" href="#intltransfers">6. Is your information transferred internationally?</a></div>
<div><a data-custom-class="link" href="#inforetain">7. How long do we keep your information?</a></div>
<div><a data-custom-class="link" href="#infosafe">8. How do we keep your information safe?</a></div>
<div><a data-custom-class="link" href="#infominors">9. Do we collect information from minors?</a></div>
<div><a data-custom-class="link" href="#privacyrights">10. What are your privacy rights?</a></div>
<div><a data-custom-class="link" href="#DNT">11. Controls for Do-Not-Track features</a></div>
<div><a data-custom-class="link" href="#cookies">12. Cookies and similar technologies</a></div>
<div><a data-custom-class="link" href="#choices">13. Your privacy choices</a></div>
<div><a data-custom-class="link" href="#uslaws">14. Do United States residents have specific privacy rights?</a></div>
<div><a data-custom-class="link" href="#otherlaws">15. Do other regions have specific privacy rights?</a></div>
<div><a data-custom-class="link" href="#policyupdates">16. Do we make updates to this notice?</a></div>
<div><a data-custom-class="link" href="#contact">17. How can you contact us about this notice?</a></div>
<div><a data-custom-class="link" href="#request">18. How can you review, update, or delete the data we collect from you?</a></div>

<div id="infocollect"><strong><span data-custom-class="heading_1"><h2>1. What information do we collect?</h2></span></strong>
<span data-custom-class="heading_2"><strong><h3>Personal information you disclose to us</h3></strong></span>
<p data-custom-class="body_text"><em>We collect personal information that you provide to us.</em></p>
<p data-custom-class="body_text">We collect personal information that you voluntarily provide to us when you register on the Services, express an interest in obtaining information about us or our products and Services, when you participate in activities on the Services, or otherwise when you contact us.</p>
<p data-custom-class="body_text"><strong>Personal Information Provided by You.</strong> The personal information we collect may include:</p>
<ul>
<li data-custom-class="body_text">names</li>
<li data-custom-class="body_text">email addresses</li>
<li data-custom-class="body_text">usernames</li>
<li data-custom-class="body_text">passwords</li>
<li data-custom-class="body_text">contact or authentication data</li>
</ul>
<p data-custom-class="body_text"><strong>Sensitive Information.</strong> We do not process sensitive information.</p>
<p data-custom-class="body_text"><strong>Payment Data.</strong> We may collect data necessary to process your payment if you choose to make purchases. All payment data is handled and stored by Lemon Squeezy. You may find their privacy notice here: <a target="_blank" rel="noopener noreferrer" data-custom-class="link" href="https://www.lemonsqueezy.com/privacy">https://www.lemonsqueezy.com/privacy<span class="sr-only"> (opens in a new tab)</span></a>.</p>
<p data-custom-class="body_text">All personal information that you provide to us must be true, complete, and accurate, and you must notify us of any changes to such personal information.</p>
</div>

<div id="infouse"><strong><span data-custom-class="heading_1"><h2>2. How do we process your information?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> We process your information to provide, improve, and administer our Services, communicate with you, for security and fraud prevention, and to comply with law.</em></p>
<p data-custom-class="body_text"><strong>We process your personal information for a variety of reasons, including:</strong></p>
<ul>
<li data-custom-class="body_text"><strong>To facilitate account creation and authentication and otherwise manage user accounts.</strong></li>
<li data-custom-class="body_text"><strong>To deliver and facilitate delivery of services to the user.</strong></li>
<li data-custom-class="body_text"><strong>To respond to user inquiries/offer support to users.</strong></li>
<li data-custom-class="body_text"><strong>To send administrative information to you.</strong></li>
<li data-custom-class="body_text"><strong>To fulfill and manage your orders.</strong> We may process your information to fulfill and manage your orders, payments, returns, and exchanges.</li>
<li data-custom-class="body_text"><strong>To enable user-to-user communications.</strong></li>
<li data-custom-class="body_text"><strong>To save or protect an individual&rsquo;s vital interest.</strong></li>
</ul>
</div>

<div id="legalbases"><strong><span data-custom-class="heading_1"><h2>3. What legal bases do we rely on to process your information?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> We only process your personal information when we believe it is necessary and we have a valid legal reason to do so under applicable law.</em></p>
<p data-custom-class="body_text"><strong>If you are located in the EU or UK, this section applies to you.</strong></p>
<p data-custom-class="body_text">The GDPR and UK GDPR require us to explain the valid legal bases we rely on. We may rely on:</p>
<ul>
<li data-custom-class="body_text"><strong>Consent.</strong> We may process your information if you have given us permission. You can withdraw your consent at any time.</li>
<li data-custom-class="body_text"><strong>Performance of a Contract.</strong> We may process your personal information when necessary to fulfill our contractual obligations to you.</li>
<li data-custom-class="body_text"><strong>Legal Obligations.</strong> We may process your information where necessary for compliance with our legal obligations.</li>
<li data-custom-class="body_text"><strong>Vital Interests.</strong> We may process your information where necessary to protect your vital interests.</li>
</ul>
<p data-custom-class="body_text"><strong>If you are located in Canada, this section applies to you.</strong></p>
<p data-custom-class="body_text">We may process your information if you have given us specific permission (express consent) or where implied consent applies. You can <a data-custom-class="link" href="#withdrawconsent">withdraw your consent</a> at any time.</p>
</div>

<div id="whoshare"><strong><span data-custom-class="heading_1"><h2>4. When and with whom do we share your personal information?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> We may share information in specific situations described in this section and/or with the following third parties.</em></p>
<p data-custom-class="body_text">We may need to share your personal information in the following situations:</p>
<ul>
<li data-custom-class="body_text"><strong>Business Transfers.</strong> We may share or transfer your information in connection with any merger, sale of company assets, financing, or acquisition of all or a portion of our business.</li>
<li data-custom-class="body_text"><strong>Other Users.</strong> When you share personal information or otherwise interact with public areas of the Services, such personal information may be viewed by all users.</li>
<li data-custom-class="body_text"><strong>Advertising and Measurement Partners.</strong> When we advertise Stydra, we share limited measurement data with <strong>Meta Platforms</strong> (Facebook and Instagram) so that we can tell which adverts brought people here.</li>
</ul>
<p data-custom-class="body_text"><strong>What the advertising measurement covers.</strong> A Meta measurement tool (the &ldquo;Meta pixel&rdquo;) loads in your browser when you open one of the pages listed below or our upgrade page, and on any other page only at the moment one of the reports described here is made from it; once loaded, it is silent on every page it does not report from. It reports that a page was viewed only from a fixed list of pages — the homepage, our marketing and comparison pages, the free demo, sign-up, the page where a demo pack is claimed, and the first-run setup that follows sign-up — and our servers may send Meta a matching report of the same moment. What is reported is that a page was viewed, that a demo pack was produced, that an account was created, or that someone continued to our checkout. Those reports carry the address of the page you were on, your IP address and browser user agent, Meta cookies (_fbp and _fbc) if your browser holds them, a one-way SHA-256 hash of the random identifier in the stydra_anon cookie described under <a data-custom-class="link" href="#cookies">Cookies and similar technologies</a>, and — when you are signed in — a one-way SHA-256 hash of your email address together with your account identifier. The hashed stydra_anon identifier is what lets Meta recognise the anonymous demo, the sign-up and the purchase that come out of one browser as one person rather than three. A hash is not reversible into your address, and it is sent so that Meta can match an advert to a result without us handing over the address itself. When you buy a plan, the report of that purchase also carries a SHA-256 hash of the name you gave at checkout and the browser user agent from the page you started the checkout on, and it may carry the Meta click identifier from the advert you first arrived through, which we keep on your account from sign-up. Our servers also re-issue the two Meta cookies with a longer expiry when your browser sends them to us; where the pixel never ran, they write a _fbp of their own, and rebuild _fbc from the click identifier in the advert link you arrived on. That is so a purchase made days after an advert can still be matched to it.</p>
<p data-custom-class="body_text">These reports never contain your notes, your uploads, your study packs, your flashcards, your quiz answers, or anything you say to the tutor, and they are never sent from a page whose address identifies one of your packs: those pages are excluded from this reporting by design, and we redact any identifier out of an address before it is stored or shared. Meta processes what it receives as an independent controller under its own terms; you can read those, and change what Meta does with it, in your Meta account settings. Where we advertise is limited, and where advertising is switched off no such tool loads and nothing is sent. None of it runs at all for a visitor in the EEA or the UK who has not said yes, and anyone can switch it off at any time — see <a data-custom-class="link" href="#choices">Your privacy choices</a> and <a data-custom-class="link" href="#cookies">Cookies and similar technologies</a>.</p>
</div>

<div id="ai"><strong><span data-custom-class="heading_1"><h2>5. Do we offer artificial intelligence-based products?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> We offer products, features, or tools powered by artificial intelligence, machine learning, or similar technologies. What you send them is used to produce your result and is not used to train them.</em></p>
<p data-custom-class="body_text">As part of our Services, we offer products, features, or tools powered by artificial intelligence, machine learning, or similar technologies (collectively, &ldquo;AI Products&rdquo;). The terms in this Privacy Notice govern your use of the AI Products within our Services.</p>
<p data-custom-class="body_text"><strong>Use of AI Technologies</strong></p>
<p data-custom-class="body_text">We provide the AI Products through a third-party service provider (&ldquo;AI Service Provider&rdquo;): <strong>Anthropic</strong>. Your input, output, and personal information will be shared with and processed by this AI Service Provider. You must not use the AI Products in any way that violates its terms or policies.</p>
<p data-custom-class="body_text"><strong>Your material is not used to train AI models.</strong> Under the commercial terms we are on with our AI Service Provider, what you send &mdash; your notes, your uploads, your questions &mdash; is used to produce your result and is not used to train its models. We do not train models of our own on your material, and we do not sell it. This is a statement about the arrangement we are on today: if we change AI Service Provider, or the terms we are on with one, this section is where that change is written down.</p>
<p data-custom-class="body_text">Our spoken-audio features — the podcast recap, the tutor&rsquo;s spoken replies, and the voice tutor — run entirely in your own browser using its built-in speech engine. Nothing you hear or say in those features is sent to us or to any third party.</p>
<p data-custom-class="body_text"><strong>Our AI Products</strong></p>
<p data-custom-class="body_text">Our AI Products are designed for AI-powered study assistance including flashcard generation, quiz creation, problem solving, tutoring, and audio recap features.</p>
<p data-custom-class="body_text"><strong>How We Process Your Data Using AI</strong></p>
<p data-custom-class="body_text">All personal information processed using our AI Products is handled in line with our Privacy Notice and our agreements with third parties. This ensures high security and safeguards your personal information throughout the process.</p>
</div>

<div id="intltransfers"><strong><span data-custom-class="heading_1"><h2>6. Is your information transferred internationally?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> We may transfer, store, and process your information in countries other than your own.</em></p>
<p data-custom-class="body_text">Our servers are located in the United States. Regardless of your location, please be aware that your information may be transferred to, stored by, and processed by us in the United States and other countries.</p>
<p data-custom-class="body_text">If you are a resident in the EEA, UK, or Switzerland, these countries may not have data protection laws as comprehensive as those in your country. However, we will take all necessary measures to protect your personal information in accordance with this Privacy Notice and applicable law.</p>
<p data-custom-class="body_text">We have implemented measures including the European Commission&rsquo;s Standard Contractual Clauses for transfers of personal information. Our Standard Contractual Clauses can be provided upon request.</p>
</div>

<div id="inforetain"><strong><span data-custom-class="heading_1"><h2>7. How long do we keep your information?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> We keep your information for as long as necessary to fulfill the purposes outlined in this Privacy Notice unless otherwise required by law.</em></p>
<p data-custom-class="body_text">We will only keep your personal information for as long as it is necessary for the purposes set out in this Privacy Notice. As a rule that period is the time in which you have an account with us: close the account and the packs, study progress, exam dates, deep dives, settings and profile that name you are deleted with it.</p>
<p data-custom-class="body_text">Two things are deliberately kept beyond the life of an account, and neither of them names you. The first is the record that a browser has already used its one free demo. It is kept indefinitely, because the point of it is that the free demo cannot be reset by closing an account and opening another; it holds a one-way salted hash of an IP address, the time it was written, and — where that demo was later claimed by an account — that account&rsquo;s identifier, which identifies nobody once the account is gone. The second is the measurement rows described in <a data-custom-class="link" href="#whoshare">Section 4</a> that were written before anyone signed in: they record that a page was viewed or that a demo pack was produced, and they name a random visitor identifier rather than a person. We do not delete those on a fixed schedule today, with one exception inside them. If you reached us from an advertisement, the click identifier that advertisement attached to your visit is erased thirty days after it was written &mdash; from those rows and from any account record carrying it &mdash; because once the advertising network&rsquo;s attribution window has closed that identifier can attribute nothing, and all it can still do is let another company match the visit back to you. The rows themselves stay, and so do our own labels for which campaign a visit came from; what goes is the identifier that is not ours. The measurement rows written after you sign in do name your account, and those are deleted with it.</p>
<p data-custom-class="body_text">When we have no ongoing legitimate business need to process your personal information, we will either delete or anonymize such information, or securely store it and isolate it from any further processing until deletion is possible.</p>
</div>

<div id="infosafe"><strong><span data-custom-class="heading_1"><h2>8. How do we keep your information safe?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> We aim to protect your personal information through a system of organizational and technical security measures.</em></p>
<p data-custom-class="body_text">We have implemented appropriate and reasonable technical and organizational security measures designed to protect the security of any personal information we process. However, despite our safeguards and efforts to secure your information, no electronic transmission over the Internet or information storage technology can be guaranteed to be 100% secure. You should only access the Services within a secure environment.</p>
</div>

<div id="infominors"><strong><span data-custom-class="heading_1"><h2>9. Do we collect information from minors?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> We do not knowingly collect data from or market to children under 14 years of age.</em></p>
<p data-custom-class="body_text">We do not knowingly collect personal information from children under 14. Users aged 14-17 must have a parent or guardian&rsquo;s permission, as stated in our <a data-custom-class="link" href="/terms">Terms of Service</a>. If you believe a child under 14 has given us personal information, contact us at <a class="copy-email" href="${SUPPORT_MAILTO}">${SUPPORT_EMAIL}</a> and we will delete it.</p>
</div>

<div id="privacyrights"><strong><span data-custom-class="heading_1"><h2>10. What are your privacy rights?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> Depending on your state of residence in the US or in some regions, such as the EEA, UK, Switzerland, and Canada, you have rights that allow you greater access to and control over your personal information.</em></p>
<p data-custom-class="body_text">In some regions (like the EEA, UK, Switzerland, and Canada), you have certain rights under applicable data protection laws. These may include the right (i) to request access and obtain a copy of your personal information, (ii) to request rectification or erasure; (iii) to restrict the processing of your personal information; (iv) if applicable, to data portability; and (v) not to be subject to automated decision-making. In certain circumstances, you may also have the right to object to the processing of your personal information.</p>
<p data-custom-class="body_text">We will consider and act upon any request in accordance with applicable data protection laws.</p>
<p data-custom-class="body_text">If you are located in the EEA or UK and you believe we are unlawfully processing your personal information, you also have the right to complain to your <a data-custom-class="link" href="https://ec.europa.eu/justice/data-protection/bodies/authorities/index_en.htm" rel="noopener noreferrer" target="_blank">Member State data protection authority<span class="sr-only"> (opens in a new tab)</span></a> or <a data-custom-class="link" href="https://ico.org.uk/make-a-complaint/data-protection-complaints/data-protection-complaints/" rel="noopener noreferrer" target="_blank">UK data protection authority<span class="sr-only"> (opens in a new tab)</span></a>.</p>
<div id="withdrawconsent">
<p data-custom-class="body_text"><strong>Withdrawing your consent:</strong> If we are relying on your consent to process your personal information, you have the right to withdraw your consent at any time by contacting us using the contact details provided in the section <a data-custom-class="link" href="#contact">How can you contact us about this notice?</a> below.</p>
</div>
<p data-custom-class="body_text">However, please note that this will not affect the lawfulness of the processing before its withdrawal.</p>
<h3 data-custom-class="heading_2">Account information</h3>
<p data-custom-class="body_text">If you would at any time like to review or change the information in your account or terminate your account, you can log in to your account settings and update your user account.</p>
<p data-custom-class="body_text"><strong>Closing your account does not cancel a paid subscription.</strong> Cancel the subscription first — <strong>Manage billing</strong> in your account settings opens Lemon Squeezy&rsquo;s cancellation page for it — or email us at <a class="copy-email" href="${SUPPORT_MAILTO}">${SUPPORT_EMAIL}</a> and we will cancel it for you. Closing the account removes the stored link to that page, and a subscription still running afterwards keeps billing until it is cancelled.</p>
<p data-custom-class="body_text">Upon your request to terminate your account, we will deactivate or delete your account and information from our active databases. However, we may retain some information in our files to prevent fraud, troubleshoot problems, assist with any investigations, enforce our legal terms and/or comply with applicable legal requirements.</p>
<p data-custom-class="body_text">If you have questions or comments about your privacy rights, you may email us at <a class="copy-email" href="${SUPPORT_MAILTO}">${SUPPORT_EMAIL}</a>.</p>
</div>

<div id="DNT"><strong><span data-custom-class="heading_1"><h2>11. Controls for Do-Not-Track features</h2></span></strong>
<p data-custom-class="body_text">We honour Global Privacy Control (GPC) signals: when your browser sends one, we do not load the Meta pixel or send events to Meta. The single exception is a choice you made here yourself — if you have pressed Allow under <a data-custom-class="link" href="#choices">Your privacy choices</a>, that answer is more specific than a browser-wide default and it stands until you change it back.</p>
<p data-custom-class="body_text">The older Do-Not-Track (&ldquo;DNT&rdquo;) header is a different signal, and no uniform standard for it was ever finalised. California law requires us to tell you how we treat it: we do not act on DNT itself. GPC is the signal we honour, and the switch in the next section does the same job in a browser that sends neither.</p>
</div>

<div id="cookies"><strong><span data-custom-class="heading_1"><h2>12. Cookies and similar technologies</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> A handful, and each one has a job you can point at. None of the advertising ones exist unless measurement is allowed.</em></p>
<ul>
<li data-custom-class="body_text"><strong>_fbp</strong> and <strong>_fbc</strong> — Meta&rsquo;s own cookies. <strong>_fbp</strong> is normally written in your browser by the Meta pixel, and where the pixel could not run our servers write one instead; <strong>_fbc</strong> is written by the pixel from the click identifier in an advert link, and our servers rebuild it from that same identifier when the cookie is missing. Both are re-issued by our servers with a longer expiry, as described in Section 4. They are what lets Meta match a purchase back to the advert that was clicked. They are only ever set where measurement is allowed: never for a visitor in the EEA or the UK who has not said yes, and never for anyone who has opted out or whose browser sends GPC.</li>
<li data-custom-class="body_text"><strong>stydra_try</strong> — set when you run the free demo. It holds a random identifier, signed so that it cannot be edited into somebody else&rsquo;s, and it is the whole of how we give one demo pack per browser without asking you to sign up first. Your browser will not let any page script read it. It is not advertising, and it is set whatever you have answered about measurement.</li>
<li data-custom-class="body_text"><strong>stydra_anon</strong> — a random identifier that lets us count one visit as one visit rather than a string of unrelated page views. A one-way SHA-256 hash of it is also sent to Meta with the reports described in Section 4, which is how a demo run before you had an account and a sign-up or purchase from the same browser later are recognised as one person. It is written only where measurement is allowed, and it is deliberately a different identifier from the one above, so that the demo cap and the analytics cannot be joined up.</li>
<li data-custom-class="body_text"><strong>stydra_region</strong> — written at our edge from the country your IP address resolves to, and holding nothing but a marker meaning &ldquo;consent has to be asked here&rdquo;. It is what makes the consent question appear in the EEA and the UK.</li>
<li data-custom-class="body_text"><strong>stydra_consent</strong> — your answer to that question, so that we do not ask twice and so that every page can check it before measuring anything. A copy is kept in your browser&rsquo;s local storage as well, because Safari expires a cookie written this way after seven days.</li>
</ul>
<p data-custom-class="body_text">Two more things live in your browser&rsquo;s local storage rather than in a cookie. <strong>stydra-theme</strong> remembers whether you chose the light or the dark theme and is never sent anywhere. Your Supabase session token is what keeps you signed in between visits, and it goes back to our servers only to prove that a request is yours. Clearing this site&rsquo;s data in your browser removes all of the above, and signs you out.</p>
</div>
</div>
`;

/**
 * The tail of the same document, so that section 13 can be a React component.
 *
 * The one section a reader is sent here to act on is the one that has to do
 * something, and a string handed to `dangerouslySetInnerHTML` cannot hold a
 * button that knows what the current answer is. So the policy is cut in two
 * around it and `<PrivacyChoices />` is rendered between the halves, inside
 * the same `.privacy-content` wrapper so that every rule in the <style> block
 * above still reaches it. Each half re-opens `data-custom-class="body"` so
 * that both are complete fragments — an unclosed element split across two
 * `innerHTML` writes is closed by the parser in the first half and dropped in
 * the second, which is a layout bug that only shows up in a browser.
 */
const PRIVACY_HTML_TAIL = `
<div data-custom-class="body">
<div id="uslaws"><strong><span data-custom-class="heading_1"><h2>14. Do United States residents have specific privacy rights?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> If you are a resident of California, Colorado, Connecticut, Delaware, Florida, Indiana, Iowa, Kentucky, Maryland, Minnesota, Montana, Nebraska, New Hampshire, New Jersey, Oregon, Rhode Island, Tennessee, Texas, Utah, or Virginia, you may have the right to request access to and receive details about the personal information we maintain about you and how we have processed it, correct inaccuracies, get a copy of, or delete your personal information.</em></p>
<h3 data-custom-class="heading_2">Categories of personal information we collect</h3>
<div class="table-scroll" tabindex="0">
<table>
  <caption class="sr-only">Categories of personal information we collect</caption>
  <thead><tr><th scope="col">Category</th><th scope="col">Examples</th><th scope="col">Collected</th></tr></thead>
  <tbody>
    <tr><td>A. Identifiers</td><td>Your email address, the username and avatar you choose, your account identifier, your IP address, and the name you give at checkout</td><td>Yes</td></tr>
    <tr><td>B. Personal information (CA Customer Records statute)</td><td>The same email address and username. We never see your card number: Lemon Squeezy takes the payment and we are told only which plan you are on</td><td>Yes</td></tr>
    <tr><td>C. Protected classification characteristics</td><td>Gender, age, race and ethnicity, national origin. We ask for none of these and store no date of birth</td><td>No</td></tr>
    <tr><td>D. Commercial information</td><td>Your subscription plan and purchase events — which plan you are on, when it changed, and the purchase reports described in Section 4</td><td>Yes</td></tr>
    <tr><td>E. Biometric information</td><td>Fingerprints and voiceprints. The voice tutor turns speech into text in your browser and no voiceprint is made or kept</td><td>No</td></tr>
    <tr><td>F. Internet or other similar network activity</td><td>Page views, the funnel steps we log ourselves, and ad-measurement data on the pages listed in Section 4</td><td>Yes</td></tr>
    <tr><td>G. Geolocation data</td><td>Only the country your IP address resolves to, read at the edge so we know whether we must ask your consent before any measurement runs. Never a precise location</td><td>Yes</td></tr>
    <tr><td>H. Audio, electronic, sensory, or similar information</td><td>Speech you dictate to the voice tutor. Your browser converts it to text and we receive the text, not a recording</td><td>Yes</td></tr>
    <tr><td>I. Professional or employment-related information</td><td>Business contact details, job title</td><td>No</td></tr>
    <tr><td>J. Education Information</td><td>Student records and directory information held by a school or university. Your own notes and study packs are your content, covered by Sections 1 and 2, not school records</td><td>No</td></tr>
    <tr><td>K. Inferences drawn from collected personal information</td><td>Profile or summary about preferences and characteristics</td><td>No</td></tr>
    <tr><td>L. Sensitive personal information</td><td>Precise geolocation, government identifiers, racial or ethnic origin, health data, or the contents of messages you send to other people</td><td>No</td></tr>
  </tbody>
</table>
</div>
<p data-custom-class="body_text">We will use and retain the collected personal information as needed to provide the Services or for as long as the user has an account with us.</p>
<h3 data-custom-class="heading_2">Your rights</h3>
<p data-custom-class="body_text">You have rights under certain US state data protection laws, including:</p>
<ul>
<li data-custom-class="body_text"><strong>Right to know</strong> whether or not we are processing your personal data</li>
<li data-custom-class="body_text"><strong>Right to access</strong> your personal data</li>
<li data-custom-class="body_text"><strong>Right to correct</strong> inaccuracies in your personal data</li>
<li data-custom-class="body_text"><strong>Right to request</strong> the deletion of your personal data</li>
<li data-custom-class="body_text"><strong>Right to obtain a copy</strong> of the personal data you previously shared with us</li>
<li data-custom-class="body_text"><strong>Right to non-discrimination</strong> for exercising your rights</li>
<li data-custom-class="body_text"><strong>Right to opt out</strong> of the processing of your personal data if it is used for targeted advertising, the sale of personal data, or profiling</li>
</ul>
<h3 data-custom-class="heading_2">How to exercise your rights</h3>
<p data-custom-class="body_text">To exercise these rights, you can email us at <a class="copy-email" href="${SUPPORT_MAILTO}">${SUPPORT_EMAIL}</a>, download a copy of your data or delete your account in your account settings (login required at <a target="_blank" rel="noopener noreferrer" data-custom-class="link" href="https://stydra.xyz/auth">stydra.xyz/auth<span class="sr-only"> (opens in a new tab)</span></a>), or refer to the contact details at the bottom of this document.</p>
<h3 data-custom-class="heading_2">Request verification</h3>
<p data-custom-class="body_text">Upon receiving your request, we will need to verify your identity to determine you are the same person about whom we have the information in our system.</p>
<h3 data-custom-class="heading_2">Appeals</h3>
<p data-custom-class="body_text">Under certain US state data protection laws, if we decline to take action regarding your request, you may appeal our decision by emailing us at <a class="copy-email" href="${SUPPORT_MAILTO}">${SUPPORT_EMAIL}</a>. If your appeal is denied, you may submit a complaint to your state attorney general.</p>
<h3 data-custom-class="heading_2">California &ldquo;Shine The Light&rdquo; law</h3>
<p data-custom-class="body_text">California Civil Code Section 1798.83, also known as the &ldquo;Shine The Light&rdquo; law, permits our users who are California residents to request and obtain from us, once a year and free of charge, information about categories of personal information (if any) we disclosed to third parties for direct marketing purposes. If you are a California resident and would like to make such a request, please submit your request in writing to us using the contact details provided in section <a data-custom-class="link" href="#contact">How can you contact us about this notice?</a></p>
</div>

<div id="otherlaws"><strong><span data-custom-class="heading_1"><h2>15. Do other regions have specific privacy rights?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> You may have additional rights based on the country you reside in.</em></p>
<h3 data-custom-class="heading_2">Australia</h3>
<p data-custom-class="body_text">We collect and process your personal information under the obligations and conditions set by Australia&rsquo;s Privacy Act 1988 (Privacy Act).</p>
<p data-custom-class="body_text">This Privacy Notice satisfies the notice requirements defined in the Privacy Act, in particular: what personal information we collect from you, from which sources, for which purposes, and other recipients of your personal information.</p>
<p data-custom-class="body_text">If you believe we are unlawfully processing your personal information, you have the right to submit a complaint about a breach of the Australian Privacy Principles to the <a data-custom-class="link" href="https://www.oaic.gov.au/privacy/privacy-complaints/lodge-a-privacy-complaint-with-us" rel="noopener noreferrer" target="_blank">Office of the Australian Information Commissioner<span class="sr-only"> (opens in a new tab)</span></a>.</p>
</div>

<div id="policyupdates"><strong><span data-custom-class="heading_1"><h2>16. Do we make updates to this notice?</h2></span></strong>
<p data-custom-class="body_text"><em><strong>In Short:</strong> Yes, we will update this notice as necessary to stay compliant with relevant laws.</em></p>
<p data-custom-class="body_text">We may update this Privacy Notice from time to time. The updated version will be indicated by an updated &ldquo;Revised&rdquo; date at the top of this Privacy Notice. If we make material changes to this Privacy Notice, we may notify you either by prominently posting a notice of such changes or by directly sending you a notification. We encourage you to review this Privacy Notice frequently to be informed of how we are protecting your information.</p>
</div>

<div id="contact"><strong><span data-custom-class="heading_1"><h2>17. How can you contact us about this notice?</h2></span></strong>
<p data-custom-class="body_text">The controller of the personal information described in this notice is the individual who operates Stydra, based in Seoul, Republic of Korea. Stydra is a service run by one person rather than a company, and there is no data protection officer or representative to name.</p>
<p data-custom-class="body_text">If you have questions or comments about this notice, you may email us at <a class="copy-email" href="${SUPPORT_MAILTO}">${SUPPORT_EMAIL}</a>.</p>
</div>

<div id="request"><strong><span data-custom-class="heading_1"><h2>18. How can you review, update, or delete the data we collect from you?</h2></span></strong>
<p data-custom-class="body_text">Based on the applicable laws of your country or state of residence in the US, you may have the right to request access to the personal information we collect from you, details about how we have processed it, correct inaccuracies, or delete your personal information. You may also have the right to withdraw your consent to our processing of your personal information. To request to review, update, or delete your personal information, please visit: <a target="_blank" rel="noopener noreferrer" data-custom-class="link" href="https://stydra.xyz/settings">https://stydra.xyz/settings<span class="sr-only"> (opens in a new tab)</span></a>.</p>
</div>
</div>
`;
