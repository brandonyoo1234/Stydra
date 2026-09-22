-- Give the demo cap an identity that isn't an IP address (/api/try).
-- Safe to run more than once (idempotent). Reversible: drop the column.
--
-- The bug this fixes is the single most expensive one in the paid-traffic
-- funnel. `anon_try_usage` counts ONE demo per hashed IP, ever. On a phone
-- that is not one visitor: mobile carriers put tens of thousands of
-- subscribers behind a handful of egress addresses (CGNAT), and every ad click
-- that lands on /try from a phone shares an IP with everyone else on that
-- carrier in that region. The first of them gets the demo. Every one after
-- reads "You've already used your free demo pack" for a pack they have never
-- seen — a paid click, refused at the door, by a message that reads as a lie.
--
-- So the lifetime count moves to `anon_id`: a random id in an HttpOnly,
-- HMAC-signed cookie minted by the route (lib/anon-cookie.ts). It is not
-- readable by the page's JavaScript, which is the whole point — an identity
-- that decides who gets a paid model call must not be one the browser can hand
-- itself a fresh copy of. `stydra_anon` in lib/funnel.ts is the opposite kind
-- of id, deliberately: JS-readable, for counting, and never consulted here.
--
-- ip_hash keeps its column and its index and stops being the lifetime key. It
-- becomes a velocity ceiling instead — so many demos per IP per hour — which
-- is what actually stops a script while letting a carrier's worth of real
-- people through. See ANON_TRY_IP_PER_HOUR in lib/anon-quota.ts.
--
-- Nullable, and the code runs without it: with ANON_COOKIE_SECRET unset no
-- cookie is minted, `anon_id` stays null on every row, and the cap behaves
-- exactly as it does today. A deploy can therefore land before this file is
-- pasted, and the route falls back to the IP-only path if the column is
-- missing (42703 / PGRST204).
alter table anon_try_usage add column if not exists anon_id text;

-- The lifetime count, and the unclaimed-row lookup at claim time. created_at
-- is in the index because the claim takes the oldest row.
create index if not exists anon_try_usage_anon_idx
  on anon_try_usage (anon_id, created_at);

-- Note for whoever reads funnel_events.refusal_code on demo_refused rows: the
-- values are demo_ip_used, demo_day_global and demo_unavailable, plus
-- demo_ip_velocity, which is the hourly ceiling above. The last one is logged
-- in our own table only; the visitor is answered with demo_day_global, because
-- "you have already used your demo" is untrue for the person who has just been
-- caught by somebody else's burst.
--
-- `where event = 'demo_refused'`, and not merely `where refusal_code is not
-- null`: the same column now carries a surface label on upgrade_shown and
-- initiate_checkout rows. See db/funnel-events.sql.
