/**
 * Where an avatar lives, and how it is swept when its owner leaves.
 *
 * The bucket is **public**. `getPublicUrl` hands anyone a link, and the link is
 * derived from the user id — so an object left behind after an account is
 * deleted is a photo of a person who asked us to forget them, still being
 * served, at a guessable address, forever. Removing it is the one part of
 * account deletion that cannot be caught up later: the profile row is the only
 * record that a file was theirs, and the deletion takes that row too.
 *
 * So the key shape lives here, next to the sweep that depends on it, rather
 * than being written once in the uploader and once more in the delete route
 * with a test regex holding the two together. `checkAvatar` builds a key;
 * `isAvatarKey` recognises one; `avatarKeys` enumerates every key an account
 * could occupy. All three are the same fact.
 */

/**
 * The formats a browser renders as a picture and nothing else, and the
 * extension each is stored under. See lib/avatar.ts for what got through
 * before there was an allowlist at all.
 */
export const AVATAR_TYPES: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/**
 * The same allowlist, as the two avatar pickers' filter. Both had it typed out
 * a second time; the picker offering a format the check refuses is a file a
 * student can choose and then be told off for.
 */
export const AVATAR_ACCEPT = Object.keys(AVATAR_TYPES).join(",");

/** Does this object key belong to `uid`? The sweep's whole definition of "mine". */
export function isAvatarKey(name: string, uid: string): boolean {
  // An empty uid would make this true of every key in the bucket, which on the
  // deletion path is every account's photo.
  if (!uid) return false;
  return name === uid || name.startsWith(`${uid}.`);
}

/**
 * Every object key an avatar for `uid` could be stored at.
 *
 * Derivable, which is the point: a bucket listing is a network call that can
 * fail, and when it does this is still enough to remove the picture that is
 * actually there. The bare `uid` is included because `isAvatarKey` counts it as
 * theirs — nothing in the app writes that key, and a remove of a key that
 * isn't there costs a name in a request body.
 */
export function avatarKeys(uid: string): string[] {
  if (!uid) return [];
  const exts = [...new Set(Object.values(AVATAR_TYPES))];
  return [uid, ...exts.map((ext) => `${uid}.${ext}`)];
}

/** Just enough of a Supabase storage bucket to sweep one, so a fake can be one. */
export type AvatarBucket = {
  list(
    path: string,
    options: { search: string },
  ): Promise<{ data: { name: string }[] | null; error: unknown }>;
  remove(paths: string[]): Promise<{ error: unknown }>;
};

export type AvatarSweep = {
  /** The keys the remove was asked for — empty when there was nothing to ask. */
  removed: string[];
  /** The listing failed, so `removed` is the derivable set and not what exists. */
  listError: unknown;
  /** The remove itself failed. The photo is still public; say so in the log. */
  removeError: unknown;
};

/**
 * Remove every stored avatar belonging to `uid`.
 *
 * The listing is how orphans are found: uploads are keyed `<uid>.<ext>`, so
 * somebody who changed file type has an old object under the old extension,
 * and only the bucket knows which extensions those are.
 *
 * When the listing fails, the sweep does **not** stop. That was the bug: the
 * error was discarded, `mine` came back empty, the `remove` was skipped on the
 * grounds that there was nothing to remove, and the account was deleted a few
 * lines later — leaving the photo public with the last record of who it
 * belonged to gone. A failed listing now falls back to `avatarKeys`, which
 * gets the picture that is actually there and misses only the orphans.
 *
 * Never throws. Both halves are reported instead, because the caller is a
 * deletion that must finish either way: an account that can still be logged
 * into is worse than a leftover object, and a leftover object nobody logged is
 * worse than both.
 */
export async function sweepAvatars(bucket: AvatarBucket, uid: string): Promise<AvatarSweep> {
  if (!uid) return { removed: [], listError: null, removeError: null };

  let listed: { name: string }[] | null = null;
  let listError: unknown = null;
  try {
    const result = await bucket.list("", { search: uid });
    listed = result.data ?? null;
    listError = result.error ?? null;
  } catch (err) {
    listError = err;
  }

  // A listing that answered is authoritative — it names the orphans as well as
  // the current file, and nothing else. Only a failure falls back to guessing.
  const keys = listError || !listed
    ? avatarKeys(uid)
    : listed.map((f) => f.name).filter((name) => isAvatarKey(name, uid));
  if (keys.length === 0) return { removed: [], listError, removeError: null };

  let removeError: unknown = null;
  try {
    const result = await bucket.remove(keys);
    removeError = result.error ?? null;
  } catch (err) {
    removeError = err;
  }

  return { removed: keys, listError, removeError };
}
