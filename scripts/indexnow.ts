/**
 * `npm run indexnow` — announce this site's pages to Bing, Yandex, Seznam and
 * Naver in one POST.
 *
 * Run it after a deploy that adds or changes a public page. The reasoning for
 * doing this at all, and the two things that silently break it, are in
 * lib/indexnow.ts.
 *
 * It checks the key file over the network before submitting. That check is the
 * point of the script rather than an extra: the API answers `202 Accepted`
 * before it has fetched the key, so a submission from a host whose key file is
 * missing or wrong looks exactly like a successful one and is discarded
 * minutes later with nobody told. Verifying first turns that into a failure
 * here, where someone is watching.
 */
import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_KEY,
  INDEXNOW_KEY_PATH,
  indexNowBody,
} from "../lib/indexnow";
import { SITE_ORIGIN } from "../lib/public-pages";

async function main(): Promise<void> {
  const body = indexNowBody();
  const keyUrl = `${SITE_ORIGIN}${INDEXNOW_KEY_PATH}`;

  const key = await fetch(keyUrl, { cache: "no-store" });
  if (!key.ok) {
    throw new Error(
      `${keyUrl} answered ${key.status}. The key file has to be live on the ` +
        `deployed site before a submission counts — deploy first, then run this.`,
    );
  }
  const served = (await key.text()).trim();
  if (served !== INDEXNOW_KEY) {
    throw new Error(
      `${keyUrl} serves "${served}" but the key is "${INDEXNOW_KEY}". ` +
        `The file's name and its contents both have to be the key.`,
    );
  }

  const res = await fetch(INDEXNOW_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  const text = (await res.text()).trim();

  // 200 and 202 are both success; 202 means "accepted, key not checked yet",
  // which is the normal answer and the reason for the verification above.
  if (!res.ok) {
    throw new Error(`IndexNow answered ${res.status} ${res.statusText}${text ? `: ${text}` : ""}`);
  }
  console.log(`IndexNow ${res.status}: submitted ${body.urlList.length} URLs for ${body.host}`);
  for (const url of body.urlList) console.log(`  ${url}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
