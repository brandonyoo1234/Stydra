// English dictionary — the SOURCE OF TRUTH for i18n keys.
// Every other locale must mirror this shape. Keys are grouped by namespace and
// accessed with dot paths, e.g. t("nav.upload"), t("landing.hero.title").
// Use {name}-style placeholders for interpolation: t("dashboard.greeting", { name })
// A sentence that counts something is a set of forms rather than a string — see
// `Plural` below, and pass the number as `{ count }`.

/**
 * A sentence whose shape depends on how many of something there are.
 *
 * `other` is the form for every count a language doesn't give its own; the rest
 * are the CLDR categories, and which of them a language actually uses is not
 * ours to decide — `Intl.PluralRules` picks, and a form nobody selects is a
 * form nobody should have to write. Japanese, Chinese and Korean never select
 * anything but `other`, so those three write one sentence; the rest write
 * `one` as well. Nothing depends on that sentence being current — "a
 * pluralised key declares exactly the forms its language selects" in
 * tests/i18n.test.ts asks `Intl.PluralRules` per locale, so a new language
 * gets checked against its own rules on the day it arrives.
 *
 * `count` is the variable that drives the choice, always, so a pluralised
 * sentence interpolates `{count}` and not `{n}`.
 */
export type Plural = {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
};

const en = {
  common: {
    // The state of an achievement badge, which the padlock and the
    // grey were carrying on their own. See tests/decorative-emoji.
    locked: "Locked",
    unlocked: "Unlocked",
    skipToContent: "Skip to content",
    // The buttons under a quota refusal (components/UpgradePrompt). The price
    // is on the button on purpose: this is the highest-intent moment in the
    // app, and every other upgrade button already states what it costs —
    // hiding it only here read as having something to hide. Amounts are held
    // to PRICE_USD by tests/price-truth.test.ts in every locale.
    upgradePro: "Upgrade to Pro — $19.99/mo",
    // The same button, when the checkout link carries a discount code: it
    // quotes what the form will actually charge on the first payment instead of
    // the list price the reader would otherwise be surprised out of. {first} is
    // computed by firstPaymentOf() from PRICE_USD and DISCOUNT_PERCENT, never
    // typed — and when DISCOUNT_PERCENT is 0 the caller falls back to the line
    // above, so this key simply stops being rendered rather than lying.
    upgradeProFirst: "Upgrade to Pro — {first} first month",
    // A same-tab line under the quota refusal's button (components/UpgradePrompt),
    // for the reader who wants the whole of Pro before paying for it — the
    // refusal names only the limit it lifts. It opens /upgrade, which is where
    // Max and the free row's numbers live.
    whatProIncludes: "What Pro includes",
    upgradeMax: "Upgrade to Max — $39.99/mo",
    // Max's, for the same reason and with the same fallback: the checkout
    // link carries the discount code whichever plan it sells, so a Max
    // button quoting the list price is surprised out of it on the next screen.
    upgradeMaxFirst: "Upgrade to Max — {first} first month",
    send: "Send",
    examDate: "Exam date",
    packTitle: "Pack title",
    stepHeading: "Step heading",
    stepContent: "Step content",
    conceptTerm: "Concept term",
    conceptDefinition: "Concept definition",
    loading: "Loading…",
    save: "Save",
    saving: "Saving…",
    cancel: "Cancel",
    close: "Close",
    retry: "Try again",
    // w43 dictionary-load-failure: the line shown when this language's own
    // dictionary failed to download, beside common.retry, which reloads. A
    // reader only ever sees it in English, since their own words are what
    // failed; {language} is the language's name in itself (LOCALE_NAMES).
    languageLoadFailed: "Couldn’t load {language}.",
    confirm: "Confirm",
    free: "Free",
    signIn: "Sign in",
    backHome: "Back to home",
    error: "Something went wrong. Please try again.",
    timedOut: "That took too long to answer. Check your connection and try again.",
    dismiss: "Dismiss",
    loadFailed: "We couldn’t load this just now. Check your connection and try again.",
    // components/StudyHeatmap — a grid of 84 unlabelled squares reads as
    // nothing at all, so the whole thing is announced as one image.
    heatmapLabel: {
      one: "Study activity, last {weeks} weeks: {count} day studied.",
      other: "Study activity, last {weeks} weeks: {count} days studied.",
    },
    heatmapDay: "{date}",
    heatmapDayStudied: "{date} — studied",
    heatmapUnknown: "We couldn’t load your study activity. Refresh to try again.",
    // components/UsageMeter, on /upload, /solve and /podcast.
    usedThisMonth: "{used}/{quota} this month",
    // components/NewTabLink — read after the label of any link that opens
    // beside the app instead of navigating it. Every billing and checkout link
    // is one, and none of their labels said so.
    opensNewTab: "(opens in a new tab)",
    // The ad-measurement opt-out on /privacy#choices. Linked from the
    // landing footer and from the one-row footer under /try, which is
    // where the advert's own traffic lands.
    privacyChoices: "Your privacy choices",
    // w34 yearly-offer: the year, one line under the in-app upgrade buttons
    // (components/YearlyAlt.tsx). {price} is lib/plan.ts's yearly price in this
    // file's own price notation; {percent} is what it saves against 12 months.
    orYearly: "or {price}/year — save {percent}%",
  },
  // Contextual upgrade prompt for engaged free users (components/UpgradeNudge).
  nudge: {
    heading: {
      one: "You’ve built {count} pack — you’re in a groove",
      other: "You’ve built {count} packs — you’re in a groove",
    },
    body: "Pro builds {cards} flashcards from the same notes, has no pack limit, takes the monthly cap off the AI tutor and adds deep-dive articles — everything to study faster.",
    cta: "Upgrade to Pro — $19.99/mo",
    ctaFirst: "Upgrade to Pro — {first} first month",
    later: "Maybe later",
    lastFreePack: "This is your last free pack this month. Pro has no pack limit.",
  },
  // Add-to-home-screen banner (components/InstallPrompt).
  pwa: {
    installStydra: "Install Stydra",
    getTheApp: "Get the app",
    iosHint: "Tap Share, then “Add to Home Screen”.",
    installHint: "Add Stydra to your home screen and your due cards are one tap away.",
    // The permission ask at session end. Push is the only return channel
    // that still works, so this block is the one place it is offered.
    remindMe: "Remind me to review",
    remindersOn: "Reminders on",
    remindNotNow: "Not now",
    remindBlocked: "Notifications are blocked in your browser settings.",
    remindFailed: "Couldn’t turn reminders on. Try again?",
    install: "Install",
  },
  nav: {
    home: "Home",
    upload: "Create",
    review: "Review",
    voiceTutor: "Voice Tutor",
    settings: "Settings",
    language: "Language",
    quiz: "Quiz",
    tutor: "Tutor",
    upgrade: "Upgrade",
    sections: "Sections",
  },
  // w37 nav-short-labels — the words under the phone's bottom bar, and only
  // those. Five tabs share a 320 px screen at 51 px each and a label there is
  // one line that cannot wrap, so a word that does not fit gets a shorter one
  // here and keeps its full one in `nav` (the link's accessible name, and
  // every other screen). A word that fits is repeated as it is.
  // tests/nav-labels.test.ts holds each of these to its locale's budget.
  navShort: {
    home: "Home",
    review: "Review",
    upload: "Create",
    quiz: "Quiz",
    tutor: "Tutor",
    upgrade: "Upgrade",
  },
  // The AI tutor chat — desktop sidebar and mobile bottom sheet share this copy.
  tutor: {
    title: "AI Tutor",
    greeting: "Hey! I’m your Stydra AI tutor. Ask me anything about your study material!",
    packsLoaded: { one: "{count} pack loaded", other: "{count} packs loaded" },
    askMeAnything: "Ask me anything",
    packsUnavailable: "Couldn’t reach your packs — tap to retry",
    thinking: "Thinking…",
    suggestQuiz: "Quiz me",
    suggestSummarize: "Summarize my packs",
    suggestFocus: "What should I focus on?",
    speaking: "Speaking…",
    stopSpeaking: "stop",
    listening: "Listening…",
    askAnything: "Ask anything…",
    stopListening: "Stop listening",
    speakQuestion: "Speak your question",
    micNotSupported: "Voice input needs Chrome or Edge",
    collapse: "Collapse tutor",
    expand: "Expand tutor",
    failed: "Something went wrong reaching the tutor. Check your connection and ask again.",
    repliesMeter: "Tutor replies",
    // w58 tutor-quiet-and-too-long: a question over the route's limit, said
    // above the box that still holds it.
    tooLong: "That question is {size} characters and the tutor reads up to {limit}. Trim it and send again.",
  },
  // w66 board-renderer: the tutor whiteboard's name and its controls.
  whiteboard: {
    label: "Whiteboard",
    play: "Play",
    pause: "Pause",
    replay: "Replay from the start",
    previous: "Previous step",
    next: "Next step",
    stepOf: "Step {n} of {total}",
    notToScale: "Not to scale",
    // w67 board-ui: the locked board's line and its link to /upgrade.
    moreSteps: { one: "{count} more step on the whiteboard", other: "{count} more steps on the whiteboard" },
    unlockPro: "Unlock the full whiteboard with Pro",
  },
  landing: {
    nav: {
      howItWorks: "How it works",
      toolkit: "Toolkit",
      pricing: "Pricing",
      faq: "FAQ",
      login: "Log in",
      getStarted: "Get started",
      tryFree: "Try it free",
      tryShort: "Try free",
    },
    hero: {
      eyebrow: "Notes → flashcards + a quiz in about 20 seconds",
      titleLine1: "Stop re-reading.",
      titleStart: "Start ",
      titleHighlight: "remembering.",
      subtitle:
        "Paste notes, PDFs or lectures. Stydra quizzes you until it sticks.",
      ctaPrimary: "Start free",
      ctaSecondary: "Try it free — no account",
      reassurance: "Free plan · No card required",
    },
    badges: { generate: "~20s to generate", streak: "12-day streak kept" },
    /**
     * The subject marquee. Eighteen keys rather than one delimited string
     * because the parity test then names the missing one.
     *
     * Localised, not translated: `s5` is the foreign language a reader of this
     * locale is likely studying (English almost everywhere, Spanish in the
     * English list), and `s17` is exam prep — the MCAT means nothing outside
     * the US, which is most of the eight locales this page is written for.
     */
    subjects: {
      s1: "Biology",
      s2: "Calculus",
      s3: "Organic Chemistry",
      s4: "World History",
      s5: "Spanish",
      s6: "Physics",
      s7: "Psychology",
      s8: "Economics",
      s9: "Anatomy",
      s10: "Statistics",
      s11: "Law",
      s12: "Computer Science",
      s13: "Literature",
      s14: "Neuroscience",
      s15: "Philosophy",
      s16: "Accounting",
      s17: "MCAT prep",
      s18: "Microbiology",
    },
    preview: {
      newPack: "stydra — new pack",
      ready: "ready",
      readingNotes: "reading notes…",
      packGenerated: "pack generated",
      yourNotes: "Your notes",
      notesSample: "The French Revolution began in 1789 as a period of radical political and societal change in France…",
      notesProcessed: "Notes processed — building your pack",
      studyGuide: "Study guide",
      flashcards: "Flashcards",
      packSaved: "Pack saved — quiz & review schedule ready",
      step1: "The causes of the French Revolution",
      step2: "Key events: 1789–1799",
      step3: "Impact on modern democracy",
      c1q: "What triggered the Revolution?", c1a: "Financial crisis + inequality",
      c2q: "When was the Bastille stormed?", c2a: "July 14, 1789",
      c3q: "Who was Louis XVI?", c3a: "The last French king",
      c4q: "What is the Tennis Court Oath?", c4a: "A pledge by the Third Estate",
    },
    how: {
      eyebrow: "How it works",
      title: "From paste to exam-ready in three steps.",
      desc: "No deck-building, no setup, no learning curve. The system does the planning — you just show up and review.",
      step1Title: "Paste anything",
      step1Desc: "Lecture notes, textbook pages, a PDF, a YouTube lecture link. Stydra reads it all.",
      step2Title: "Your pack builds itself",
      step2Desc: "A step-by-step study guide, key concepts and a full set of flashcards — generated in about 20 seconds.",
      step3Title: "Review on schedule",
      step3Desc: "Spaced repetition resurfaces each card right before you’d forget it. Daily review tells you exactly what’s due.",
    },
    toolkit: {
      demoWrong: "B) Mitochondria stores DNA",
      demoWhyLabel: "Why:",
      demoWhy: "your cards say the nucleus stores DNA — mitochondria make ATP.",
      demoHint: "💡 Hint: what’s the derivative of x²?",
      eyebrow: "The toolkit",
      title: "Six tools. One system. Built to make things stick.",
      reviewTitle: "Daily review that plans itself",
      reviewDesc: "Every card you rate is rescheduled with spaced repetition. Open the app and it tells you exactly which cards are due today — across every subject at once.",
      dueToday: "Due today",
      duePack1: "Orgo Ch. 4",
      duePack2: "Microecon",
      duePack3: "Spanish vocab",
      reviewCards: "Review 16 cards",
      tutorTitle: "A tutor that knows your packs",
      tutorDesc: "Not a generic chatbot — it reads your packs and quizzes you back instead of just handing over answers.",
      // Sample exchange shown inside the tutor card.
      demoQ1: "Why does SN2 prefer primary carbons?",
      demoA1: "Think about what blocks the backside attack… what did your Ch. 4 notes say about steric hindrance?",
      demoQ2: "Bulky groups get in the way — so primary is open!",
      quizTitle: "Quizzes that explain",
      quizDesc: "Miss a question and the why is explained instantly — drawn from your own cards, not a generic answer.",
      solverTitle: "Hint-first photo solver",
      solverDesc: "Snap a problem and get a nudge before the answer — so you learn the method, not just the result.",
      audioTitle: "Audio recaps",
      audioDesc: "Any pack becomes a 2-minute spoken recap. Review on the walk to class with your hands in your pockets.",
      weakspotsTitle: "Streaks, XP and weak-spot drilling",
      weakspotsDesc: "Every card you miss lands in your mistake journal so you drill exactly what trips you up. Streaks and a friend leaderboard keep you showing up daily.",
    },
    difference: {
      eyebrow: "The difference",
      title: "Other apps generate. Stydra teaches.",
      desc: "Dumping flashcards on you is the easy part. The hard part is making sure you remember them on exam day — that’s what the rest of the system is for.",
      row1Title: "Explains every wrong answer",
      row1Body: "Miss a quiz question and Stydra explains why — drawing on the cards in your pack. You leave understanding it, not just knowing you were wrong.",
      row1Them: "Most apps mark you wrong and move on.",
      row2Title: "Remembers what you struggle with",
      row2Body: "Hard-rated cards are tracked and resurfaced. Overdue reviews appear automatically. You always know exactly what needs work.",
      row2Them: "Most apps show you the same deck every session.",
      row3Title: "Plans your exam prep",
      row3Body: "Set your exam date and get a day-by-day schedule built around your actual progress and weak spots.",
      row3Them: "Most apps generate content and leave the planning to you.",
    },
    scrollStory: {
      title: "Watch your notes become a system.",
      step1Title: "Paste anything", step1Desc: "Notes, PDFs, a YouTube lecture — drop it in raw.",
      step2Title: "It becomes a system", step2Desc: "Flashcards, a study guide and a quiz build themselves in seconds.",
      step3Title: "Review until it sticks", step3Desc: "Spaced repetition resurfaces each card right before you’d forget it.",
      notesFile: "Your notes — bio_lecture_07.txt",
      chipYt: "lecture recording",
      reading: "reading your notes…", building: "building your pack…", scheduled: "review scheduled",
      studyGuide: "Study guide", dueToday: "Due today", reviewCards: "Review 16 cards",
      streak12: "12-day streak", examReady: "Exam-ready — nothing slips",
      rev1: "Cell respiration", rev2: "Photosynthesis", rev3: "Enzymes",
      c1q: "What is the powerhouse of the cell?", c1a: "The mitochondrion",
      c2q: "Where does glycolysis happen?", c2a: "The cytoplasm",
      c3q: "Products of light reactions?", c3a: "ATP + NADPH",
      c4q: "What is chemiosmosis?", c4a: "H+ gradient drives ATP synthase",
      keepScrolling: "Keep scrolling",
    },
    comparison: {
      eyebrow: "Side by side", title: "Where Stydra is actually different.",
      note: "Compared on publicly listed features, August and September 2026. These tools ship changes constantly — check their own sites for the latest.",
      capability: "Capability",
      // What each cell's tick or dash says, for a reader who gets no pixels.
      // The mark is the entire content of the cell, so without these the whole
      // table is ten rows of a feature name and four cells that say nothing.
      // Read after the row and column headers — "Anki, Spaced repetition, Yes".
      has: "Yes", lacks: "No",
      // Row labels only. Who has what is in lib/comparison.ts, with the date
      // and URL each claim was read from — these used to be booleans sitting
      // next to the text, and they said Anki has no spaced repetition.
      // None of them may read as "only Stydra": which rows are parity and
      // which are ours alone is worked out per rival from `has` there, and it
      // moves at every re-check — the Solvely one took two rows, the Quizlet
      // one took recall. Pretending competitors lack the basics reads as a lie
      // and costs more trust than it wins. A label is also a claim about
      // Stydra, so it says only what the code does: r3 is a chat about what
      // you study, because the tutor answers from your packs' cards and not
      // from the notes they were made from (see lib/pack-source.ts), and r4
      // is a recap of what you study for the same reason: /podcast writes it
      // from the pack's guide, concepts and cards.
      r1: "Notes, flashcards & quizzes from your material",
      r2: "Spaced repetition scheduling",
      r3: "AI chat about what you’re studying",
      r4: "Audio recap of what you’re studying",
      r5: "Free-recall grading — type it from memory, AI marks it",
      r6: "Explains why your wrong answer was wrong",
      r7: "Weak-spots session built from cards you missed",
      r8: "Photo problem solver that hints before it solves",
      r9: "Live voice tutor conversation",
      r10: "Study plan built from your exam dates",
    },
    pricing: {
      eyebrow: "Pricing",
      title: "Start free. Upgrade when it earns it.",
      mostPopular: "Recommended",
      forever: "forever",
      perMonth: "/ month",
      priceFree: "$0",
      pricePro: "$19.99",
      priceMax: "$39.99",
      riskTitle: "Try it risk-free.",
      riskBody: "Not for you? Email us within 7 days of your first payment for a full refund. Cancel any time in Settings → Manage billing — your plan runs to the end of the period you’ve paid for.",
      freeName: "Free", freeDesc: "Everything you need to try the system.", freeCta: "Get started",
      freeF1: "3 study packs per month", freeF2: "10 flashcards per pack", freeF3: "Quizzes with explanations, study guide & key concepts", freeF4: "Spaced repetition & recall practice — type it from memory, graded on meaning", freeF5: "Share packs, friends & the leaderboard", freeF6: "5 photo problem solves a month",
      freeF7: "Export to Anki or Quizlet", freeF8: "10 AI tutor replies a month", freeFirstPack: "Your first pack is built at full Pro size — {cards} cards",
      proName: "Pro", proDesc: "Unlimited packs and an AI tutor that knows what’s in them.", proCta: "Get Pro",
      proF1: "Everything in Free, plus:", proF2: "25 flashcards per pack", proF3: "Unlimited study packs", proF4: "40 photo problem solves a month", proF5: "Unlimited AI tutor replies — text anywhere, live voice in Safari or Chrome", proF6: "Deep-dive articles on any subject you’ve studied",
      maxName: "Max", maxDesc: "Every feature, with our highest limits — including 7 audio recaps a month.", maxCta: "Get Max",
      maxF1: "Everything in Pro", maxF2: "Unlimited flashcards per pack", maxF3: "Audio recaps (exclusive) — read aloud by your device’s built-in voice", maxF4: "Highest usage limits on every AI feature", maxF5: "Unlimited photo problem solves", maxF6: "First access to new features", maxF7: "Priority support",
    },
    faq: {
      eyebrow: "FAQ",
      title: "Before you ask.",
      askPrefix: "Something else on your mind?",
      askLink: "Ask us directly",
      askSuffix: "— we read everything.",
      q1: "Is Stydra really free?",
      a1: "Yes. The Free plan lets you create study packs with flashcards, step-by-step guides, quizzes, XP and streaks — no credit card, ever. You only upgrade if you want more packs and the advanced tools.",
      // Only Stydra's own features, and the one thing checked about the other
      // two: how the export gets into each. Anki imports the CSV as it is;
      // Quizlet's import takes pasted text only, so the cards are copied in
      // (lib/export.ts, /vs/quizlet) — "a file both import" was true of one of
      // them. Before that, this said Quizlet makes you build cards by hand,
      // which Quizlet's own AI generator disproves, and nothing on this page
      // is read from lib/comparison.ts — so a contrast here is a claim nobody
      // checked. tests/comparison.test.ts holds the line.
      q2: "Can I keep using Quizlet or Anki?",
      a2: "Yes — every Stydra pack exports as a CSV file that Anki imports directly, and you can copy its cards into Quizlet’s import box, so your cards can go wherever you already study. Inside Stydra, your notes become a study guide, flashcards and a quiz in one pack; the cards are scheduled with spaced repetition, an AI tutor works from the same cards, and Recall Mode grades what you write from memory against the answer on each card.",
      q3: "Will it work for my subject?",
      a3: "Any subject. Paste your notes, upload a PDF or lecture slides, photograph a page of handwriting, or drop a YouTube lecture link — biology, calculus, law, languages, history, you name it. If you can study it, Stydra can build a pack for it.",
      q4: "Can I cancel anytime?",
      a4: "Any time, and no questions asked. Open Settings → Manage billing in the app and cancel in the billing portal. You keep everything you’ve made, and your plan stays active until the end of the period you’ve paid for.",
      q5: "Is my data private?",
      a5: "Your notes and packs belong to you. They’re never sold and never used to train AI models — they’re only sent to the AI provider that builds your pack. Packs you choose to share are visible only to the people you share them with.",
    },
    finalCta: {
      titleLine1: "Make this your last",
      titleHighlight: "cram week ever.",
      subtitle: "Paste your notes and get flashcards in about 20 seconds. Free, no card.",
      button: "Start studying smarter",
    },
    footer: {
      tagline: "The AI study workspace that turns your notes into a system — and makes it stick.",
      product: "Product",
      accountLegal: "Account & legal",
      feedback: "Feedback",
      privacy: "Privacy",
      terms: "Terms",
      // Under the Privacy and Terms links on the nine translated landing
      // pages, where those two links are new. Both documents are English-only
      // by deliberate decision — see the docblock in components/CopyEmail.tsx
      // — and a reader is owed that before the tap, not after it. Not rendered
      // on the English footer, where it would say nothing.
      legalEnglish: "Our Privacy Policy and Terms of Service are available in English only.",
      copyright: "© 2026 Stydra. All rights reserved.",
      builtFor: "Built for students who want to actually remember.",
      // Under the copyright, on the landing page only. Everything it says is
      // already public in Terms §20 — operated by an individual, based in
      // Seoul, rather than by a company, and email is the only contact
      // channel and reaches that person directly. It deliberately stops
      // there: no name appears in any public document on this site, and
      // publishing the owner's legal name is their decision to make, not a
      // copy decision to make for them.
      maker: "Built in Seoul by one person, not a company. The feedback link reaches me directly.",
    },
  },
  auth: {
    welcomeBack: "Welcome back",
    createAccount: "Create your account",
    email: "Email",
    password: "Password",
    emailPlaceholder: "you@email.com",
    passwordPlaceholder: "Your password",
    forgotPassword: "Forgot password?",
    resetSent: "Check your email for a reset link.",
    forgotNeedsEmail: "Type your email above first, then tap this again.",
    resetSending: "Sending…",
    checkEmail: "Check your email to confirm your account.",
    subtitle: "Sign in or create an account to start studying.",
    // The pack is in this browser, not on the screen behind this form, so
    // the count is the stashed pack's own — a stream that dropped after one
    // card really does leave one. And this was the only signup variant that
    // never said the account costs nothing, which is the half a visitor
    // from an advert is deciding on.
    claimSubtitle: {
      one: "Your {count} card is ready — create a free account to keep it. No card needed.",
      other: "Your {count} cards are ready — create a free account to keep them. No card needed.",
    },
    signupSubtitle: "Create your free account — no card needed.",
    login: "Login",
    loggingIn: "Logging in…",
    // One control carrying the whole sentence, under the signup form: the
    // question and the verb cannot be split across two strings without
    // giving translators a word order they can't fix.
    haveAccount: "Already have an account? Log in",
    signup: "Sign up",
    signingUp: "Signing up…",
    show: "Show",
    hide: "Hide",
    missingFields: "Please enter your email and password.",
    genericError: "Something went wrong",
    errInvalidLogin: "That email and password don’t match an account. Check them, or create an account below.",
    errUnconfirmed: "Confirm your email first — we sent you a link when you signed up.",
    errEmailTaken: "There’s already an account with that email. Log in instead.",
    errWeakPassword: "That password is too easy to guess. Try a longer one.",
    errBadEmail: "That doesn’t look like an email address.",
    errSignupsOff: "New accounts are paused right now. Please try again later.",
    errGoogleOff: "Google sign-in isn’t available right now. Use your email and password instead.",
    errBanned: "This account has been suspended. Email us if you think that’s a mistake.",
    errTooMany: "Too many attempts. Wait a minute, then try again.",
    errTooManyEmails: "We’ve sent that address a lot of email already. Wait a few minutes and try again.",
    errTimeout: "That took too long. Check your connection and try again.",
    // {terms} and {privacy} are replaced with links; word order can differ per language.
    agree: "By signing up, you agree to our {terms} and {privacy}.",
    termsOfService: "Terms of Service",
    privacyPolicy: "Privacy Policy",
    errSamePassword: "That’s the password you already have. Pick a different one.",
    errReauthNeeded: "For security, sign in again before changing this.",
    errSignedOut: "You’ve been signed out. Sign in again to make that change.",
    // auth-way-back: under a failed email sign-in inside an app’s browser, where the Google button is hidden.
    googleInWebview: "Made your account with Google? Google sign-in doesn’t work in this app’s browser — open Stydra in Safari or Chrome, or tap “Forgot password?” on the login form to add a password.",
  },
  /**
   * Setting a new password from an emailed recovery link (/reset-password).
   *
   * The field labels and the validation sentences are not repeated here — the
   * page reads `settings.newPassword`, `settings.confirmPassword`,
   * `settings.passwordsNoMatch` and `settings.passwordMin`, which say exactly
   * the same thing and are already translated. Copying them would only give
   * the two screens somewhere to drift apart.
   */
  reset: {
    title: "Choose a new password",
    subtitle: "Pick one you’ll remember. You’ll be signed in as soon as you save it.",
    checking: "Checking your link…",
    expired: "That link has expired or has already been used. Ask for a new one — it’ll be in your inbox in a minute.",
    askAgain: "Send me a new link",
    // The sentence for a check that never finished — a dropped connection, or
    // a browser that won't say what it has stored. `expired` above is a verdict
    // on the link, and this one is deliberately not: nothing has read it. See
    // lib/recovery-link.ts.
    unchecked: "We couldn’t check your link",
    uncheckedBody: "Something went wrong before we could read it, so we can’t tell you whether it still works. Try again — and check your connection if this keeps happening.",
    save: "Save new password",
    done: "Password changed. You’re signed in.",
    toDashboard: "Go to my dashboard",
    alreadySignedIn: "You’re already signed in",
    alreadySignedInBody: "Setting a password without the old one needs the link we email you, and this page didn’t arrive on one. You can change it in Settings instead — that asks for your current password, and has a button to email you a fresh link if you don’t have it.",
    toSettings: "Go to Settings",
  },
  upload: {
    packsMeter: "Free packs",
    switchToMax: "Switch to Max — prorated",
    switchToMaxHint: "Change plan in your billing portal; unused Pro time is credited.",
    readyTitle: "Your study pack is ready",
    readyCards: { one: "{count} flashcard", other: "{count} flashcards" },
    readySteps: { one: "{count} study step", other: "{count} study steps" },
    readyConcepts: { one: "{count} key concept", other: "{count} key concepts" },
    takeQuiz: "Take a quiz",
    // In the green banner a saved pack lands in. Until this the only way to
    // set a date was under the study guide, the concepts and the whole deck
    // on the pack page, so the countdown, the plan and the reminder email
    // were features almost nobody switched on.
    examPrompt: "Studying for an exam? Add the date for a countdown and a study plan.",
    examSaved: "Exam date saved. Your countdown and study plan are on the pack.",
    examDateFailed: "Couldn’t save the exam date. Try again in a moment.",
    notSavedTitle: "This pack isn’t saved yet",
    /**
     * The stream stopped before the pack did — not the same failure as
     * `notSavedTitle`, which is a pack that generated fine and then failed to
     * insert. The body under both is `error`, so the two only differ in what
     * they name; naming it wrong sends the student to the Retry save button
     * for a problem saving was never going to fix.
     */
    genStoppedTitle: "That pack stopped partway",
    notSavedBody: "It generated fine but didn’t save to My Packs. Your pack is still here — tap retry to save it.",
    retrySave: "Retry save",
    // The not-saved panel when the stream stopped partway (`genStoppedTitle`).
    // Its first button saves the part that arrived, and says so: "Retry save"
    // is for a pack that generated whole and whose insert failed, and read over
    // half a pack it sent students to a save for a problem saving didn't cause.
    // `keepPartial` is the same button when steps or concepts arrived and no
    // card did.
    keepCards: { one: "Keep this card", other: "Keep these {count} cards" },
    keepPartial: "Keep what’s here",
    genStoppedBody: "The connection dropped or the AI stopped before the pack was finished. You can keep what arrived, or try the whole pack again.",
    streamReading: "Reading your material…",
    streamGuide: "Building your study guide…",
    streamConcepts: "Pulling out the key concepts…",
    streamCards: "Writing your flashcards…",
    streamCounts: "{steps} steps · {concepts} concepts · {cards} cards so far",
    errNoContent: "Please add your content first.",
    errQuotaFree: "You’ve used this month’s {quota} free packs (resets on the 1st). Pro has no pack limit — build this one now. Your existing packs are safe.",
    // Where the quota box was, once the plan read says the student has paid
    // from it (lib/paid-return.ts). Names the button, because the pack they
    // paid for is one press away and nothing else on the screen says so.
    nowPaidGenerate: "You’re on {plan} — press “Generate study pack” to build this pack.",
    errSignedOutSave: "You appear to be signed out, so this pack couldn’t be saved. Please sign in and try again.",
    errSignedOutRetry: "You’re signed out — please sign in again, then retry.",
    editSaveFailed: "That edit didn’t save. Tap retry — and check your connection if it keeps failing.",
    newPackConfirm: "Start over? This pack isn’t saved yet",
    errTranscript: "Couldn’t get the transcript for that video.",
    errEmpty: "Generation didn’t return any content. Please try again.",
    errSaveFailed: "Your pack was generated but couldn’t be saved.",
    // Not an error: the pack that arrived is real and is being kept. It just
    // isn't all of one, and the student would otherwise have no way to tell —
    // a short pack looks exactly like a finished pack. Says what to do next,
    // because the fix is theirs and it works: a second pack from the rest.
    noticeTruncated:
      "There was more material than fits in one pack, so this one stops early. What’s here is saved — upload the rest separately for a second pack.",
    // Says what happened and what to do about it in one breath, because this is
    // the first screen of an account somebody made thirty seconds ago for one
    // reason, and the reason isn't on it. "The cards you copied" is not a
    // guess: /try hands them a copy button the moment it can tell the browser
    // won't hold the pack.
    carryLost:
      "Your pack didn’t make it through signup — this browser didn’t keep it. Paste your notes, or the cards you copied, and it rebuilds in a few seconds.",
    // The other carry-over story, and deliberately not `carryLost` above:
    // the pack is still in this browser, it just may not be this account's.
    // A stashed pack has nobody's name on it and this may be a shared or a
    // school computer, so one made before the account existed is not
    // assumed to belong to it. Nothing was lost — the button hands it over.
    carryNotYoursHeading: "That pack was made before you signed in",
    carryNotYours:
      "It was made in this browser without an account, so we can’t confirm it belongs to this one — it wasn’t attached. If it’s yours, copy the cards below and paste them in; it rebuilds in a few seconds.",
    carryCopy: "Copy the cards",
    // In the green banner a free pack just saved into, above the upgrade
    // link. PLAN_CARDS.pro is what the generator is instructed to build
    // for a Pro account from the same notes, so this is a statement of
    // what happened, not a projection.
    proWouldMake: {
      one: "Pro would have made {count} card from these notes.",
      other: "Pro would have made {count} cards from these notes.",
    },
    // The green banner on a brand-new account's first pack, in place of a
    // price. This is the screen after first success, and it used to answer
    // "should I come back and make another one?" with "next time you get 60%
    // less" — before the student had any evidence the first one was worth
    // making. The downgrade is true and it stays in the product; it moves one
    // pack later, to the banner of a pack that is actually 10 cards. The space
    // it leaves is the one thing nothing on this screen said: the cards come
    // back. No count — the number is printed directly above this line.
    firstPackReturns:
      "Rate each card once, and it comes back on the day you’re about to forget it. That’s what tomorrow’s review is built from.",
    untitledPack: "Study Pack",
    myPacks: "My packs",
    heading: "Turn your notes into a study pack",
    headingSub: "Flashcards, study guide, key concepts — generated in seconds.",
    tabNotes: "📝 Paste notes",
    tabYoutube: "▶️ YouTube",
    notesLabel: "Your notes",
    notesPlaceholder: "Paste your lecture notes, textbook excerpts, or study material here…",
    // Under the notes box, for the one press that can destroy typing: an
    // extraction replaces whatever is in the box, and a student who pasted
    // notes and then added a photo of the diagram lost the paste with no sign
    // it had ever been there. Offered only while the extraction is still
    // untouched — the moment they edit it, putting the old notes back would be
    // the same silent loss in the other direction.
    restoreNotes: "Put my notes back",
    // upload-notes-box (w34): a draft put back into the form, the topic offer
    // under a short paste, and the cut for a paste over the ceiling.
    restoredNotes: "Restored your notes from last time.",
    clearRestored: "Clear",
    makeTopicInstead: "Make a pack on “{topic}” instead",
    useFirstChars: { one: "Use the first {count} character", other: "Use the first {count} characters" },
    generateBtn: "Generate study pack →",
    extracting: "Extracting text…",
    // Says what the press does. It used to say "Extract & generate pack →" and
    // it has never generated a pack: it reads the file, fills the notes box and
    // switches to that tab, where Generate is a second press. The two-step is
    // deliberate — extracted text can be the wrong pages, or stop partway, and
    // a free account has three packs a month to spend — so the label is what
    // changes, not the flow.
    extractText: "Get the text →",
    youtubeLabel: "YouTube URL",
    youtubePlaceholder: "https://www.youtube.com/watch?v=...",
    youtubeHint: "Works with videos that have captions/subtitles enabled.",
    fetchingTranscript: "Fetching transcript…",
    readingPdf: "Reading your PDF…",
    fetchingYoutube: "Fetching YouTube transcript…",
    save: "Save",
    clickToEdit: "Click to edit",
    question: "Question",
    answer: "Answer",
    flashcardsHeading: "🃏 Flashcards",
    stepByStepHeading: "📖 Step by step breakdown",
    keyConceptsHeading: "🔑 Key concepts",
    stepLabel: "Step {n}",
    charCount: { one: "{count} character", other: "{count} characters" },
    minChars: "Minimum {min} characters",
    needMore: {
      one: "Add {count} more character — the more material, the better the cards.",
      other: "Add {count} more characters — the more material, the better the cards.",
    },
    tooLong: {
      one: "That’s {count} character too many. Trim it, or split it into a couple of smaller packs — you’ll get sharper cards either way.",
      other: "That’s {count} characters too many. Trim it, or split it into a couple of smaller packs — you’ll get sharper cards either way.",
    },
    // upload-last-saved-pack — the row above the empty form after a reload or
    // Back, naming the pack this tab just saved. Start studying is pack.startStudying.
    savedRow: "“{title}” is saved in your library.",
    savedRowOpen: "Open pack",
  },
  home: {
    goodMorning: "Good morning",
    goodAfternoon: "Good afternoon",
    goodEvening: "Good evening",
    signOut: "Sign out",
    profile: "Profile",
    today: "Today",
    dueHeading: { one: "{count} card ready for review", other: "{count} cards ready for review" },
    firstPackHeading: "Build your first study pack",
    allClearHeading: "All clear — you’re ahead",
    dueStreakSub: "Clear them to keep your {streak}-day streak alive — it takes about {mins} minutes.",
    // w47 home-streak-truth: the same line once it is no longer true as
    // written. Safe is for a student whose day is already on record, held
    // is for the morning after a missed day the grace carried, and the
    // third is the held sentence for the screen with nothing due.
    dueStreakSafeSub: "Today already counts, so your {streak}-day streak is safe. These take about {mins} minutes.",
    dueStreakHeldSub: "You missed yesterday and we held your {streak}-day streak. Clear these today to keep it.",
    keepStreakHeldSub: "You missed yesterday and we held your streak. Nothing is due, so a few minutes on any pack today keeps it.",
    dueNoStreakSub: "Clear today’s queue and start a new streak.",
    firstPackSub: "Paste your notes and watch Stydra turn them into flashcards, a guide and a quiz.",
    aheadStreakSub: "Nothing due right now — get ahead with a new pack in the meantime.",
    aheadNoStreakSub: "Nothing due. Study any pack today to light your streak.",
    // w49 home-back-line: the same two no-streak lines for a student who has
    // studied before and comes back to a streak that ended. See
    // lib/home-hero-sub.ts.
    backDueSub: { one: "Good to see you back. {count} card is waiting. One session starts a new streak.", other: "Good to see you back. {count} cards are waiting. One session starts a new streak." },
    backAheadSub: "Good to see you back. Nothing is due. Study any pack to start a new streak.",
    // w34 home-next-review: the all-clear screen names the next review day
    // and count, and puts that day in a calendar — `comeBack` in
    // app/signed-in-home.tsx.
    nextReviewOn: { one: "Next review: {day} · {count} card", other: "Next review: {day} · {count} cards" },
    calendarReviewTitle: { one: "Stydra review: {count} card", other: "Stydra review: {count} cards" },
    // Shown instead of "all clear" when there is a streak and today has no
    // session in it yet. Not "your streak ends today" — a grace day may still
    // be unspent, and a heading that turns out to be untrue tomorrow teaches a
    // student to ignore this one.
    keepStreakHeading: "Keep your {streak}-day streak going",
    keepStreakSub: "Nothing is due, but a few minutes on any pack keeps the streak alive.",
    keepStreakCta: "Study anyway",
    startReview: "Start review",
    newPackPlus: "+ New pack",
    createFirstPack: "Create your first pack",
    browsePacks: "Browse packs",
    reviewedToday: "reviewed today",
    newestPack: "Your newest pack",
    cardsLabel: { one: "{count} card", other: "{count} cards" },
    quickActions: "Quick actions",
    qaNewPack: "New pack",
    qaDailyReview: "Daily review",
    qaWeakSpots: "Weak spots",
    qaPhotoSolver: "Photo solver",
    momentum: "Momentum",
    dayStreak: "day streak",
    cardsReviewedToday: { one: "{count} card reviewed today", other: "{count} cards reviewed today" },
    nothingReviewed: "Nothing reviewed yet today",
    // home-momentum-truth (w48): the server holds a study day this browser never counted.
    studiedToday: "You studied today",
    packsBuilt: "packs built",
    cardsCreated: "cards created",
    studyActivity: "Study activity",
    xpToNext: "{xp} XP to {level}",
    maxLevel: "Max level reached",
    yourToolkit: "Your toolkit",
    switchToMaxProrated: "Switch to Max — prorated",
    planBannerTitle: "You’re on the Free plan",
    // Under a title about Free, so it names Pro before listing anything — it
    // used to be a bare list that read as what the reader already had. Only
    // what lib/plan.ts gives Pro over Free, and no numbers: nothing is sent
    // into it (tests/pro-has-no-pack-limit.test.ts, tests/pricing-truth.test.ts).
    planBannerSub: "Pro has no pack limit and adds more flashcards per pack, an AI tutor with no monthly cap and deep-dive articles.",
    onProPrefix: "On Pro · want audio recaps and unlimited cards?",
    onProLink: "Switch to Max from your billing portal",
    onProSuffix: "— the unused part of your month is credited automatically.",
    // One line under the greeting on the visit Lemon Squeezy's confirmation
    // button sends a buyer back on (`/?upgraded=1`), and only once the plan
    // read says Pro or Max: never on a guess, never to a free account. Max's
    // second half is settings.onMax's "every feature unlocked".
    upgradedToPro: "You’re on Pro — every pack is yours to build",
    upgradedToMax: "You’re on Max — every pack is yours to build, every feature unlocked",
    // checkout-return-origin: under that line, back to the page Buy was pressed on.
    backToWhereYouWere: "Back to where you were",
    // checkout-pending-home: the same arrival before any read says paid. The
    // first names no plan, because none is confirmed; the second replaces it
    // when the long wait ran out, and is followed by the support address.
    upgradePending: "Payment received — unlocking your plan. This can take a minute.",
    upgradeLate: "Still not unlocked? Reload this page, or email us:",
    tkPacksTitle: "My packs", tkPacksDesc: "Every pack you’ve built, ready to review.",
    tkKnowledgeTitle: "Knowledge map", tkKnowledgeDesc: "Everything you’ve learned, in one view.",
    tkNotesTitle: "Live notes", tkNotesDesc: "Record a lecture, get flashcards back.",
    tkTutorTitle: "AI tutor", tkTutorDesc: "A tutor that knows all your packs.",
    tkDeepDiveTitle: "Deep dive", tkDeepDiveDesc: "Expert-level articles on any topic.",
    tkFriendsTitle: "Friends", tkFriendsDesc: "Study together, keep each other honest.",
    tkLeaderboardTitle: "Leaderboard", tkLeaderboardDesc: "Friendly competition, ranked by XP.",
    tkPodcastTitle: "Podcast recap", tkPodcastDesc: "Any study pack as a 2-minute audio recap.",
    // paid-return-signed-out: /?upgraded=1 opened where nobody is signed in.
    paidSignedOut: "Payment received. The plan is on the account it was bought for — sign in on that account to use it.",
  },
  // The /dashboard route — reached from the "My packs" link after building a
  // pack, so it's on the main path, not a side page.
  dashboard: {
    newPack: "+ New pack",
    examDateFailed: "Couldn’t save the exam date. Try again in a moment.",
    // Streak milestone celebration
    milestoneTitle: "{count}-day streak!",
    milestone100: "You’re in the top 1% of learners. Legendary discipline.",
    milestone30: "A full month of showing up. This is how mastery is built.",
    milestone7: "A whole week strong. The habit is forming.",
    milestoneDefault: "You’re building momentum. Keep it going!",
    milestoneCta: "Keep the streak alive →",
    // streak-milestone-share: the text beside the /try link the milestone
    // dialog's Share sends. Read by a classmate, so it says what Stydra does.
    milestoneShareText: "I just hit a {count}-day study streak on Stydra 🔥 It turns your notes into flashcards — try it free:",
    // Welcome-back hero
    goodMorning: "Good morning",
    goodAfternoon: "Good afternoon",
    goodEvening: "Good evening",
    greetingName: "{greeting}, {name} 👋",
    greetingPlain: "{greeting} 👋",
    todayLabel: "today",
    // Rendered next to a large streak number, so these are the bare unit word.
    dayUnit: { one: "day", other: "days" },
    goalMet: "Daily goal smashed. Your streak is locked in for today.",
    // The same celebration with the second sentence taken off, for the two
    // times the screen can't stand behind it: the day isn't on record, or the
    // read that would say so didn't arrive. The work still happened either way
    // — this counter is the browser's own — so the first sentence stands.
    goalMetOnly: "Daily goal smashed.",
    goalMetNotRecorded: "Daily goal smashed — but today isn’t on record yet, so it may not count towards your streak.",
    // `home.dueHeading` plus what to do about it, and it has to stay that way:
    // both print the same number from `buildReviewQueue`, which is everything
    // scheduled for today AND up to twenty cards the student has never seen.
    // Calling those "due" put a bigger number under the same word the pack
    // badges below use for scheduled cards alone. tests/i18n.test.ts pins the
    // prefix, so the two screens can't drift apart again in any language.
    dueLine: {
      one: "{count} card ready for review. Clear it to hit today’s goal and protect your streak.",
      other: "{count} cards ready for review. Clear them to hit today’s goal and protect your streak.",
    },
    caughtUp: "All caught up — come back tomorrow to keep your streak going.",
    noStreak: "Study any pack today to start your streak.",
    dailyReview: "⚡ Daily Review · {count}",
    weakSpotsCta: "🎯 Weak spots · {count}",
    jumpToPack: "Jump to a pack",
    xpToNext: "{xp} XP to {level}",
    maxLevel: "Max level reached 👑",
    statPacks: "Packs",
    statMastered: "Mastered",
    statTotalCards: "Total cards",
    statBadges: "Badges",
    // Achievements strip
    achievements: "Achievements",
    viewAll: "View all →",
    // badge-moment (w59)
    badgeUnlocked: "Badge unlocked: {title}",
    nextBadge: "Next: {title} · {have} of {goal}",
    // Study activity calendar
    studyActivity: "Study activity",
    dontBreakChain: "🔗 Don’t break the chain",
    less: "Less",
    more: "More",
    studiedOn: { one: "You’ve studied on {count} day.", other: "You’ve studied on {count} days." },
    currentStreak: "Current streak: {count} 🔥",
    startNewStreak: "Study today to start a new streak.",
    firstSquare: "Study any pack to light up your first square.",
    // Pack list header + search
    myPacks: "My packs",
    dueTodayLong: { one: "{count} card due today", other: "{count} cards due today" },
    dueTodayShort: "{count} due",
    totalPacks: "{count} total",
    searchPlaceholder: "Search your packs…",
    // Empty state
    emptyTitle: "Let’s build your first pack",
    emptyBody: "Paste your notes and Stydra turns them into flashcards, a study guide, and a quiz in about 20 seconds.",
    step1: "Paste notes",
    step2: "AI builds your pack",
    step3: "Study & remember",
    emptyCta: "Create your first pack →",
    emptyTime: "Takes about 2 minutes",
    // No search results
    noMatch: "No packs match",
    clearSearch: "Clear search",
    loadIncomplete: "Some of your progress didn’t load, so a few readiness bars may read low. Refresh to try again.",
    loadFailed: "We couldn’t load your dashboard. Check your connection and refresh.",
    // Pack card
    flashcardsCount: { one: "{count} flashcard", other: "{count} flashcards" },
    dueBadge: "{count} due",
    readiness: "Readiness",
    changeExam: "✏️ Change exam date",
    setExam: "📅 Set exam date",
    // Shared with me
    sharedWithMe: "Shared with me",
    sharedBadge: "Shared",
  },
  // Theme picker. Theme names are ordinary words, not brand names, so they get
  // translated — an English-only dropdown inside a localised app reads as a bug.
  /**
   * The exam-date pill, drawn by components/ExamPill.tsx on the dashboard
   * card and again at the top of the pack. It used to be two pills with two
   * sets of strings, and they disagreed — see the note on the component.
   */
  exam: {
    today: "Exam is today!",
    over: "Exam over",
    daysLeft: { one: "Exam in {count} day", other: "Exam in {count} days" },
  },
  themes: {
    label: "Themes",
    switchAria: "Switch theme",
    forest: "Forest",
    ocean: "Ocean",
    dusk: "Dusk",
    ember: "Ember",
    arctic: "Arctic",
  },
  // Pack invite landing page. A viral surface — this is the first Stydra screen
  // a friend of an existing user ever sees, so it must speak their language.
  invite: {
    invalidTitle: "Invalid invite",
    errorTitle: "Couldn’t open this invite",
    expiredTitle: "Invite expired",
    invalidLink: "This invite link is invalid or has expired.",
    expiredLink: "This invite link has expired.",
    revokedLink: "This invitation was withdrawn, or the pack behind it is gone.",
    goToDashboard: "Go to dashboard",
    invitedToStudy: "You’ve been invited to study",
    meta: {
      one: "{count} flashcard · AI quiz included",
      other: "{count} flashcards · AI quiz included",
    },
    previewCount: {
      one: "The first card",
      other: "The first {count} cards",
    },
    previewMore: {
      one: "and {count} more card",
      other: "and {count} more cards",
    },
    previewRest: "Joining gives you the whole pack — every card, the AI quiz, and your own progress, tracked separately.",
    ownPack: "This is your own pack",
    openPack: "Open pack →",
    alreadyAccess: "You already have access to this pack",
    joining: "Joining…",
    joinPack: "Join pack",
    joinFree: "Create a free account",
    redirectNote: "You’ll come straight back to this invite",
  },
  // Public shared-pack page (/share/[share_id]) — reached by people who may
  // never have seen Stydra, so it carries its own conversion copy.
  share: {
    signUpFree: "Sign up free",
    loadingPack: "Loading pack…",
    notFound: "This pack doesn’t exist or has been removed.",
    loadError: "We couldn’t load this pack just now. The link is probably fine — try again in a moment.",
    goToStydra: "Go to Stydra",
    sharedPack: "Shared study pack",
    createFreeAccount: "Create free account",
    logIn: "Log in",
    flashcardCount: { one: "{count} flashcard", other: "{count} flashcards" },
    myDashboard: "My dashboard",
    saveIntro: "Save this pack to your account to quiz yourself and review it on a schedule.",
    saveToMyPacks: "Save to my packs",
    openMyCopy: "Open my copy",
    saveFailed: "We couldn’t save this pack just now. The link is fine — try again in a moment.",
    ctaTitle: "Turn your own notes into a pack like this",
    ctaBody: "Paste notes, a PDF, or a YouTube lecture — get flashcards, a quiz and a study guide in seconds. Free, no card.",
    ctaButton: "Make my own pack — free",
    /**
     * The one line on this page addressed to the person who sent the link.
     *
     * "Opened", not "classmates" and not "people": the count behind it is raw
     * opens with no dedupe table behind them, so the same reader twice is two.
     * See lib/shared-pack.ts. The owner's own visits are the one thing it
     * excludes, because those are the ones that would make it a lie — you open
     * your own link to check it worked.
     */
    linkOpens: { one: "Your link has been opened {count} time", other: "Your link has been opened {count} times" },
    clickToSeeQuestion: "Click to see question",
  },
  // Route-level error boundary (app/error.tsx). Kept tiny and self-contained:
  // this copy has to work when the rest of the page tree has already failed.
  /**
   * The page that shows a finished pack to somebody who hasn't started
   * anything — app/example/page.tsx. Every word here describes an artifact
   * that already exists in this repo; nothing on that page is a claim about
   * other people, because the landing page promises there are no invented
   * reviews and that has to keep being true.
   */
  example: {
    eyebrow: "A sample pack",
    title: "This is what Stydra gives back",
    intro: "Nothing on this page was written for it. These are the notes, and this is the pack Stydra made out of them — the same one the demo builds. Read all of it, flip every card, then decide whether to paste anything of your own.",
    notesHeading: "What went in",
    notesCaption: "Four paragraphs of biology notes, pasted exactly as they are.",
    packHeading: "What came back",
    packCaption: "Written from the text above, not from a question bank.",
    counts: "{steps} guide steps · {concepts} key concepts · {cards} flashcards",
    cardsHeading: "Flashcards",
    guideHeading: "Study guide",
    conceptsHeading: "Key concepts",
    ctaHeading: "Now try it on something you actually have to learn",
    cta: "Paste your own notes",
    ctaNote: "Free, and the demo doesn’t ask for an account.",
    heroLink: "Or look at a finished pack first",
  },
  notFound: {
    title: "This page didn’t stick.",
    body: "The page you’re looking for doesn’t exist or has moved. Your packs are safe — head back and keep studying.",
    sharedBody: "Whoever shared it may have taken it down, or the link may have been cut short when it was copied. You can still turn your own notes into a pack — it opens without an account.",
    myPacks: "My packs",
  },

  errors: {
    title: "Something went wrong.",
    // Read by app/error.tsx and copied verbatim into app/global-error.tsx, so
    // this is the sentence a student gets when a render threw. All that trigger
    // knows is that something threw: it inspected no write, so it may not
    // report on one. It used to promise "your packs and progress are saved —
    // nothing was lost" over a session whose card ratings had just failed to
    // save, which is the one moment that promise is both loudest and wrong.
    // The conditional is the whole claim, word for word as app/offline/page.tsx
    // already puts it — the other generic failure surface, which knows exactly
    // as little. See tests/crash-claim.test.ts.
    body: "Stydra hit an unexpected error. Work that finished saving is still on the server.",
    retry: "Try again",
    myPacks: "My packs",
    reference: "Reference",
    // Failures the server never got to describe — the request died in transit,
    // at the platform edge, or before a route ran. See lib/api-response.ts.
    tooLarge: "That’s too big to send in one go. Split it into smaller files — a chapter or a lecture each.",
    timeout: "That took too long and timed out. Try again in a moment — if it was a lot at once, splitting it in two helps.",
    busy: "Too many requests at once. Wait a minute and try again.",
    serverDown: "Stydra couldn’t be reached just then. Try again in a moment.",
    offline: "You look offline. Check your connection and try again.",
    badRequest: "That didn’t send properly. Try again.",
    // Last-resort fallback for a call that failed with nothing to say about it.
    failed: "That didn’t work. Please try again.",
    // Failures the server DID describe, matched by the `code` it sends — see
    // CODE_KEYS in lib/api-response.ts. The English here restates the route's
    // own sentence; the point of the key is that no other locale has to read
    // English at the moments that matter most.
    quotaSolveFree:
      "You’ve used all {quota} free problem solves this month. Pro gives you {pro} solves a month — your packs and progress stay exactly as they are.",
    quotaSolvePlan:
      "You’ve reached this month’s {quota} problem solves on Pro. Upgrade to Max for unlimited.",
    quotaChatFree:
      "You’ve used all {quota} free tutor replies this month. Upgrade to Pro for unlimited tutoring — your packs and progress stay exactly as they are.",
    quotaPodcast: "You’ve used all {quota} audio recaps for this month. Resets on the 1st.",
    rateBurst: "You’re going a bit fast — wait a few seconds and try again.",
    rateMonth:
      "You’ve reached this month’s fair-use limit for this feature. It resets on the 1st — reach out if you genuinely need more.",
    // The AI call itself failed. Deliberately says nothing about the provider
    // or our account with it — see lib/ai-error.ts.
    aiBusy: "The AI is at capacity right now. Give it a minute and try again.",
    aiUnavailable: "Couldn’t reach the AI just now. Try again in a moment.",
    aiEmpty: "The AI came back empty. Try that once more — it usually works on a second go.",
    // The pack ran out of room before a single part of it closed, so there is
    // nothing to keep and the generation has been given back. Distinct from
    // upload.noticeTruncated, which is the half-a-pack case: that one is saved.
    packTruncated:
      "There was too much material to turn into a pack. Try a shorter section — a chapter or a lecture at a time works best.",
    answerTruncated:
      "The answer was cut off before it finished. Try again, or narrow the topic so it fits.",
    // Not an error and not a refusal: the answer IS on screen, and it stops
    // mid-thought. Every prose route keeps what it got — half a worked
    // solution is still worth reading, and the retry lands on the same
    // ceiling — so the only thing owed is saying so. One sentence for six
    // screens, with no advice past "try again", because what would actually
    // help differs per feature and wrong advice is worse than none.
    partialAnswer:
      "This stops partway through — there was more to say than there was room for. Try again if you need the rest.",
    proRequired: "That’s a Pro feature. Upgrade to unlock it.",
    maxRequired: "That’s a Max feature. Upgrade to unlock it.",
    fileTooLarge: "“{name}” is too large. Keep files under {limit} MB.",
    photoTooLarge:
      "That photo is too large. Keep it under {limit} MB — a normal phone photo of one page is well within that.",
    tooManyPhotos: "Up to {max} photos at a time, please.",
    unsupportedImage: "Unsupported image format: {format}. Please use JPG, PNG, GIF or WebP.",
    unsupportedDoc:
      "Unsupported file. Upload a .pptx or .docx — older .ppt and .doc files aren’t supported, so re-save them from PowerPoint or Word.",
    photoUnreadable:
      "We couldn’t read enough text from that photo. Try better lighting, or get closer to the page.",
    pdfTooLarge:
      "That PDF is {size} MB — too large to read in one go. Split it by chapter, or upload the pages you’re actually studying.",
    pdfScanTooLarge:
      "This PDF has no selectable text, so we’d need to read it as images — but it’s too large for that. Keep scans under {limit} MB, or upload the pages as photos.",
    pdfNoText:
      "We couldn’t find any readable text in that PDF. If it’s a scan, try a clearer copy or paste the text directly.",
    pdfUnreadable:
      "This PDF has no selectable text and we couldn’t read it as images. Please try again, or paste the text directly.",
    // pdf-locked (w54): a file no retry can fix, said as what it is.
    pdfLocked:
      "This PDF is password-protected. Open it, print or export it to a new PDF without the password, and upload that.",
    pdfInvalid:
      "This file isn’t a readable PDF. It may be empty or damaged. Download or export it again, then upload it.",
    docUnreadable:
      "We couldn’t read that file. If it was renamed from an older .ppt or .doc, open it and re-save as .pptx or .docx.",
    docNoText:
      "There’s almost no text in that file — if the slides are mostly images, screenshot them and upload as photos instead.",
    transcriptFailed:
      "Couldn’t fetch the transcript. The video may be private, have captions disabled, or YouTube may be rate limiting. Try another video, or paste the transcript manually.",
    // 401 — the session went away mid-session. The refresh token was revoked,
    // or a sign-out on another device landed. Nothing the student did.
    signedOut: "You’ve been signed out. Sign in again to pick up where you left off.",
    textMissing: "There’s nothing to work with yet — add your material and try again.",
    textTooLong:
      "That’s a lot of material — {size} characters, and the limit is {limit}. Split it into a few smaller uploads and you’ll get better packs anyway.",
    // A pack asked for by topic, with a topic outside the range /upload's box
    // allows. Says the range, because that is the whole fix.
    topicLength: "A topic needs {min} to {max} characters — name the subject, chapter or exam you’re studying.",
    noFile: "No file came through. Pick it again and retry.",
    noImage: "No photo came through. Take or pick it again and retry.",
    badYoutubeUrl:
      "That doesn’t look like a YouTube link. Copy the URL straight from the address bar or the Share button.",
    docTooComplex:
      "That file unpacks to far more data than a study pack can use. If it’s a real document rather than a corrupt one, split it into smaller files.",
    deleteFailed:
      "Your account couldn’t be deleted just then. Try again in a moment — nothing was removed.",
    // w56 ai-down-notice: drawn under errors.aiUnavailable / errors.aiBusy on
    // /upload, and only when /api/health/ai itself has answered "down".
    aiDownNote: "This is on our side, not your connection. This try was not counted against your plan, what you entered is still here, and your saved cards still work.",
    // w57 outage-screens: the same line for the tutor sheet, /solve and the
    // voice tutor, where nothing was typed into a box that could be lost.
    aiDownShort: "This is on our side, not your connection. It was not counted against your plan, and your saved cards still work.",
  },
  settings: {
    title: "Settings",
    backToProfile: "← Profile",
    // Language section
    language: "Language",
    languageHint: "Changes the whole app. Your study packs are also generated in this language.",
    // Profile
    profile: "Profile",
    changePhoto: "Change photo",
    photoHint: "JPG, PNG, WebP or GIF, up to {mb}MB",
    username: "Username",
    save: "Save",
    saving: "Saving…",
    // Account
    account: "Account",
    emailAddress: "Email address",
    update: "Update",
    currentPassword: "Current password",
    currentPasswordPlaceholder: "Enter current password",
    newPassword: "New password",
    newPasswordPlaceholder: "Enter new password",
    confirmPassword: "Confirm new password",
    confirmPasswordPlaceholder: "Confirm new password",
    forgotLink: "Forgot your password? Send reset email →",
    // Notifications
    notifications: "Notifications",
    studyReminders: "Study reminders",
    studyRemindersHint: "A daily nudge when you have flashcards due. Turning this off stops both the email and the notifications below.",
    remindersFailed: "That didn’t save — your reminder setting is unchanged. Check your connection and try again.",
    pushReminders: "Notifications on this device",
    pushRemindersHint: "The same nudge, on your phone or desktop, without waiting for an email to arrive.",
    pushTurnOn: "Turn on",
    pushOn: "On",
    pushUnsupported: "This browser can’t show notifications.",
    pushFailed: "That didn’t work — notifications are still off. Check your connection and try again.",
    // Subscription
    subscription: "Subscription",
    freePlan: "Free plan",
    proPlan: "Pro plan",
    maxPlan: "Max plan",
    upgradeBlurb: "Upgrade to unlock more packs, flashcards and deep dives.",
    upgradePro: "Upgrade to Pro — $19.99/mo",
    upgradeMax: "Upgrade to Max — $39.99/mo",
    onPro: "You’re on Pro. Switch to Max, update your card, or cancel from your billing portal — plan changes are prorated automatically.",
    onMax: "You’re on Max — every feature unlocked. Manage your card or cancel anytime from your billing portal.",
    manageBilling: "Manage billing",
    billingHint: "On the billing page, enter the email you paid with to get a secure sign-in link.",
    // Feedback
    feedbackTitle: "Have feedback?",
    feedbackHint: "Found a bug or want a feature? We read everything.",
    sendFeedback: "Send feedback",
    // Danger zone
    // /privacy promises the reader a copy of their data and points them
    // here, where the only control for it used to be the delete button.
    dataTitle: "Your data",
    dataBlurb: "Download everything in your account — packs, cards, review history, exam dates and deep dives — as one file.",
    downloadData: "Download a copy",
    preparingData: "Preparing…",
    dataReady: "Downloaded.",
    dataFailed: "Couldn’t build the file. Try again.",
    dataPartial: "Part of your data couldn’t be read, so this copy is incomplete. Try again in a moment.",
    dangerZone: "Danger Zone",
    dangerBlurb: "Permanently delete your account and all your data. This cannot be undone.",
    cancelBillingFirst: "Deleting your account does not cancel a Stydra subscription — and once it’s gone, you can’t reach the billing page from here. If you have one, cancel it first:",
    deleteOnceCancelled: "Already cancelled, or never subscribed? Press “Yes, delete everything” again to close your account.",
    deleteMyAccount: "Delete my account",
    leaveReasonPrompt: "Before you go — anything we could’ve done better?",
    optional: "(optional)",
    leaveReasonPlaceholder: "What made you leave?",
    typeDeletePrompt: "Type {word} to confirm",
    typeDeletePlaceholder: "Type DELETE",
    deleting: "Deleting…",
    confirmDelete: "Yes, delete everything",
    // Toasts / validation
    emailConfirmSent: "Confirmation sent to your new email. Check your inbox!",
    enterCurrentPassword: "Please enter your current password.",
    enterNewPassword: "Please enter a new password.",
    passwordsNoMatch: "Passwords don’t match.",
    passwordMin: "Password must be at least 6 characters.",
    passwordMustDiffer: "New password must be different from current.",
    currentPasswordWrong: "Current password is incorrect.",
    passwordUpdated: "Password updated successfully!",
    resetEmailSent: "Password reset email sent to {email}. Check your inbox!",
    usernameMin: "Username must be at least 3 characters.",
    usernameMax: "Username must be under 20 characters.",
    usernameCharset: "Only letters, numbers and underscores.",
    usernameTaken: "That username is already taken.",
    usernameUpdated: "Username updated!",
    enterUsername: "Please enter a username.",
    usernameFailed: "Couldn’t save your username. Please try again.",
    avatarTooBig: "That picture is over {mb}MB. Pick a smaller one.",
    avatarWrongType: "That’s not a picture we can use. Try a JPG, PNG, WebP or GIF.",
    avatarFailed: "Couldn’t upload that picture. Please try again.",
    deleteFailed: "Couldn’t delete your account. Please try again or contact support.",
  },
  voiceTutor: {
    noPacksYet: "No packs yet — create one to study with your tutor.",
    packPickerAria: "Choose which pack to study",
    generalNoPack: "General — no specific pack",
    title: "Voice Tutor",
    needsBrowser: "Voice Tutor needs Safari or Chrome",
    needsBrowserBody: "This browser can’t do live speech recognition. Open Stydra in Safari or Chrome to talk to your tutor.",
    textTutorHere: "The text AI tutor works here.",
    openTextTutor: "Open the text AI tutor",
    lectureMode: "Lecture Mode",
    generalPack: "General — no specific pack",
    tapToStart: "Tap the button to talk",
    speakAnytime: "Speak anytime to ask a question or say “next”",
    tapToInterrupt: "Tap the button or speak to interrupt",
    tapToStopSpeaking: "Stop the reply",
    tapToRetry: "Open the microphone again",
    tapToEndSession: "End the session",
    waitingForAnswer: "Waiting for the tutor’s answer",
    noVoice: "No voice available for this language — read the reply above.",
    noResponse: "Sorry, I couldn’t get a response.",
    wentWrong: "Something went wrong. Tap to try again.",
    notSupported: "Speech recognition not supported in this browser",
    micError: "Mic error — tap to retry",
    endSession: "End session",
    startingLecture: "Starting lecture…",
    lectureUnavailable: "That lecture couldn’t start — pick a pack above, then tap the button.",
    thinking: "Thinking…",
    listening: "Listening…",
    // w68 voice-tutor-layout
    stageIdle: "Ask your question out loud. The answer and the whiteboard appear here.",
    conversation: "Conversation",
  },
  podcast: {
    play: "Play",
    pause: "Pause",
    stop: "Stop",
    restart: "Restart",
    myPacks: "My packs",
    wallFeature: "Podcast Recap",
    wallDesc: "Turn your study packs into audio recaps you can listen to while walking, commuting, or relaxing. Available exclusively on the Max plan.",
    title: "Podcast Recap",
    subtitle: "Turn any study pack into a 2-3 minute audio recap you can listen to anywhere.",
    choosePack: "Choose a pack to listen to:",
    noPacks: "No packs yet.",
    createPackFirst: "Create a pack first",
    packRecapMeta: { one: "{count} flashcard · ~2 min recap", other: "{count} flashcards · ~2 min recap" },
    generating: "Generating your podcast…",
    writingScript: "Writing your recap script…",
    goBack: "Go back",
    nowPlaying: "Now playing",
    paused: "Paused",
    betaVoiceMeta: "Beta voice · ~2-3 min recap",
    minRange: "~2-3 min",
    betaVoiceChip: "🎧 Beta voice",
    betaTitle: "Voice quality is in beta.",
    betaBody: "Right now recaps use your device’s built-in voice.",
    scriptLabel: "Script",
    chooseAnother: "← Choose another pack",
    studyThisPack: "Study this pack",
    noAudio: "Your browser doesn’t support audio playback.",
    noVoice: "Your browser has no voice for this language, so the recap can’t be read aloud. The script below is the full recap.",
    // podcast-store — the two buttons on a pack that already has a recap on
    // this device: replay it for nothing, or spend one of the month's on another.
    listenAgain: "Listen again",
    newRecap: "New recap",
    // podcast-voice-precheck-lang — the same verdict as noVoice, said before a
    // recap is written or Max is bought, when there is no script below yet.
    noVoiceHere: "Your browser has no voice for this language, so a recap can’t be read aloud here. It needs a browser or device that has one.",
  },
  notes: {
    myPacks: "My packs",
    title: "Live Notes",
    subtitle: "Record your lecture. Stydra transcribes it and turns it into flashcards automatically.",
    notSupported: "Browser not supported",
    notSupportedSub: "Live Notes requires Chrome or Edge. Please open Stydra in Chrome to use this feature.",
    recordingInProgress: "Recording in progress…",
    stopRecording: "⏹ Stop recording",
    recordingStopped: "Recording stopped",
    readyToRecord: "Ready to record",
    generateOrContinue: "Generate your study pack or continue recording",
    clickToStart: "Click to start recording your lecture",
    startRecording: "🎙️ Start recording",
    liveTranscript: "Live transcript",
    generatingPack: "Generating study pack…",
    generatePack: "✨ Generate study pack",
    clear: "Clear",
    savedToLibrary: "Saved to your library",
    notSaved: "Your pack couldn’t be saved to your library. Your transcript is still here — try saving again.",
    /**
     * The connection went while the pack was still arriving.
     *
     * Not `upload.noticeTruncated`, which is the model reaching its ceiling —
     * an outcome, and a complete one. This is a pack that was interrupted, and
     * the cards below it are the ones that made it across. It says the
     * transcript is still here because it is: the draft is deliberately not
     * cleared on this path, since half a pack means the rest of the lecture is
     * still only in it.
     */
    noticeCutOff: "The connection dropped before your pack was finished. What arrived is below — your transcript is still here, so you can make the rest again.",
    saveAgain: "Save to library",
    saving: "Saving…",
    openPack: "Open pack",
    newRecording: "New recording",
    discardConfirm: "Throw this away? None of it is saved anywhere else",
    studyGuide: "📖 Study guide",
    step: "Step {n}",
    keyConcepts: "🔑 Key concepts",
    flashcards: "🃏 Flashcards ({count})",
    noTranscript: "No transcript to generate from.",
  },
  solve: {
    solvesMeter: "Photo solves",
    myPacks: "My packs",
    title: "Problem Solver",
    subtitle: "Upload a photo of any problem. Get a hint first — then reveal the full solution when you’re ready.",
    dropPhoto: "Drop your photo here",
    orBrowse: "or click to browse your files",
    supports: "Supports {formats}",
    takePhoto: "📷 Take a photo with camera",
    worksWith: "Works with:",
    w1: "Math equations", w2: "Science problems", w3: "History questions", w4: "Biology diagrams",
    w5: "Chemistry formulas", w6: "Essay prompts", w7: "Physics problems", w8: "Any subject",
    analyzing: "Analyzing…",
    analyzeProblem: "Analyze problem →",
    clear: "Clear",
    yourHint: "Your hint",
    thinkFirst: "Think about this first before revealing the solution.",
    seeSolution: "👁 See full solution",
    fullSolution: "Full solution",
    tryAnother: "↩ Try another problem",
    // solve-to-pack
    makePack: "Make flashcards on {subject}",
    loadError: "Could not load image. Please try a different photo.",
    problemImageAlt: "The problem you uploaded",
  },
  deepdive: {
    loadFailed: "We couldn’t load your subjects just now. Check your connection and try again.",
    loading: "Loading…",
    myPacks: "My packs",
    wallFeature: "Deep Dives",
    wallDesc: "Get expert-level AI articles on any topic you’ve studied. Available on Pro and Max plans.",
    title: "Deep dive",
    fallbackTitle: "Deep dive: {title}",
    notSaved: "This deep dive couldn’t be saved to your library. You can read it now, but it won’t be here after a reload.",
    subtitle: "Go beyond the basics. Pick a subject and get a simple, expert-level explanation.",
    noSubjects: "No subjects yet — create a pack first.",
    createFirstPack: "Create first pack",
    exploreSubjects: "Explore subjects",
    savedDives: "Saved dives ({count})",
    conceptsCount: { one: "{count} concept", other: "{count} concepts" },
    readSaved: "Read saved dive →",
    deepDiveArrow: "Deep dive →",
    noSaved: "No saved dives yet.",
    writing: "Writing your deep dive on {name}…",
    backToSubjects: "← Back to subjects",
    regenerate: "Regenerate",
    failed: "Couldn’t write that deep dive. Please try again in a moment.",
    noTopics: "There’s nothing readable in that pack to write about. Open it and check its cards.",
    studyFlashcards: "Study flashcards →",
  },
  feedback: {
    back: "← Back",
    typeIdea: "💡 Idea",
    typeBug: "🐞 Bug",
    typeLove: "💚 Love it",
    typeOther: "💬 Other",
    writeFirst: "Please write a message first.",
    notSetUp: "Feedback isn’t set up yet on the server.",
    couldntSend: "Couldn’t send that. Check your connection and try again.",
    typeLabel: "What’s this about?",
    messageLabel: "Your feedback",
    emailLabel: "Your email (optional)",
    thankYou: "Thank you",
    thankYouSub: "Genuinely — every note shapes what we build next. We read all of it.",
    backToStudying: "Back to studying",
    sendAnother: "Send another",
    title: "Send us feedback",
    subtitle: "Found a bug, want a feature, or just have a thought? Tell us — it goes straight to the team.",
    placeholder: "What’s on your mind?",
    emailPlaceholder: "Your email (optional, if you’d like a reply)",
    sending: "Sending…",
    send: "Send feedback",
  },
  knowledge: {
    myPacks: "My packs",
    profile: "Profile",
    title: "Everything I know",
    subtitle: "Your entire learning journey in one place.",
    loading: "Loading…",
    levelStat: "Level · {name}",
    progressTo: "Progress to {name}",
    maxLevel: "Max level",
    noSubjects: "No subjects yet — create your first pack to start building your knowledge map.",
    createFirstPack: "Create first pack",
    yourSubjects: "Your subjects",
    conceptsCount: { one: "{count} concept", other: "{count} concepts" },
    addNewSubject: "Add new subject",
  },
  leaderboard: {
    friends: "Friends",
    title: "Leaderboard",
    subtitle: "You and your friends, ranked by XP.",
    loading: "Loading leaderboard…",
    noFriends: "No friends yet",
    noFriendsSub: "Add friends to see how you rank against each other.",
    findFriends: "Find friends",
    you: "You",
    rank: "Rank {rank}",
    levelPacks: { one: "{level} · {count} pack", other: "{level} · {count} packs" },
    footer: "{xp} XP per flashcard created · Add more friends to grow the leaderboard",
  },
  upgradeWall: {
    isFeature: "{feature} is a {plan} feature",
    switchMax: "Switch to Max — prorated",
    proPortalBlurb: "You’re on Pro, so don’t buy a second subscription — open your billing portal, choose “Change plan” and pick Max. The unused part of your Pro month is credited automatically.",
    paidPortal: "Manage billing",
    paidPortalBlurb: "You’re already subscribed, so don’t buy a second one — open your billing portal to change or cancel your plan there.",
    upgradePro: "Upgrade to Pro — $19.99/mo",
    upgradeProFirst: "Upgrade to Pro — {first} first month",
    upgradeMax: "Upgrade to Max — $39.99/mo",
    upgradeMaxFirst: "Upgrade to Max — {first} first month",
    backToHome: "Back to home",
  },
  // The /upgrade page — the in-app pricing screen. The plan cards themselves
  // reuse landing.pricing.*, so the two tables cannot drift apart; these are
  // only the strings the signed-in framing needs.
  upgrade: {
    title: "Unlock the full study system",
    subtitle: "Cancel any time — everything you’ve built stays.",
    currentPlan: "Your current plan",
    anchor: "Pro is unlimited study packs, {cards} flashcards each, plus an AI tutor with no monthly cap — text anywhere, live voice in Safari or Chrome. {price} a month, less than one hour with a tutor.",
    trustShort: "7-day refund on your first payment. Cancel any time in Settings → Manage billing, or through Lemon Squeezy.",
    paymentTrust: "Payments are handled securely by Lemon Squeezy — we never see your card number. Taxes are calculated at checkout. {terms} · {privacy}",
    // One line under the plan cards on /upgrade and on both landing pricing
    // sections, linking to /terms#fair-use. Every card there says "Unlimited",
    // and the terms paragraph that bounds it was a page away with nothing
    // pointing at it. Each locale reuses its own words for "unlimited" (the
    // Pro card's) and "fair use" (errors.rateMonth, the refusal a student
    // would actually meet), so the note and the limit share one name.
    fairUseNote: "Unlimited plans are subject to fair use.",
    // Two sentences about one discount, because two surfaces know different
    // amounts. `discountLine` names only the percentage: components/CheckoutTrust.tsx
    // sits under every wall, nudge and prompt, where the plan being sold is not
    // always settled, and a percentage is true of both paid plans at once.
    // `firstMonth` is the stronger sentence and needs to know which plan it is
    // about, so it is /upgrade's, where each card is a plan: {first} is
    // PRICE_USD[plan] less DISCOUNT_PERCENT, computed at the call and never
    // typed here — a literal would be a lie in ten languages the day the price
    // moves. tests/price-truth.test.ts holds the computation to both tables.
    firstMonth: "First month {first} — {percent}% off, applied automatically at checkout.",
    discountLine: "First month {percent}% off — applied automatically at checkout.",
    // `discountLine` again, plus the one fact a first-payment button leaves out:
    // what month two costs. CheckoutTrust prints this instead of `discountLine`
    // whenever the button above it states the first payment, so the two prices a
    // reader needs are never more than one line apart and never on the same
    // control. {price} is the plan's own list-price key, so it stays in the
    // locale's own notation and tests/price-truth.test.ts still holds it.
    discountThen: "First month {percent}% off — applied automatically at checkout. {price} a month after that.",
    firstYear: "First year {first} — {percent}% off, applied automatically at checkout.",
    billingMonthly: "Monthly",
    billingYearly: "Yearly",
    yearlyNote: "{total} billed once a year — save {percent}%",
    freeStrip: "You’re on Free: {packs} study packs a month, {cards} flashcards each.",
    freeStripOut: "Free: {packs} study packs a month, {cards} flashcards each — and your first pack is {first} cards.",
    payer: {
      copy: "Copy the payment link",
      copied: "Payment link copied",
      failed: "Copy failed — select the link below and copy it",
      note: "Someone else can pay from their own phone: the link opens this plan’s checkout and is tied to your account, so the plan lands here.",
    },
    // w56 ai-down-notice: one line above the plan cards while /api/health/ai
    // answers "down". The checkout stays as it is; this says it first.
    aiDownNote: "Making new packs, quizzes and tutor answers is paused on our side right now. Saved cards still work. You can subscribe now or wait until it is back.",
  },
  friends: {
    leaderboard: "🏆 Leaderboard",
    myPacks: "My packs",
    noUsername: "No username set",
    title: "Friends",
    subtitle: "Study together and see what your friends are learning.",
    tabFriends: "Friends ({count})",
    tabRequests: "Requests",
    tabRequestsCount: "Requests ({count})",
    findFriends: "Find friends",
    requestFailed: "Couldn’t send that friend request. Try again in a moment.",
    actionFailed: "That didn’t go through. Try again in a moment.",
    loading: "Loading…",
    noFriends: "No friends yet.",
    remove: "Remove",
    pendingSent: "Pending requests sent",
    pending: "Pending",
    noRequests: "No pending requests.",
    accept: "Accept",
    decline: "Decline",
    searchPlaceholder: "Search by username…",
    searching: "Searching…",
    search: "Search",
    friendsStatus: "Friends",
    addFriend: "Add friend",
    searchFailed: "Couldn’t run that search. Try again in a moment.",
    noResults: "No one found with that username.",
    invite: "Invite a classmate",
    // Sent in the student's own name, to somebody who has never heard of
    // Stydra, and followed by a link to /try — so it says what the link does
    // and that no account stands in front of it.
    inviteText: "I’ve been turning my notes into flashcards with Stydra. Paste yours in and try it — no account needed.",
    inviteCopied: "Invite copied — paste it into a chat",
  },
  profile: {
    settings: "⚙️ Settings",
    myPacks: "My packs",
    loading: "Loading profile…",
    clickToChangePhoto: "Click to change photo",
    usernamePlaceholder: "Enter username",
    usernameMin: "Username must be at least 3 characters.",
    usernameMax: "Username must be under 20 characters.",
    usernameCharset: "Only letters, numbers and underscores.",
    usernameTaken: "That username is already taken.",
    usernameFailed: "Couldn’t save your username. Please try again.",
    enterUsername: "Please enter a username.",
    saving: "Saving…",
    avatarTooBig: "That picture is over {mb}MB. Pick a smaller one.",
    avatarWrongType: "That’s not a picture we can use. Try a JPG, PNG, WebP or GIF.",
    avatarFailed: "Couldn’t upload that photo. Try a smaller image or check your connection.",
    save: "Save",
    editUsername: "Edit username",
    setUsername: "Set username",
    levelBadge: "Level {n} · {name}",
    free: "Free",
    pro: "Pro",
    max: "⚡ Max",
    dayStreakBadge: "🔥 {count} day streak",
    xpToNext: "{xp} XP to {name}",
    maxLevelShort: "Max level!",
    packsCreated: "Packs created",
    totalFlashcards: "Total flashcards",
    totalXp: "Total XP",
    dayStreak: "Day streak",
    yourLevels: "Your levels",
    achievements: "Achievements",
    unlocked: "{n}/{total} unlocked",
    goMax: "Go Max",
    upgradePlan: "Upgrade your plan",
    goMaxSub: "Switch from your billing portal — the unused part of your Pro month is credited automatically.",
    upgradePlanSub: "Get more packs, flashcards and deep dives.",
    upgradePro: "Upgrade to Pro — $19.99/mo",
    upgradeMax: "Upgrade to Max — $39.99/mo",
    switchMax: "Switch to Max — prorated",
    manageSub: "Manage billing",
    signOut: "Sign out",
    lvlCurious: "Curious",
    lvlBeginner: "Beginner",
    lvlStudent: "Student",
    lvlScholar: "Scholar",
    lvlExpert: "Expert",
    lvlMaster: "Master",
  },
  onboarding: {
    // w64 onboarding-plans-step: the one-time plans step after a new
    // account saves its name (components/OnboardingPlans.tsx).
    plansHeading: "Choose your plan",
    plansSub: "You’re on Free. Upgrade now for more, or keep going and upgrade whenever you like.",
    plansStayFree: "Continue with Free",
    enterUsername: "Please enter a username.",
    usernameMin: "Username must be at least 3 characters.",
    usernameMax: "Username must be under 20 characters.",
    usernameCharset: "Only letters, numbers and underscores allowed.",
    usernameTaken: "That username is already taken. Try another.",
    saveFailed: "Couldn’t save your username just now. Check your connection and try again.",
    demoFailed: "Couldn’t open the sample pack. Try creating your own instead.",
    accountCreated: "Account created",
    youreIn: "You’re in, {name}.",
    youreInSub: "Paste your notes. Get flashcards, a study guide, quizzes, and a study plan — in seconds.",
    // Step 2's only question, and it is optional: exam_dates is keyed by pack
    // and there is no pack yet, so the answer waits in the browser
    // (lib/exam-intent.ts) and lands on the first pack /upload saves.
    examQuestion: "When is your exam?",
    examWhy: "Optional. With a date, Stydra counts down to it and builds your study plan around it.",
    createFirst: "Create my first study pack →",
    or: "or",
    // Under step 2's subject box, which borrows /upload's own label and
    // example (uploads.topicLabel, uploads.topicPlaceholder) so the question
    // reads the same on both screens. "On this" points at what they just
    // typed, and "first pack" is the promise the button above makes too — this
    // is the same pack, from a subject instead of notes.
    buildFromTopic: "Build my first pack on this",
    openingSample: "Opening sample pack…",
    studyReadyMade: "✨ Study a ready-made pack now",
    noNotesHint: "No notes handy? Jump straight into a finished pack — real flashcards, quiz and study guide, ready to go.",
    chooseUsername: "Choose your username",
    chooseUsernameSub: "This is how friends will find you on Stydra. Just one quick step.",
    // The same screen when the box came pre-filled (freeNameFor), which is
    // almost always. The two above are what is left for the account whose
    // address suggested nothing — there, the question is real.
    namePicked: "We picked a name for you",
    namePickedSub: "Change it now, or anytime in Settings. Otherwise just tap Continue.",
    packSavedHeading: "Your pack is saved",
    packSavedSub: "One last step — pick a username and you’ll land straight on your cards.",
    username: "Username",
    usernamePlaceholder: "yourusername",
    usernameRule: "Letters, numbers and underscores only. 3-20 characters.",
    saving: "Saving…",
    continue: "Continue →",
  },
  /**
   * The mistake journal, which is every card whose *latest* rating is Hard —
   * `.eq("ease", "hard")` in app/weak-spots/page.tsx, and `saveCardRating`
   * overwrites `ease` with whatever was pressed.
   *
   * So a card leaves this list on any rating but Hard. Both sentences below
   * used to say Easy was the way out, and the summary counted the "mastered"
   * number: a student who worked through eight weak cards and honestly rated
   * them Medium read "retired 0 from your weak spots", then came back to an
   * empty journal having been told they had fixed nothing. See `retired` in
   * lib/review-session.ts.
   */
  weakSpots: {
    noWeakSpots: "No weak spots right now",
    noWeakSpotsSub: "Every card you rate {hard} while studying lands here automatically, so you can drill exactly what you keep missing. Nothing’s tripping you up yet — keep it that way.",
    clearedSub: "None of the cards you have rated is marked {hard} right now. Rate one {hard} while studying and it lands here.",
    hard: "Forgot",
    goToReview: "Go to Daily Review",
    backToDashboard: "Back to dashboard",
    mistakeJournal: "Mistake Journal",
    journalSub: {
      one: "{count} card you’ve marked Forgot, pulled from every pack. It leaves this list as soon as you stop rating it Forgot.",
      other: "{count} cards you’ve marked Forgot, pulled from every pack. Each one leaves as soon as you stop rating it Forgot.",
    },
    crushed: "Weak spots crushed",
    crushedSub: "You drilled {rated} tough cards and retired {retired} from your weak spots. That’s where real progress happens.",
    // w41 review-card-key: the summary's headline when no card left the list.
    drilled: "Weak spots drilled",
    // w47 weak-spots-cleared-tile: the second tile on the mistake journal’s
    // finish card, under the count of cards that left the list.
    clearedTile: "cleared",
  },
  review: {
    dashboardNav: "← Dashboard",
    allCaughtUp: "You’re all caught up",
    // w49 review-empty-next-day: the caught-up screen names the day the next
    // cards come back (the home’s own line, inside a sentence) where it said
    // “tomorrow” whatever the schedule held; the second sentence is for an
    // account with nothing scheduled, and the two labels are its extra doors.
    emptyNextOn: { one: "No cards are due for review right now. Next review: {day} · {count} card. You can study a pack ahead of schedule.", other: "No cards are due for review right now. Next review: {day} · {count} cards. You can study a pack ahead of schedule." },
    emptyNoneScheduled: "No cards are due for review right now. You can study a pack ahead of schedule.",
    // w51 review-first-pack: an account with no pack is not caught up. The
    // screen says what the review is and its bright button is the upload form.
    firstPackTitle: "No cards to review yet",
    firstPackSub: "Daily Review brings your cards back on the day each one is due. Create your first pack and it fills up by itself.",
    emptyQuiz: "Take a quiz",
    emptyWeakSpots: "Weak spots",
    studyAnyway: "Study anyway",
    backToDashboard: "Back to dashboard",
    newPack: "+ New pack",
    dailyReview: "Daily Review",
    complete: "Daily review complete",
    completeSub: "You reviewed {rated} cards and locked in {easy}.",
    streakSafe: "Your streak is safe. 🔥",
    dayNotSaved: "We couldn’t record today’s session, so it may not count towards your streak. Check your connection.",
    sessionIncomplete: "Some cards couldn’t be loaded, so this session didn’t cover all of them. The rest are still waiting for you.",
    // ReviewSession internals
    from: "from",
    newCard: "New",
    question: "Question",
    answer: "Answer",
    flipHint: "Tap or press Space to flip",
    ratePrompt: "How well did you know it?",
    showAnswer: "Show answer",
    hard: "Forgot",
    medium: "Got it",
    easy: "Easy",
    reviewed: "reviewed",
    mastered: "mastered",
    backToDashboardArrow: "Back to dashboard →",
    sessionFooter: "{reviewed} reviewed this session · {left} left",
    // w38 review-keep-going: the summary's offer of the new cards a session
    // of twenty held back.
    keepGoing: { one: "Keep going — {count} more new card", other: "Keep going — {count} more new cards" },
    // w45 review-run-and-streak: the run of cards known, on the card, and the
    // streak in days on the finish once today is on record. English says
    // "1 day streak" and "3 day streak" alike; the other languages do not.
    inARow: "{count} in a row",
    streakDays: { one: "🔥 {count} day streak. Today is locked in.", other: "🔥 {count} day streak. Today is locked in." },
    streakMilestone: { one: "{count} day in a row. That is a real streak.", other: "{count} days in a row. That is a real streak." },
    streakBack: "Good to see you back. Day 1 of a new streak.",
    // w65 review-finish-offer: the one Pro line on the daily review's
    // finish, for a free account; both numbers from PLAN_CARDS.
    finishOffer: "On Pro every pack is built at {cards} flashcards instead of {free}, and the AI tutor has no monthly cap.",
  },
  quiz: {
    pickTitle: "Quiz yourself",
    pickSub: "Pick a pack — the questions are written from its cards.",
    pickCards: { one: "{count} card", other: "{count} cards" },
    noCards: "No cards yet",
    noPacks: "Nothing to quiz you on yet",
    noPacksSub: "Make a pack from your notes, a PDF or a lecture, and the quiz writes itself.",
    noPacksCta: "Create a pack",
    myPacks: "My packs",
    notFound: "This pack doesn’t exist or has been removed.",
    loadFailed: "We couldn’t load this quiz just now. Check your connection and try again.",
    backToPack: "← Back to pack",
    subtitle: "Quiz mode — test how much you actually know",
    howItWorks: "How it works",
    hiw1: "10 multiple choice questions generated from your flashcards",
    hiw2: "Pick the correct answer for each question",
    hiw3: "See your score at the end — and the day counts towards your streak",
    hiw4: "Review which questions you got wrong",
    startQuiz: "Start quiz →",
    // quiz-picker-state: what a row of the Quiz tab says in place of the line above.
    resumeAt: "Resume · question {n} of {total}",
    lastScore: "Last score {score}/{total}",
    generating: "Generating your quiz questions…",
    questionOf: "Question {current} of {total}",
    answered: "{count} answered",
    questionN: "Question {n}",
    // Never drawn. Right and wrong are told in colour on the option
    // buttons, so this is the only thing a screen reader hears.
    answerCorrect: "Correct",
    answerWrong: "Incorrect",
    explaining: "Explaining why…",
    inARow: "{count} in a row",
    theAnswer: "Correct answer",
    why: "Why",
    explainFailed: "Couldn’t write an explanation this time. The correct answer is highlighted above.",
    generateFailed: "Couldn’t build the quiz just now. Your flashcards are safe — try again in a moment.",
    nextQuestion: "Next question →",
    seeResults: "See results →",
    percentCorrect: "{percent}% correct",
    upFrom: "Up from {prev}/{total} last time",
    // quiz-keys-focus-words: a line of words back for the eye, one of four
    // each way by the question's place (the announced verdict stays
    // answerCorrect / answerWrong), and the two landmarks the header names.
    right1: "Got it.",
    right2: "That’s the one.",
    right3: "Spot on.",
    right4: "Yes, exactly.",
    wrong1: "Not this one. Here’s why.",
    wrong2: "Not that one. The reason is below.",
    wrong3: "Not quite. See below.",
    wrong4: "Missed it. Read why.",
    halfway: "Halfway",
    lastQuestion: "Last question",
    resultExcellent: "Excellent work! You really know this.",
    resultGood: "Good job! Keep studying the ones you missed.",
    // quiz-missed-cards: the results screen's way into the cards behind the
    // wrong answers, dealt on the pack page.
    studyMissed: { one: "Study the {count} card you missed", other: "Study the {count} cards you missed" },
    resultKeep: "Keep going — review the pack and try again!",
    streakSafe: "🔥 {count} day streak — today is locked in",
    streakDayNotSaved: "🔥 {count} day streak — but today didn’t save. Check your connection.",
    review: "Review",
    yourAnswer: "Your answer: {answer}",
    notAnswered: "Not answered",
    correctLabel: "Correct: {answer}",
    retakeQuiz: "Retake quiz",
    backToPackBtn: "Back to pack",
    shareResult: "Share result",
    shareText: "I got {score}/{total} on a quiz made from my own notes. Try it with yours:",
    shareFailed: "Couldn’t share just now. Try again in a moment.",
    // quiz-failed-start (w57): a start that failed. The way back to the
    // results Retake cleared, the plans at the month limit, and the line
    // that says an outage is ours.
    backToResults: "Back to your results",
    seePlans: "See plans",
    aiDownNote: "This is on our side, not your connection. It was not counted against your plan, and your saved cards still work.",
  },
  pack: {
    notYoursTitle: "This pack belongs to someone’s account",
    notYoursBody: "If a classmate sent you this, ask them for the share link instead — it opens without an account.",
    loadFailed: "We couldn’t load this pack just now. Check your connection and try again.",
    historyFailed: "We couldn’t load your progress for this pack, so the counts below aren’t your history and a rating won’t save yet.",
    generatePlan: "Generate plan",
    studyPlan: "Study plan",
    studyPlanBlurb: "AI-generated day-by-day schedule based on your progress",
    changeDate: "Change date",
    setExamPrompt: "Set exam date to get your study plan",
    hidePlan: "Hide",
    showPlan: "Show plan",
    planDay: "You’re on day {day} of {total}",
    unseen: "Unseen",
    almostThere: "Almost there",
    notQuite: "Not quite",
    gradeFailed: "Couldn’t grade that — compare with the model answer below.",
    planFailed: "Could not generate plan. Please try again.",
    planNeedsHistory: "We couldn’t load your progress for this pack, so a plan made now would treat every card as unstudied. Retry the load above first.",
    saveFailed: "Couldn’t save your changes. They’re still here — check your connection and press Save again.",
    shareFailed: "Couldn’t create the share link. Try again in a moment.",
    unshareFailed: "Couldn’t stop sharing. The link still works — check your connection and try again.",
    inviteFailed: "Couldn’t create the invite link. Try again in a moment.",
    inviteReplaceFailed: "The old link was cancelled but the new one couldn’t be created. Nobody can use the old one — press New link to try again.",
    revokeInviteFailed: "Couldn’t cancel the link. It still works — check your connection and try again.",
    removeMemberFailed: "Couldn’t remove them. They still have the pack — check your connection and try again.",
    membersLoadFailed: "Couldn’t load who’s in this pack. Check your connection and try again.",
    notPackOwner: "Only the pack’s owner can change who’s in it.",
    leaveFailed: "Couldn’t leave the pack. Nothing changed — check your connection and try again.",
    deletePackFailed: "Couldn’t delete this pack. Nothing was removed — check your connection and try again.",
    examDateFailed: "Couldn’t save the exam date. Try again in a moment.",
    progressNotSaved: "That rating didn’t save, so it may not stick after a reload. Check your connection.",
    study: "Study",
    // pack-study-today: the bright Study on a pack with a today deck, the
    // whole pack beside it, and the heading over today's deck.
    studyToday: { one: "Study today's {count} card", other: "Study today's {count} cards" },
    studyAll: "Study all",
    todayLabel: { one: "Today — {count} card", other: "Today — {count} cards" },
    // quiz-missed-cards: the heading over the cards the quiz's "Study the N
    // you missed" deals on this page.
    missedLabel: { one: "Missed in the quiz — {count} card", other: "Missed in the quiz — {count} cards" },
    // pack-page-prose-and-missed-finish: the finish of that pass. The heading
    // when no card was rated Forgot, the line under it, and the way back to
    // the quiz the misses came from.
    missedFixed: "Quiz misses fixed",
    missedFixedSub: { one: "You went back over the {count} card the quiz caught.", other: "You went back over the {count} cards the quiz caught." },
    retakeQuiz: "Retake the quiz",
    // pack-perfect-to-quiz: the first button after a pass with no Forgot in
    // it, and the two lines the session header says in place of its count:
    // half the deck rated, and one card left to rate.
    quizNext: "Test yourself: take the quiz",
    halfway: "Halfway there",
    lastCard: "Last card",
    quiz: "Quiz",
    recall: "Recall",
    exit: "← Exit",
    recallMode: "Recall mode",
    weakSpotsCount: "Weak spots ({count})",
    stepByStep: "Step by step breakdown",
    studyWithTutor: "Study with Tutor",
    tutorNeedsBrowser: "Needs Safari or Chrome",
    // w52 pack-tutor-and-exam-plan: the pill on the pack's tutor button where the
    // browser has no speech recognition. The button opens the typed tutor.
    tutorTyped: "Type your questions",
    tutorFreeReplies: { one: "{count} free reply a month", other: "{count} free replies a month" },
    share: "Share",
    flashcards: "Flashcards",
    concepts: "Key concepts",
    startStudying: "Start studying",
    easy: "Easy",
    medium: "Got it",
    hard: "Forgot",
    // Study mode
    studyMode: "Study mode",
    allCards: "All cards",
    notStudiedLabel: "Not studied yet",
    notStudiedYet: { one: "Continue — {count} card left", other: "Continue — {count} cards left" },
    weakSpotsLabel: { one: "🎯 Weak spots — {count} card", other: "🎯 Weak spots — {count} cards" },
    dueTodayLabel: { one: "📅 Due today — {count} card", other: "📅 Due today — {count} cards" },
    rated: "{done}/{total} rated",
    sessionComplete: "Session complete",
    sessionPaused: "Paused",
    ratedSoFar: "You rated {done} of {total} cards. Here’s how it went:",
    answeredSoFar: "You answered {done} of {total} cards. Here’s how it went:",
    keepStudying: "Keep studying",
    reviewedAll: "You reviewed all {total} cards. Here’s how it went:",
    focusNext: {
      one: "{count} card to focus on next — spaced repetition will resurface it when it’s due.",
      other: "{count} cards to focus on next — spaced repetition will resurface them when they’re due.",
    },
    perfectRun: "Perfect run — you knew every card. 🔥",
    studyAgain: "Study again",
    done: "Done",
    doneSeeToday: "Done — see today’s plan",
    question: "Question",
    answer: "Answer",
    tapToFlip: "Tap to flip",
    rateHowWell: "Rate how well you knew this",
    prev: "← Prev",
    nextArrow: "Next →",
    last: "Last:",
    rateKeys: "Press 1 · 2 · 3 to rate",
    navKeys: "← → to navigate · Space to flip",
    // The block both session summaries end with
    // (components/SessionNextSteps): the day this deck comes back, and the two
    // ways a student still hears about it after this tab is closed.
    nextReviewCards: {
      one: "Next review: {date} ({count} card)",
      other: "Next review: {date} ({count} cards)",
    },
    addReviewToCalendar: "Add reviews to Google Calendar",
    addExamToCalendar: "Add exam day to Google Calendar",
    // w35 calendar-alert: the same review as a calendar file, on Safari on an
    // iPhone or iPad, where the Google link opens a Google sign-in.
    addReviewToAppleCalendar: "Add reviews to Apple Calendar",
    calendarReviewTitle: "Review: {pack}",
    calendarExamTitle: "Exam: {pack}",
    // Recall mode
    recallPlaceholder: "Type what you remember — in your own words…",
    // Never drawn. It is the recall box's accessible name, so it is what a
    // screen reader announces instead of "edit text" — the card question above
    // it is a heading, not this field's name.
    recallAnswerLabel: "Your answer",
    modelAnswer: "Model answer",
    // Only when the auto-grader stood aside. The three buttons under it are the
    // same three verdicts it would have given, because the card still has to be
    // counted and rescheduled — and the student is the only one left who read
    // the answer.
    howDidYouDo: "How did you do?",
    checking: "Checking…",
    checkAnswer: "Check my answer",
    nextCard: "Next card →",
    seeResults: "See results →",
    cmdEnterNext: "⌘/Ctrl + Enter for next",
    dontPeek: "Don’t peek — ⌘/Ctrl + Enter to check",
    // Header
    loadingPack: "Loading pack…",
    packNotFound: "Pack not found.",
    myPacks: "← My packs",
    save: "Save",
    saving: "Saving…",
    statsLine: "{cards} flashcards · {easy} easy · {medium} got it · ",
    hardStat: "{count} forgot",
    edit: "Edit",
    // pack-add-card: the editor could rewrite a card and could not add one.
    // Appended at the end, so every other card keeps its ratings.
    addCard: "Add a card",
    cancelConfirm: "Undo your changes? Everything you have typed since you pressed Edit goes.",
    invite: "Invite",
    copied: "Copied!",
    // Shown when the clipboard write actually failed. The link itself is
    // on screen next to every one of these buttons, so this is a nudge to
    // select it — not a dead end.
    copyFailed: "Copy failed",
    dueForReview: "{count} due for review",
    clickToReveal: "Click to reveal answer",
    lastRated: "Last rated:",
    recallComplete: "Recall complete",
    recalledFromMemory: "You recalled {correct} of {total} from memory.",
    correct: "Correct",
    almost: "Almost",
    missed: "Missed",
    cardsToRevisit: {
      one: "{count} card to revisit — it’s marked for spaced repetition.",
      other: "{count} cards to revisit — they’re marked for spaced repetition.",
    },
    flawlessRecall: "Flawless recall — you knew every card cold. 🔥",
    // Answers that reached the end of the session with no verdict on them:
    // nothing graded them and the student moved on rather than grading them
    // themselves. They are in neither of the three tiles, so without this the
    // summary is three numbers that quietly don't add up to the deck.
    recallUngraded: {
      one: "{count} answer wasn’t graded, so it isn’t counted here.",
      other: "{count} answers weren’t graded, so they aren’t counted here.",
    },
    recallAgain: "Recall again",
    recallThis: "Recall this",
    // The offer under the cards of a pack — the last screen of the funnel the
    // ads pay for, and until now the one screen with nothing to buy on it.
    // Every claim here is a row in lib/plan.ts and nothing else: `{cards}` is
    // PLAN_CARDS.pro, `{free}` is PLAN_CARDS.free, `{price}` is the Pro price
    // the dictionary already states, and the features named are the two
    // unmetered ones PLAN_UNMETERED.pro adds. No number is typed into any of
    // the ten translations, because a number typed here is a lie in ten
    // languages the day a table changes.
    //
    // It leads with the cards rather than with the pack ceiling. Three accounts
    // in the product's life have ever reached the free pack quota; every free
    // pack that stopped at the card cap is a deck the reader can see is short.
    // `capTitle`/`capCta` are that pack — the one that stopped — and
    // `proSizeLine` is the reverse trial's pack, bigger than Free builds,
    // which stopped at nothing and should be studied rather than sold against.
    //
    // `capCta` sells the size, per pack, and never an unlock. It said "Unlock
    // all {cards} cards" under the padlocked tiles, and paying unlocks nothing
    // in this pack: the cards it lacks were never generated, no route adds
    // cards to a pack that exists, and after checkout the panel and its tiles
    // simply go away and leave the same ten cards. What Pro buys is the next
    // pack built at {cards}. A student who paid for the one they were reading
    // would find that out with the refund window still open.
    //
    // It says "this pack" and not "your first pack" because the screen knows
    // the size of the pack in front of it and nothing about the order it was
    // made in: a pack from before the cap existed, or one left behind by a
    // lapsed subscription, is also bigger than Free builds. The key avoids the
    // word "trial" for a different reason — tests/trial-length.test.ts forbids
    // a key naming one, this app sells no trial, and a key is the one part of
    // a sentence that reads the same in all ten languages.
    offer: {
      title: "What you get on Pro",
      body: "Pro builds {cards} flashcards from the same notes, plus an AI tutor with no monthly cap and deep-dive articles — {price} a month.",
      cta: "Get Pro — {price} a month",
      ctaFirst: "Get Pro — {first} first month",
      compare: "Compare plans",
      capTitle: "This pack stopped at {free} cards",
      capCta: "Get {cards} cards per pack — Pro",
      capCtaFirst: "Get {cards} cards per pack — {first} first month",
      proSizeLine: "This pack was built at Pro size. Free packs make {free} cards.",
      // Under the price, only for a free owner who has never had a pack
      // generated — a claimed /try demo writes no usage row, so the next pack
      // they build is the Pro-size one, free (FIRST_PACK_TERMS in lib/plan.ts).
      // Without it the panel sold that size for a price to the one reader
      // about to get it for nothing. "First", never "trial": nothing is
      // switched on and taken away (tests/no-trial.test.ts).
      firstPackFree: "Your first full pack is built at {cards} flashcards, free. Pro builds every pack at that size.",
    },
    // The one place the app suggests sharing. Says what the reader gets
    // (a pack that opens with no account) rather than what we get.
    sharePrompt: "Studying with classmates? Send them this pack — free to open.",
    shareLink: "Share link",
    stopSharing: "Stop sharing",
    stopSharingBlurb: "The link stops working for everyone you gave it to. You can share again later, but it will be a new link.",
    inviteCollaborators: "Invite collaborators",
    inviteBlurb: "Share this pack with friends or classmates",
    membersStudying: { one: "{count} member studying this pack", other: "{count} members studying this pack" },
    joinedCount: "{count} joined",
    membersUnavailable: "Couldn’t check who has joined. Nobody’s access has changed.",
    generating: "Generating…",
    // The accessible name of the read-only field the invite link is drawn
    // in on /pack/[id]. The heading above it says "Invite collaborators",
    // which names the panel rather than the thing in the box.
    inviteLink: "Invite link",
    generateInviteLink: "Generate invite link",
    inviteUnavailable: "Couldn’t check whether a link is already open. Generating one replaces it either way.",
    copyLink: "Copy link",
    newLink: "New link",
    revokeInvite: "Cancel this link",
    newLinkBlurb: "A new link cancels the old one, so only the most recent link works.",
    memberUnnamed: "Classmate",
    remove: "Remove",
    removeMemberBlurb: "Removing someone takes the pack off their dashboard straight away. Anyone still holding the invite link can join again.",
    leavePack: "Leave pack",
    leaveConfirm: "Leave for good?",
    deletePack: "Delete pack",
    deletePackConfirm: "Delete forever",
    exportCards: "Export cards",
    deletePackBlurb: "This removes the cards, your progress on them, any deep dives written from them, and everyone you invited. It can’t be undone.",
    linkExpiresDays: { one: "Link expires in {count} day", other: "Link expires in {count} days" },
    linkExpiresHours: { one: "Link expires in {count} hour", other: "Link expires in {count} hours" },
    linkExpired: "This link has expired",
    creatingPlan: "Creating your personalised plan…",
    regenerate: "↺ Regenerate",
    noStudyGuide: "This pack was created before study guides were added.",
    createNewPack: "Create new pack",
    // Under the sample summary's "What are you studying?" box, for the
    // student who does have notes: the notes box, which is where the button
    // it replaced went. Said with "notes" because this student has not said
    // they have none, unlike the reader of `uploads.topicBack`.
    haveNotesToPaste: "I have notes to paste",
    // The bridge out of a cards-only pack. It names a *new* full pack rather
    // than the completion of this one, because /upload only ever writes a new
    // pack — "builds the rest" and "the full pack" described an operation this
    // product does not have, and the student who obeyed spent one of the free
    // month's generations on it and ended up with an orphan.
    demoBridgeTitle: "Your cards are saved. Now the full pack.",
    demoBridgeBody: "A pack built from your notes also gets a study guide and key concepts — and the quiz already runs on the cards you have. Paste or upload the same notes and Stydra builds you a full pack.",
    demoBridgeCta: "Build a full pack",
    // w34 pack-study: the tag on a card dealt again, once, after the
    // last unrated card because it was rated Hard in this deal.
    secondLook: "Second look",
  },

  // Live lecture capture hardening (auto-reconnect, transcript autosave).
  // Optional namespace — see the note on `growth` below.
  live: {
    reconnecting: "Mic dropped — reconnecting, keep talking.",
    micDenied: "Microphone access is blocked. Allow it from the icon in your browser’s address bar, then start again.",
    noMic: "We can’t find a microphone. Check it’s plugged in and not in use by another app.",
    restored: "We recovered the transcript from your last session — it was saved on this device.",
    discard: "Discard",
    autosaved: "Saved on this device as you speak, so a refresh won’t lose it.",
    notAutosaved: "Not saved on this device — if you close this tab, this transcript is gone. Copy it somewhere safe.",
    copyTranscript: "Copy the transcript",
    roomLeft: "Nearly at the length limit for one pack. Stop and generate now — you can start a new recording straight after.",
    overLength: "This recording is past the length limit for one pack. Trim the transcript once you stop, then generate.",
    tooShort: {
      one: "Add {count} more character — there isn’t enough here to build a pack from.",
      other: "Add {count} more characters — there isn’t enough here to build a pack from.",
    },
    tooLong: {
      one: "That’s {count} character too many. Trim the transcript above, then generate.",
      other: "That’s {count} characters too many. Trim the transcript above, then generate.",
    },
  },

  // Broadened file upload (photos of handwriting, scanned PDFs, slide decks and
  // Word documents). Optional namespace — see the note on `growth` below.
  uploads: {
    tabFile: "📷 Photo / file",
    // Under the tab row while the notes box is the one on screen, because
    // that is where the phone user runs out of road: nothing to paste, a
    // 200-character floor, and the one input that would have worked named
    // "Upload file" — a word for documents. It switches tabs itself rather
    // than describing where to tap.
    photoHint: "Notes on paper? A photo of them works — handwriting too.",
    // The line under that one, for the student the photo line can't help:
    // nothing on paper either. Every account sees it — the sample pack on this
    // screen is one pack, once, and is gone the moment they own anything, but
    // "I have no notes tonight" is a problem on the tenth pack as much as the
    // first. It opens a one-line topic box in place of the notes box.
    topicHint: "No notes on you? Start from a topic",
    // Drawn above the box, not hidden: the tab above it still says "Notes",
    // and this box is not that. A placeholder is not a label either way.
    topicLabel: "What are you studying?",
    // One example, not two. The field is one line, and at 320 wide it has
    // 254px for text: two examples ran past that in all ten locales and
    // were cut off mid-word (measured in the input's own font, 2026-09-25).
    // A course and a topic together, because the pack is pitched at the
    // level the wording names. Spanish is the longest now, at 238px.
    topicPlaceholder: "e.g. AP Biology: cell respiration",
    // The honest half of the feature. A notes pack is built from the class's
    // own material; this one is built from what any textbook would say, and
    // the class may have covered something else, in another order, to another
    // depth. One line, under the box, before the press.
    //
    // Without the word "notes", here and in `topicBack`: both are read by a
    // student who has just said they have none ("No notes on you?"), on /try
    // and on /upload alike. The contrast is the class, not the notes — and
    // tests/try-topic-copy holds every locale to its own word for them.
    topicCaveat: "This pack comes from general knowledge, not from your class, so check it against what your class covered. A pack from your own class material will match it better.",
    // Back to the notes box, which kept whatever was typed in it. Named by
    // what the box takes, a paste, for the reason above.
    topicBack: "I have something to paste after all",
    dropFile: "Drop a PDF, slides, photos or a text file here",
    browseHint: "PDF, PowerPoint, Word, .txt/.md, or photos of your notes — handwriting works",
    selectedPhotos: { one: "{count} photo selected", other: "{count} photos selected" },
    // upload-save-once: the button under a selection whose text is already in
    // the notes box. Pressing "Get the text" again used to read the same files
    // a second time and put the same text in twice.
    alreadyRead: "Already in your notes",
    readingPhotos: "Reading your photos — this takes a few seconds longer than text.",
    mixedTypes: "Upload one document, or photos — not both at once.",
    ignoredExtra: "Only {kept} will be read — one document at a time. Not read: {names}. Upload those separately.",
    ignoredKind: "Not read: {names}. This screen takes a PDF, .pptx, .docx, .txt, .md, or a photo.",
    // upload-notes-box (w34): photos past the limit are read next, not refused.
    ignoredExtraPhotos: "Reading the first {n} photos. Not read yet: {names}. Add those next — their text goes under this batch.",
    unsupported: "Unsupported file. Upload a PDF, .pptx, .docx, .txt, .md, or a photo ({formats}).",
    // w54 upload-file-pick: a refused file whose name says what it is gets
    // the way from it to something this screen reads, in place of the line
    // above. Chosen by extension in lib/unsupported-file-hint.ts.
    unsupportedHwp: "Hangul (.hwp) files can’t be read here. In Hangul, choose File > Save as PDF and upload the PDF.",
    unsupportedHeic: "HEIC photos can’t be read here. Take a screenshot of the photo and upload the screenshot.",
    unsupportedOldOffice: "Older .ppt and .doc files can’t be read here. Save it as .pptx, .docx or PDF and upload that.",
    unsupportedExportPdf: "This kind of file can’t be read here. Export it as a PDF and upload the PDF.",
    failed: "Couldn’t read that file.",
    tooBig: "That file is {size} and uploads are capped at {limit}. Split it into smaller files — a chapter or a lecture each — and you’ll get better cards anyway.",
    photosTooBig: "Those photos come to {size} and uploads are capped at {limit}. Send fewer at a time.",
    photoTooBig: "{name} is {size}, and one photo has to be under {limit}. Retake it at a lower resolution, or crop it to the part you’re studying.",
    partial: "That was too long to read in one go, so the text below stops partway through. Upload the remaining pages as a separate file to cover the rest.",
    // The extraction worked and still didn't get anywhere: a photo of a mostly
    // blank page comes back under the floor Generate needs, and all the screen
    // did was disable the button and ask for more characters — a sentence about
    // the box, aimed at somebody whose material is on paper in front of them.
    // Amber, like `partial`: nothing failed and there is nothing to retry.
    tooLittleText: "There wasn’t much text in that file — not enough for a pack. Add the other pages, or type the rest in below.",
    // w43 upload-text-mixed: a .txt or .md picked beside a document or photos.
    // It is read into the notes box on its own, so the drag is refused — with
    // this, not `mixedTypes`, which is about photos the student may never have
    // picked.
    textAlone: "A .txt or .md file is read on its own — add it separately from the document or photos.",
  },

  // Conversion-funnel surfaces added July 2026 (public /try demo, Google
  // sign-in, honest-proof landing section). Grouped under one namespace and
  // OPTIONAL in the Dictionary type below, so a locale can adopt these strings
  // when translated without blocking the build — translate() already falls back
  // to English per key.
  /**
   * The ad-measurement question — components/ConsentStrip, and the switch
   * it leaves behind on /privacy#choices (components/PrivacyChoices).
   *
   * `accept` and `decline` are one register and one weight on purpose.
   * Softening the refusal — "not now", "maybe later" — is the dark pattern
   * the equal styling exists to rule out: this is a permanent answer.
   *
   * "our own analytics" in `body` is load-bearing. This app posts
   * first-party funnel beacons to its own endpoint as well as loading
   * Meta's pixel, and a sentence that named only the pixel would be false.
   */
  consent: {
    label: "Ad measurement choices",
    body: "We use a Meta pixel and our own analytics to measure our ads. Nothing else is tracked.",
    accept: "Accept",
    decline: "Decline",
    privacy: "Privacy",
    status: {
      on: "Ad measurement is on for this browser.",
      off: "Ad measurement is off for this browser.",
      pending: "Ad measurement is waiting for your choice.",
    },
    optOut: "Opt out",
    allow: "Allow",
  },
  growth: {
    auth: {
      google: "Continue with Google",
      orEmail: "or use email",
    },
    // Shown only inside Instagram's and Facebook's in-app browsers — see
    // lib/webview.ts. It names no browser, because the right one differs by
    // phone and naming the wrong one is worse than naming none.
    webview: {
      heading: "Open this in your browser",
      body: "You’re in an app’s built-in browser. An account made here stays signed in only inside this app — open {host} in your normal browser later and you’ll be signed out. Open it there now and it stays signed in.",
      how: "Easiest: this browser’s ⋯ menu has an option to open the page in your normal browser. Or copy the link below and paste it there — it keeps your language and the page you’re on:",
      copyLink: "Copy link",
      // One line, for under the signup form: the same warning with the
      // explanation taken out, so it reads as advice instead of an obstacle.
      short: "Signing up in an app’s browser? Open {host} in Safari or Chrome too, or you’ll be signed out there.",
      // And for someone who already has an account in here. Getting back in,
      // not staying signed in — that decision is behind them.
      returnHeading: "Keep your packs one tap away",
      returnBody: "You’re in an app’s built-in browser, and this session disappears with it. Open {host} in Safari or Chrome and sign in there once — your packs will be waiting whenever you come back.",
      // The same, in one sentence over the copy button, for an account with
      // no pack yet: the way back without the reasons for it.
      returnShort: "Your sign-in lives in this app. Copy the link to come back in Safari or Chrome.",
    },
    // The signed-in strip's one press out of an app's browser, and the page
    // it lands on in the real one (lib/handoff.ts). `fallback` sits beside the
    // copy button when the app didn't let the press through.
    handoff: {
      openChrome: "Open in Chrome",
      openSafari: "Open in Safari",
      opening: "Opening…",
      fallback: "That didn’t open from here. Copy the link and paste it into Safari or Chrome — you’ll sign in there once.",
      checking: "Signing you in…",
      signedIn: "You’re signed in here",
      signedInBody: "This browser keeps you signed in, so your packs are here whenever you come back.",
      expired: "That link has expired. Sign in to carry on.",
      continue: "Continue",
      otherTitle: "Another account is signed in here",
      otherBody: "The link you opened is for a different account. Switch to it, or stay in the one that’s signed in.",
      switch: "Switch account",
      stay: "Stay signed in",
    },
    try: {
      eyebrow: "One free pack — no signup, no card",
      heading: "Paste your notes — 6 real flashcards in seconds.",
      sub: "Built from your own material, while you watch.",
      // The heading while the box asks for a topic (uploads.topicHint, under
      // the button). The same promise without the paste: a visitor who has
      // just said they have no notes is not told to paste them. The sub under
      // `heading` is not shown then — "your own material" is not what a topic
      // pack is built from, and the caveat under the box says what is.
      topicHeading: "Type a topic — 6 real flashcards in seconds.",
      label: "Your notes",
      placeholder: "Paste a few paragraphs — lecture notes, a textbook section, an article…",
      cta: "Get my 6 flashcards",
      building: "Building…",
      // In place of `cta` once this stranger's one demo is on screen: a second
      // press could only be refused (demo_ip_used), so it offers the way on.
      moreCta: "Make more packs free — create an account",
      trustLine: "We don’t keep what you paste here — it only goes to the AI that builds your cards. {privacy}",
      // `trustLine` under the topic box, where nothing is pasted. The same
      // promise, and as true: /api/try keeps no topic either.
      topicTrustLine: "We don’t keep what you type here — it only goes to the AI that builds your cards. {privacy}",
      // No "No notes on you?" in front of it any more. That question is the
      // topic line's (uploads.topicHint), two lines above this button, and
      // asking it twice put two answers to one question side by side.
      sampleCta: "See it work on sample notes",
      photoCta: "Notes on paper? Use a photo instead",
      photoReading: "Reading your photo…",
      tapToReveal: "Tap to reveal the answer",
      buildingTitle: "Building your pack…",
      // The building screen's step line, in the order the work happens; the
      // clock moves it on until the first card, which jumps to the last one.
      stepReading: "Reading your notes…",
      // `stepReading` for a pack built from a topic, which has no notes to
      // read: the first thing the model does with a subject is decide what
      // six cards on it should cover. No topic in the sentence — it would sit
      // in ten grammars as typed, in whatever case the visitor typed it.
      stepTopic: "Choosing what to cover…",
      stepFacts: "Finding the key facts…",
      stepWriting: "Writing your cards…",
      tooShort: "Add a bit more material — a paragraph or two works best.",
      needMore: {
        one: "Add {count} more character — a paragraph or two works best.",
        other: "Add {count} more characters — a paragraph or two works best.",
      },
      willTrim: "The demo reads up to {limit} characters: the start, part of the middle, and the end. Create a free account to use all of it.",
      // upload-notes-box (w34): a subject typed into the notes box, offered as a topic.
      makeTopicInstead: "Make 6 cards on “{topic}” instead",
      // The 413. `errors.tooLarge` is uploader copy and says to split the
      // file, which lands here under a textarea with no file in it.
      pasteTooLong: "That’s more than the demo can read in one go. Trim it to about {limit} characters — one section or one lecture — and press again.",
      // A photo, a PDF or a file on the clipboard, pasted into a box that
      // takes text and drops everything else without a word. See the paste
      // handler in app/try/page.tsx: the visitor whose notes are a screenshot
      // had no way to learn that from the page except by failing at it.
      pasteIsFile: "That’s a file, not text. If it’s a photo of your notes, use the photo button below — otherwise paste the words from it.",
      errEmpty: "Paste some notes first.",
      errIpUsed: "You’ve already used your free demo pack. Create a free account to keep building — it’s still free, no card needed.",
      errDayGlobal: "The free demo has hit today’s limit. Create a free account to keep going — it’s still free.",
      errUnavailable: "The demo is temporarily unavailable. Create a free account to build a pack.",
      failed: "That didn’t work. Please try again in a moment.",
      // w57 outage-screens: under that sentence when the failure is an outage
      // and /api/health/ai has said so. The account button beside it leads to
      // the same failure, which is what the middle sentence is for.
      aiDownNote: "This is on our side, not your connection or your notes. Making packs is paused for everyone right now, with an account too. Your notes stay in this box.",
      createAccount: "Create a free account",
      saveHeading: {
        one: "Save my {count} card — free.",
        other: "Save my {count} cards — free.",
      },
      saveBody: "Create a free account and this pack lands in your library — spaced repetition, quizzes, and an AI tutor that answers questions about it.",
      saveCta: "Save my pack & keep studying",
      // Under the single save button, in place of a second one: what the
      // press costs a stranger who is deciding whether to leave the page. It
      // said "just an email and a password" over a form that leads with
      // Google, so the email-only line is kept for the browsers /auth hides
      // Google in (the in-app webviews the adverts open) and for a deploy
      // without it.
      saveReassure: "Free — Google or email, no card.",
      saveReassureEmail: "Free — just an email, no card.",
      // The disclosure the rest of the save panel folds into: what the free
      // account holds, what Pro adds, and what wrote these cards.
      whatsFree: "What’s free?",
      // The one sentence on this page that says the product costs money.
      //
      // Before it, everything a visitor could read before making an account
      // said "free" and nothing said what free *is*: the eyebrow, the save
      // heading, the save body and this line above it, five uses of the word
      // and not one plan, price or ceiling among them. The advert therefore
      // installed exactly the frame the upgrade screen then had to overturn,
      // and the student who found out on day three found out from a paywall.
      //
      // No number is typed here in any of the ten languages. `{packs}` is
      // PLAN_PACK_QUOTA.free and `{price}` is the dictionary's own Pro price
      // — the same two holes app/pack/[id]/page.tsx fills — so a table change
      // rewrites this sentence everywhere instead of leaving ten copies of a
      // stale one. And nothing here is a nudge: no deadline, no discount, no
      // scarcity, no second price. It states the free plan's real ceiling and
      // what the next one costs, which is the whole of it.
      //
      // It leads with the first pack, which is the next thing this reader gets:
      // the demo above writes no usage row, so the first pack built from their
      // own notes comes out at `{proCards}` on the free plan (FIRST_PACK_TERMS).
      // Opening on the free ceiling told them the smaller number first and left
      // the bigger one sounding like something only the price buys. The first
      // pack counts as one of the month's `{packs}`, and the sentence says so.
      planNote: "Your first full pack is built at {proCards} flashcards, free. After it, Free is {freeCards} flashcards a pack and {packs} study packs a month, that first one included, with {replies} AI tutor replies about them. It stays free. Pro is {price} a month: {proCards} flashcards a pack, unlimited packs and an unlimited tutor — no card until you choose it.",
      sampleHeading: "Now do it with yours",
      // The sample discloses both halves now, not just the input.
      //
      // It said "Those were sample notes, so nothing was saved", which covers
      // where the notes came from and says nothing about where the cards came
      // from — and no model wrote them. The button imports lib/demo-pack and
      // reveals six authored cards on a timer whose constants are documented
      // as imitating a fast model's cadence. A visitor who works that out has
      // caught us; one who doesn't carries a belief about the model's output
      // into the price. Saying it plainly costs nothing, and it is the same
      // candour `growth.proof.honest` is already trading on two paragraphs up.
      // tests/sample-disclosed.test.ts holds the pair together.
      sampleBody: "Sample notes and sample cards — those were written in advance so you can see the shape a pack takes, and nothing was saved. Paste your own and the AI writes the cards from what you actually have to learn.",
      // Under the account button in the sample panel: what the account is
      // for, to somebody whose notes are somewhere else right now.
      sampleAccountNote: "Paste your notes whenever you have them — free plan, no card.",
      sampleUseMine: "Paste my own notes",
      // Shown instead of `saveBody` when the browser wouldn't hold the pack —
      // see savePendingPack in lib/pending-pack.ts. It says what to do before
      // it says what went wrong, because the visitor is one tap from leaving
      // this page and the cards go with them.
      carryBlocked:
        "Copy your cards first — this browser won’t hold them through signup. Create your free account, then paste them straight in.",
      copyCards: "Copy my cards",
      shareCards: "Send these cards",
      shareFailed: "Couldn’t send. Copy them instead.",
      // Said to a student who is already signed in. The demo is a public page
      // that four marketing pages link to, so this is not a rare visitor.
      signedInNav: "Go to the app",
      signedInNotice:
        "You’re already signed in. In the app the same notes make a fuller pack — more cards, a study guide and key concepts — and it saves itself.",
      // `signedInNotice` while the box asks for a topic. The same promise about
      // the same pack, made about the topic in the box rather than about notes
      // this student has just said they don't have.
      topicSignedInNotice:
        "You’re already signed in. In the app the same topic makes a fuller pack — more cards, a study guide and key concepts — and it saves itself.",
      signedInNoticeCta: "Open the app",
      signedInHeading: "Keep this pack.",
      signedInBody:
        "It goes straight into your library — spaced repetition, quizzes, and an AI tutor that answers questions about it.",
      signedInCta: "Save to my library",
      signedInSaving: "Saving…",
      signedInFailed: "We couldn’t save that pack. Please try again.",
      again: "Try other notes",
      // `again` while the box asks for a topic: the button empties the screen and
      // goes back up to the box, which is still a topic box.
      topicAgain: "Try another topic",
      // The pack on screen came back out of this browser's stash rather
      // than out of the press just made. A caption, not an alert.
      fromStash: "Here’s the pack you built earlier — it’s still yours to save.",
      uploadNudge: "The demo reads text you type, paste or photograph. Notes in a PDF, slides or a lecture video? The full app reads those — {signup}.",
      uploadNudgeCta: "create a free account",
      // `uploadNudge` while the box asks for a topic. That sentence says what
      // the notes box reads and asks where the notes are; this reader has just
      // said they have none, and the box on screen takes a topic, not a paste
      // or a photo. What they may still have is the class's own files. The
      // same {signup} hole, filled with `uploadNudgeCta`.
      topicUploadNudge: "Class slides, a PDF or a lecture video? The full app builds a pack from those too — {signup}.",
      // The 6 was hard-coded, directly under the cards it was counting.
      footnote: {
        one: "This demo wrote {count} card with the same model that builds packs in the app. From the same notes, the app writes more cards, plus a study guide and key concepts.",
        other: "This demo wrote {count} cards with the same model that builds packs in the app. From the same notes, the app writes more cards, plus a study guide and key concepts.",
      },
      // `footnote` under a pack built from a topic: there were no notes, so
      // "the same notes" named nothing. Not counted — "these cards" is under
      // the cards it points at, and a sentence with no number has no plural
      // to get wrong in ten languages.
      topicFootnote: "This demo wrote these cards with the same model that builds packs in the app. On the same topic, the app writes more cards, plus a study guide and key concepts.",
      login: "Log in",
    },
    claim: {
      saving: "Saving your pack…",
      savingSub: "One moment — putting it in your library.",
      failed: "We couldn’t save that pack.",
      failedHeading: "That didn’t save",
      buildInstead: "Build a new pack",
      // The session read on /claim couldn't tell whether anyone is signed in —
      // a storage or network failure, not a missing session — so nobody is sent
      // to sign in and the page offers to ask again (lib/claim-gate.ts).
      uncheckedHeading: "We couldn’t check your sign-in",
      unchecked: "That’s usually a dropped connection. Check yours, then try again.",
    },
    pending: {
      heading: "Your demo pack is still here",
      body: {
        one: "\u201c{title}\u201d \u2014 the card you made on the demo. Save it to your library and study it properly.",
        other: "\u201c{title}\u201d \u2014 {count} flashcards you made on the demo. Save it to your library and study it properly.",
      },
      cta: "Save it to my library",
    },
    proof: {
      eyebrow: "Why it works",
      title: "Reading your notes again isn’t studying.",
      statement: "Recognition feels like knowing. It isn’t. The thing that reliably moves a grade is pulling the answer out of your own head, being told exactly where you went wrong, and meeting that same gap again a few days later. That loop is the whole product — everything else here exists to serve it.",
      attribution: "The method — not a marketing claim",
      attributionSub: "Retrieval practice and spaced repetition, built in",
      c1Title: "Say it from memory",
      c1Body: "Recall Mode makes you type the answer in your own words before you see it. The AI marks what you actually got right — no more nodding along to a card you flipped too fast.",
      c2Title: "Find out why you were wrong",
      c2Body: "Miss a quiz question and Stydra explains the specific misconception using the cards in your own pack, not a generic definition.",
      c3Title: "Meet your weak spots again",
      c3Body: "Every rating feeds spaced repetition, so the cards you fumbled come back on schedule — and weak-spots sessions drill only those.",
      honest: "Stydra is new, so you won’t find invented five-star reviews on this page. Try it on your own notes and judge it yourself.",
      honestCta: "Try it free — no account",
    },
  },
  /**
   * The retention email — lib/reminders.ts.
   *
   * The only copy in this app that leaves the product and arrives somewhere
   * else. It was English for everyone, in a product that ships in every
   * language in the picker and was built for a Sinhala-speaking audience, and
   * it is the message whose entire job is to bring someone back.
   *
   * Subjects come in threes and one is picked at random, so the same nudge
   * doesn't land in the same inbox every morning.
   */
  email: {
    // Counted, because a one-card night is routine rather than an edge: the
    // send gate is only "something is due", and lib/push-send.ts reuses this
    // same subject as the notification title — so "1 cards are due" landed on
    // a lock screen above a body that said "1 card due today". The singulars
    // are not the plurals with the number swapped; one card is a minute, not
    // five, and it is "this card" rather than "these 1 cards".
    subjectStreak: {
      one: "Don’t break your {streak}-day streak — one card due",
      other: "Don’t break your {streak}-day streak — {count} cards due",
    },
    subjectStreakNext: {
      one: "One card between you and a {next}-day streak",
      other: "{count} cards between you and a {next}-day streak",
    },
    subjectStreakShort: {
      one: "Your {streak}-day streak needs one quick review today",
      other: "Your {streak}-day streak needs {count} quick reviews today",
    },
    subjectDue: {
      one: "One card is due — a minute to lock it in",
      other: "{count} cards are due — five minutes to lock them in",
    },
    subjectForget: {
      one: "You’ll forget this card unless you review today",
      other: "You’ll forget these {count} cards unless you review today",
    },
    subjectReady: {
      one: "One card ready for review on Stydra",
      other: "{count} cards ready for review on Stydra",
    },
    // The exam countdown, which is the strongest reason this account has to
    // come back tonight and the one thing the six lines above cannot say. Two
    // sentences rather than one with a number in it: "in 1 days" is the kind
    // of seam a student reads as a machine talking. `EXAM_SUBJECT_WITHIN_DAYS`
    // in lib/reminders.ts is the fortnight, and the day of the exam itself is
    // out — by then the countdown is not news.
    //
    // These two are not counted like the six above. The days and the due count
    // are two numbers in one sentence, so there is no single form to agree
    // with — and `examDaysInWindow` refuses below two cards anyway, which puts
    // the singular out of reach.
    subjectExam: "Exam in {days} days — {due} cards to review",
    subjectExamTomorrow: "Your exam is tomorrow — {due} cards to review",
    greeting: "Hi {name},",
    cardsDue: "cards due today",
    cardDue: "card due today",
    streakLine: "You’re on a {streak}-day streak — clear today’s cards to keep it alive.",
    freshLine: {
      one: "Review it now while it’s still fresh. That’s the whole point of spaced repetition.",
      other: "Review them now while they’re still fresh. That’s the whole point of spaced repetition.",
    },
    cta: "Study now →",
    why: "You get these because you have reviews waiting on Stydra.",
    unsubscribe: "Turn off reminders",
    // The activation nudge — the second message, and the only one an account
    // that arrived from an advert can get. /claim gives that student a pack and
    // no card_progress row, and the reminder above is built from card_progress
    // alone, so it had nothing to say to them on any night.
    //
    // No count anywhere in it, deliberately: the cards a starter has are the
    // ones nobody has rated, and counting those means reading the `flashcards`
    // jsonb the cron refuses to touch. "Once" is a promise the code keeps —
    // `activationPack` in lib/reminder-queue.ts sends only while
    // last_reminder_sent is null, and nothing ever sets it back.
    subjectActivation: "Your flashcards are waiting on Stydra",
    activationHeadline: "Your flashcards are waiting",
    activationPack: "They’re in your pack: {title}",
    activationLine: "Rate a few cards and Stydra starts scheduling them for you — that’s how the daily review builds up.",
    activationCta: "Start reviewing →",
    activationWhy: "You get this once, because you have a pack on Stydra you haven’t started reviewing.",
    // The no-pack nudge — the third message, for an account that signed up and
    // never built anything. It has no pack to name and no cards to count, so
    // what it offers instead is the size of the first step. Once per account,
    // ever: `noPackNudge` in lib/reminder-queue.ts only fires while
    // last_reminder_sent is null, and the cron writes it on the way out.
    subjectNoPack: "Turn a page of notes into flashcards in 20 seconds",
    noPackHeadline: "Your first pack takes 20 seconds",
    noPackLine: "Paste a page of notes or snap a photo of one, and Stydra writes the flashcards and schedules the reviews for you.",
    noPackCta: "Make my first pack →",
    noPackWhy: "You get this once, because you signed up for Stydra and haven’t made a pack yet.",
    // Web push. The title is the same localised subject the email above
    // uses, so these are the second line only — a notification gets one line
    // on a lock screen and the rest is cut.
    pushDueBody: {
      one: "A minute now and it’s locked in.",
      other: "Five minutes now and they’re locked in.",
    },
    // reminder-mail-truth: the due push past the backlog five minutes clears
    // (see `fiveMinutesClearsIt`). It names no length of time.
    pushDueBodyMany: "Every card you review now is one you keep.",
    pushStreakTitle: "Your {streak}-day streak ends tonight",
    pushStreakBody: "One quick review keeps it alive.",
    pushNoPackBody: "Paste a page of notes and Stydra writes the cards.",
  },
  /**
   * The unsubscribe page — the last screen the reminder email leads to.
   *
   * The email above is translated; the page its footer link opens was not, so
   * a Sinhala reader tapped "සිහිකැඳවීම් අක්‍රිය කරන්න" and landed on English,
   * pressed an English button, and got an English sentence back. It is the one
   * screen where not understanding the answer means not knowing whether the
   * emails have stopped.
   *
   * The button reuses `email.unsubscribe`, so the page says exactly what the
   * link they came from said.
   *
   * The two bodies name both channels because the switch behind this page is
   * one switch: the route sets `profiles.reminders_enabled = false`, and
   * `prefsVerdict` is what the push loop in lib/push-send.ts asks before it
   * sends too. Promising only "emails" here understated what the button does —
   * a student who turned it off to stop the lock screen would have been told
   * their notifications were untouched, and a student who only wanted the mail
   * to stop got no warning that the notifications would go with it.
   */
  unsub: {
    invalidTitle: "Invalid link",
    invalidBody: "This unsubscribe link is invalid or expired.",
    unavailableTitle: "Unavailable",
    unavailableBody: "Reminders aren’t configured right now. Try again in a few minutes.",
    failedTitle: "Something went wrong",
    failedBody: "Couldn’t update your preferences. Try again later.",
    offTitle: "Reminders off",
    offBody: "You won’t get study reminders anymore — no emails, and no notifications.",
    confirmTitle: "Turn off study reminders?",
    confirmBody: "You’ll stop getting emails and notifications about cards that are due. You can turn them back on any time in Settings.",
    back: "Back to Stydra →",
  },
  // Badge names and goals for lib/achievements.ts, keyed by achievement id.
  // {n} is the badge's `goal`, formatted for the reader — never written out
  // here, or it becomes a second copy of the number that can drift from it.
  achievements: {
    first_pack: { title: "First Steps", desc: "Create your first pack" },
    five_packs: { title: "Collector", desc: "Create {n} packs" },
    ten_packs: { title: "Archivist", desc: "Create {n} packs" },
    cards_50: { title: "Getting Serious", desc: "Have {n} flashcards" },
    cards_250: { title: "Knowledge Bank", desc: "Have {n} flashcards" },
    cards_1000: { title: "Living Library", desc: "Have {n} flashcards" },
    master_25: { title: "Locked In", desc: "Master {n} cards" },
    master_100: { title: "Memory Machine", desc: "Master {n} cards" },
    streak_3: { title: "Warming Up", desc: "Reach a {n}-day streak" },
    streak_7: { title: "On a Roll", desc: "Reach a {n}-day streak" },
    streak_30: { title: "Unstoppable", desc: "Reach a {n}-day streak" },
    streak_100: { title: "Centurion", desc: "Reach a {n}-day streak" },
    collab: { title: "Better Together", desc: "Join a shared pack" },
    scholar: { title: "Scholar", desc: "Earn {n} XP" },
  },
  // w43 rating-outbox: the line that replaces "That rating didn’t save" once
  // every rating the outbox held has been sent (components/ReviewSession.tsx,
  // app/pack/[id]/page.tsx).
  ratingOutbox: {
    savedNow: "Back online — the ratings that didn’t save are saved now.",
  },
} as const;

export default en;

// Widen every string-literal value to `string` while preserving the key
// structure — so other locales must match the SHAPE of en (all keys present)
// but supply their own translated strings.
//
// A `Plural` passes through as itself rather than being walked: which forms a
// language needs is a fact about that language, so the shape a locale must
// match here is "a set of plural forms", not "en’s set of plural forms".
type DeepStringify<T> = T extends Plural
  ? Plural
  : { [K in keyof T]: T[K] extends string ? string : DeepStringify<T[K]> };

// These namespaces are deliberately OPTIONAL (and partial all the way down):
// they hold newer copy, and translate() falls back to English per key, so a
// locale can translate them incrementally instead of all at once. Every other
// namespace stays mandatory — a locale must cover the core app.
type DeepPartialStringify<T> = T extends Plural
  ? Plural
  : { [K in keyof T]?: T[K] extends string ? string : DeepPartialStringify<T[K]> };
type OptionalNamespace = "growth" | "uploads" | "live";
export type Dictionary = DeepStringify<Omit<typeof en, OptionalNamespace>> & {
  [K in OptionalNamespace]?: DeepPartialStringify<(typeof en)[K]>;
};
