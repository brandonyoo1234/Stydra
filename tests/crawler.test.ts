/**
 * The robot filter, held to the two mistakes it can make.
 *
 * This exists because of a measurement, not a theory: one tap out of Instagram
 * on 2026-08-31 produced two real `/try` events and eight more from Meta's link
 * fetcher, spread over four invented `anon_id`s inside 2.7 seconds. See the
 * header of lib/crawler.ts.
 *
 * Both directions cost money, which is why the table below is roughly half
 * negatives:
 *
 *   - **A robot we miss** inflates the denominator every read of the funnel
 *     divides by, and — the expensive half — is relayed to the Conversions API,
 *     where an ad set optimises towards it.
 *   - **A student we mistake for a robot** loses their row and, worse, has
 *     their `Lead` withheld from Meta. The campaign paid for that click and
 *     then never gets told it worked.
 *
 * The negatives are therefore not decorative. Three of them encode a specific
 * near-miss: `CUBOT` is a real phone brand, and `Instagram`, `Pinterest` and
 * `Snapchat` are what those apps' in-app browsers send for a real person.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOT_VERSION_MARKER, CRAWLER_TOKENS, isCrawler } from "../lib/crawler";
import { IN_APP_TOKENS } from "../lib/webview";

/** The one that was actually observed, plus its neighbours. */
const ROBOTS = [
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "facebookexternalhit/1.1",
  "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
  "meta-externalfetcher/1.1",
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  "Twitterbot/1.0",
  "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
  "WhatsApp/2.23.20.0 A",
  "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  "Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)",
  "Mozilla/5.0 (compatible; PerplexityBot/1.0)",
  "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
  "Mozilla/5.0 (compatible; Bytespider; spider-feedback@bytedance.com)",
  "curl/8.4.0",
  "python-requests/2.31.0",
  "Go-http-client/1.1",
  "node-fetch/1.0 (+https://github.com/bitinn/node-fetch)",
  "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (compatible; SomeNewCrawler/1.0)",
  // The generic suffix rule, on a name no list here could have anticipated.
  "Mozilla/5.0 (compatible; QuiteNovelBot/3.2; +http://example.invalid)",
];

/**
 * Real user agents, and the ones that cost the most to get wrong are the ones
 * a Meta advert actually delivers.
 */
const PEOPLE = [
  // The advert's own audience: Instagram's and Facebook's in-app browsers.
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 329.0.0.41.93 (iPhone14,3; iOS 17_5)",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 [FBAN/FBIOS;FBAV/456.0.0.32.108;FBBV/1234]",
  "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/440.0.0.31.117;]",
  // CUBOT is a phone, not a robot. A substring test on "bot" fails here.
  "Mozilla/5.0 (Linux; Android 10; CUBOT_X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.120 Mobile Safari/537.36",
  "Mozilla/5.0 (Linux; Android 11; CUBOT NOTE 20 PRO) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/96.0.4664.104 Mobile Safari/537.36",
  // Other apps' in-app browsers, which are people too.
  "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [Pinterest/iOS]",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/12.60.0.42",
  "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 [LinkedInApp]",
  // And ordinary browsers.
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:124.0) Gecko/20100101 Firefox/124.0",
];

test("the fetchers that follow a shared link are recognised", () => {
  for (const ua of ROBOTS) assert.equal(isCrawler(ua), true, ua);
});

test("nobody a Meta advert delivers is mistaken for one", () => {
  for (const ua of PEOPLE) assert.equal(isCrawler(ua), false, ua);
});

test("a missing user agent is not a robot", () => {
  // Every browser sends the header and so does sendBeacon, so an absent one is
  // a test harness or a privacy tool in front of a person. Losing that row —
  // and the conversion behind it — costs more than the row is worth.
  for (const nothing of [null, undefined, ""])
    assert.equal(isCrawler(nothing), false);
});

test("the match is case-insensitive, because nothing agrees on capitalisation", () => {
  assert.equal(isCrawler("FACEBOOKEXTERNALHIT/1.1"), true);
  assert.equal(isCrawler("facebookExternalHit/1.1"), true);
});

test("no token is a substring of the in-app browser tokens it sits next to", () => {
  // The two lists are read against the same user agent and answer opposite
  // questions: `IN_APP_TOKENS` says "a real person, inside Instagram" and this
  // one says "not a person at all". A token common to both would make the
  // advert's own audience unreachable and it would show up as a funnel that
  // records nothing while the ad account reports clicks.
  for (const token of CRAWLER_TOKENS) {
    for (const app of IN_APP_TOKENS) {
      const a = token.toLowerCase();
      const b = app.toLowerCase();
      assert.ok(!a.includes(b) && !b.includes(a), `${token} overlaps ${app}`);
    }
  }
});

test("the generic rule needs a version, so a phone brand is not a robot", () => {
  // The rule that keeps CUBOT a phone. Every looser separator tried here first
  // — "bot ", "bot;", "bot)" — was killed by one of these three model names.
  assert.equal(BOT_VERSION_MARKER, "bot/");
  for (const phone of [
    "Mozilla/5.0 (Linux; Android 10; CUBOT_X30) Chrome/91.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 11; CUBOT NOTE 20 PRO) Chrome/96.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Linux; Android 10; CUBOT KING KONG 5) Chrome/91.0 Mobile Safari/537.36",
  ]) {
    assert.equal(isCrawler(phone), false, phone);
  }
  // And a name no list in this repo could have anticipated is still caught.
  assert.equal(isCrawler("Mozilla/5.0 (compatible; QuiteNovelBot/3.2)"), true);
});
