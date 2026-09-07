/**
 * Whether a request came from a robot, and why the funnel log has to ask.
 *
 * On 2026-08-31 a single person tapped one link out of Instagram and
 * `funnel_events` gained eleven rows. Two of them were the tap. Eight more
 * arrived across the next 2.7 seconds under **four different `anon_id`s**, all
 * carrying the same `fbclid` and all with `webview` false — four browser
 * contexts loading `/try` in under three seconds, which is not a person. It was
 * Meta's own fetcher following the shared URL, and it runs JavaScript, so it
 * reached `/api/events` exactly like a student would.
 *
 * That was one link in one direct message. Under a paid campaign every advert's
 * destination is fetched the same way, and the arithmetic is what makes it
 * worth a file: that visit produced one real `view_content` and four phantom
 * ones. Left alone the damage compounds in three directions at once —
 *
 *   - the denominator inflates, so `lead ÷ view_content` reads about five times
 *     worse than the product actually performs, which is the number a person
 *     uses to decide whether to keep paying;
 *   - the phantoms carry the `fbclid`, so Meta attributes them to the advert
 *     and the ViewContent custom audience fills with things that cannot buy;
 *   - and `relayEvent` would send each one to the Conversions API, teaching an
 *     ad set to optimise towards whatever a crawler looks like.
 *
 * The third is the expensive one, and it is why this check sits at the top of
 * the route rather than in a nightly delete over the table: a row can be
 * removed afterwards, a conversion reported to Meta cannot be recalled.
 *
 * **Three halves, not two.** This governs the first-party row and the
 * server-side relay directly, at the top of `/api/events`. The browser pixel
 * is Meta's own script, but it is our inline snippet that loads it and our
 * `track` that calls it, and a fetcher that runs JavaScript runs both — so
 * lib/pixel-boot.ts asks the same question of `navigator.userAgent` before it
 * inserts fbevents.js at all, against `PIXEL_CRAWLER_TOKENS` below. Without
 * that, a robot refused here still reached Meta from the page, under the
 * advert's own `fbclid`, and whatever Meta filters on its own side is not
 * something we can read back.
 *
 * **Conservative in the other direction from lib/webview.ts, and for the
 * opposite reason.** There, a false positive costs a working Google button. The
 * cost here is asymmetric but real on both sides: a robot we miss puts a wrong
 * number in a readout, and a student we mistake for a robot has their `Lead`
 * withheld from Meta — a conversion the campaign paid for and never gets credit
 * for. So every token below names something that has no other meaning, and the
 * generic ones are shaped to keep them that way. See `BOT_SUFFIXES`.
 */

/**
 * User-agent fragments that belong to no human browser.
 *
 * Grouped by who sends them, because the groups age differently: Meta renames
 * its fetchers, search engines almost never do, and the AI crawlers are new
 * enough that the list is still growing.
 *
 * Matched case-insensitively as substrings, so each one has to be a string that
 * cannot appear in a real browser's user agent for another reason. Two that
 * look like they belong here and do not:
 *
 *   - **`Pinterest`** and **`Snapchat`** are what those apps' *in-app browsers*
 *     send for a real person tapping a real link, the same way `Instagram` is
 *     in `IN_APP_TOKENS` rather than here. Their crawlers announce themselves
 *     separately and only the crawler's name is below.
 *   - **`WhatsApp`** is the reverse and is safe: the app opens links in a
 *     Custom Tab or a Safari view with an ordinary user agent, and the string
 *     appears only on the preview fetch.
 */
export const CRAWLER_TOKENS = [
  // Meta — the case this file was written for.
  "facebookexternalhit",
  "facebookexternalua",
  "meta-externalagent",
  "meta-externalfetcher",
  "facebookcatalog",
  "facebookbot",
  // Everything else that unfurls a pasted link.
  "twitterbot",
  "linkedinbot",
  "slackbot",
  "slack-imgproxy",
  "discordbot",
  "telegrambot",
  "whatsapp",
  "skypeuripreview",
  "pinterestbot",
  "redditbot",
  "embedly",
  "iframely",
  "vkshare",
  "bitlybot",
  // Search and SEO.
  "googlebot",
  "google-inspectiontool",
  "storebot-google",
  "bingbot",
  "bingpreview",
  "duckduckbot",
  "yandex",
  "baiduspider",
  "applebot",
  "sogou",
  "seznambot",
  "ahrefs",
  "semrush",
  "mj12bot",
  "dotbot",
  "petalbot",
  "bytespider",
  "amazonbot",
  // Model crawlers and assistant fetches.
  "gptbot",
  "chatgpt-user",
  "oai-searchbot",
  "claudebot",
  "claude-web",
  "anthropic-ai",
  "perplexitybot",
  "ccbot",
  "cohere-ai",
  "diffbot",
  "youbot",
  // Automation, monitoring and bare HTTP clients. None of these is a person
  // looking at a page, whoever started them.
  "headlesschrome",
  "phantomjs",
  "puppeteer",
  "playwright",
  "lighthouse",
  "pingdom",
  "uptimerobot",
  "statuscake",
  "gtmetrix",
  "python-requests",
  "python-urllib",
  "scrapy",
  "curl/",
  "wget/",
  "node-fetch",
  "axios/",
  "go-http-client",
  "okhttp",
  "java/",
  "libwww-perl",
  "apache-httpclient",
  "crawler",
  "spider",
] as const;

/**
 * The generic catch, and why it is exactly one string.
 *
 * A bare `bot` would be the obvious rule and it is the wrong one: **CUBOT** is
 * a phone brand, and its Android user agents carry `CUBOT_X30`,
 * `CUBOT NOTE 20 PRO`, `CUBOT KING KONG 5`. A substring test on `bot` throws
 * away real students on real handsets, and every looser separator this started
 * out with — `bot `, `bot;`, `bot)` — was caught by one of those model names in
 * tests/crawler.test.ts before it ever reached a device.
 *
 * What survives is the one convention every self-declared robot follows and no
 * device model does: the name, then a slash, then a version. `Googlebot/2.1`,
 * `Twitterbot/1.0`, `GPTBot/1.2`, `SomeBotNobodyHasHeardOf/3.2`. A phone puts
 * an underscore or a space after its brand, never a version.
 */
export const BOT_VERSION_MARKER = "bot/";

/**
 * The subset the browser pixel checks before it loads: the robots that can
 * reach it.
 *
 * The full list above is read on the server, where a lookup over some eighty
 * strings is free. The pre-hydration script in lib/pixel-boot.ts ships as
 * source inside every HTML response and reads its list out of the page, so it
 * carries only the robots that execute JavaScript — a `curl` never runs the
 * snippet and does not need to be named to it. Meta's own fetchers first,
 * because they are the case that was measured; then the search engines that
 * render pages; then the headless browsers everything else drives. The
 * version marker rides along as the generic catch, with the same CUBOT
 * reasoning as above.
 *
 * `satisfies` is what keeps this a subset rather than a second list: a token
 * here that is not in `CRAWLER_TOKENS` is a compile error, so the browser can
 * never refuse a user agent the server would have accepted.
 */
export const PIXEL_CRAWLER_TOKENS = [
  "facebookexternalhit",
  "facebookexternalua",
  "meta-externalagent",
  "meta-externalfetcher",
  "facebookcatalog",
  "facebookbot",
  "googlebot",
  "bingbot",
  "applebot",
  "headlesschrome",
  "phantomjs",
  "puppeteer",
  "playwright",
  "lighthouse",
  BOT_VERSION_MARKER,
] as const satisfies readonly ((typeof CRAWLER_TOKENS)[number] | typeof BOT_VERSION_MARKER)[];

/**
 * Whether this user agent belongs to a robot.
 *
 * A missing or empty user agent is **not** one. Every browser sends the header
 * and so does `sendBeacon`, so an absent one is either a test harness or a
 * privacy tool in front of a real person, and neither is worth losing a row —
 * or a conversion — over.
 */
export function isCrawler(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  if (CRAWLER_TOKENS.some((token) => ua.includes(token))) return true;
  return ua.includes(BOT_VERSION_MARKER);
}
