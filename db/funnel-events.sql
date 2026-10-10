-- First-party funnel log (/api/events → funnel_events), and the source the
-- Meta Conversions API relay reads its match data from.
-- Safe to run more than once (idempotent). Reversible: drop the table.
--
-- Why this table exists: there is no analytics of any kind on this site, so
-- nothing can answer "how many people who saw the demo went on to sign up".
-- Meta's own reporting cannot answer it either — it only ever sees the events
-- an ad account is allowed to attribute, it deduplicates and models on top of
-- them, and it goes dark on the visitors who arrived from anywhere else. This
-- table is the copy nobody else owns: one row per event, queryable in the SQL
-- editor, and the denominator for every rate the ad spend gets judged on.
--
-- Modelled on db/anon-try.sql: RLS on with no policies, so the publishable key
-- that ships inside the app's own JavaScript can neither read nor write it.
-- Only the service role touches it, from app/api/events/route.ts.
--
-- Deliberately NOT `references auth.users`. The overwhelming majority of rows
-- are written before there is an account at all, and a foreign key would make
-- the log's survival depend on the account outliving it — a deleted account
-- would take its own funnel history with it and quietly move every historical
-- rate. The uuid left behind identifies nobody once the account is gone, which
-- is the same trade db/anon-try.sql already makes for `claimed_by`.
create table if not exists funnel_events (
  id bigserial primary key,

  -- The taxonomy, closed. A check constraint rather than an enum type because
  -- adding a value to an enum is a migration with a lock and adding one here
  -- is a one-line replace — and because the constraint is the thing that makes
  -- a typo in the client a write that fails loudly in a log rather than a
  -- category nobody notices is missing from the readout for a fortnight.
  --
  -- Five of these are Meta's names lowercased (view_content, lead,
  -- complete_registration, initiate_checkout, purchase) and seven exist only
  -- here (page_view, upgrade_shown, demo_refused, demo_sample, signup_submitted,
  -- claim_lost, first_pack) — nine with share_created and share_saved, the two
  -- ends of the share loop, and eleven with first_study and return_visit, the
  -- two the retention work is measured against: the first recall session an
  -- account ever opens, and a signed-in visit on a later day than the one
  -- before it. The first-party-only ones are the ones that carry the
  -- denominators: a landing→demo rate needs the landing views, and Meta is
  -- never told about those because volume costs money and answers nothing it
  -- optimises on. demo_sample is a press of /try's "sample notes" button — a
  -- canned pack, not a generation, so never a lead and never relayed.
  --
  -- This list and FUNNEL_EVENTS in lib/funnel.ts are one list: a name in the
  -- client that is not here is a row this constraint refuses, and the route
  -- drops it with a 204 and a console.error.
  event text not null check (event in (
    'page_view', 'view_content', 'lead', 'complete_registration',
    'initiate_checkout', 'purchase', 'upgrade_shown', 'demo_refused',
    'demo_sample', 'signup_submitted', 'claim_lost', 'first_pack',
    'share_created', 'share_saved', 'first_study', 'return_visit',
    -- The signed-out press of a buy button on /upgrade. Not initiate_checkout:
    -- no form opened, and that name is relayed to Meta as a conversion. Not
    -- upgrade_shown either, which is the denominator this would be measured
    -- against. Until this statement is re-run the client fires it and the
    -- constraint refuses it, which costs a 204 and nothing else.
    'checkout_intent'
  )),

  -- The same uuid the browser's pixel call used, so Meta can fold the two
  -- reports of one event into one event. It is also what makes a retried
  -- beacon or a replayed webhook identifiable here rather than counted twice.
  event_id uuid,

  -- The browser, and the account if there is one. Most rows have only the
  -- first; the join between them is what turns "someone tried the demo" and
  -- "someone signed up" into one funnel instead of two counts.
  anon_id text,
  user_id uuid,

  path text,
  locale text,

  -- Where the visit came from, captured first-touch. utm_campaign is the
  -- column every rate query groups by.
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  fbclid text,

  -- True inside Instagram's or Facebook's in-app browser. This is a column
  -- rather than something to be dug out of a user-agent later because it is
  -- the split that decides what to fix next: a funnel that converts in Safari
  -- and dies in the webview is a different problem from one that is simply
  -- badly targeted, and the two are indistinguishable in an aggregate.
  webview boolean,

  -- What the row is about, beyond its event name.
  --
  -- On demo_refused rows: which refusal — demo_ip_used, demo_day_global,
  -- demo_unavailable. The cap dashboard is a group-by on this column, and
  -- it is the canary for the demo cap turning paid clicks away.
  --
  -- On upgrade_shown and initiate_checkout rows: which surface put the price
  -- on the screen — nudge, quota_prompt, wall, last_free_pack, pricing_page,
  -- home, settings, profile. Ten screens fire upgrade_shown under one name
  -- and `path` separates only some of them, so shown→checkout could not be
  -- read per surface; both halves of that rate carry the same label now.
  -- A `surface` column would have been cleaner and is a migration, which is
  -- the trade being made here.
  --
  -- On page_view rows with path /invite/*: what the reader arrived at —
  -- invite_live, invite_dead (expired, or never resolved) or invite_unreached
  -- (the load failed on our side).
  --
  -- On page_view rows whose label starts ev_: A DIFFERENT EVENT, kept under
  -- this name because the table refused its own. A table that already exists
  -- keeps the event list it was created with until the alter block below is
  -- re-run, and production's predates demo_sample, signup_submitted,
  -- share_created, share_saved, first_study, return_visit and checkout_intent.
  -- app/api/events/route.ts answers that one refusal (23514 naming
  -- funnel_events_event_check) by inserting the same row as a page_view
  -- labelled ev_<name>, or ev_<name>:<label> when the event carried a label of
  -- its own, e.g. ev_checkout_intent:pricing_page. event_id, anon_id, user_id,
  -- path, locale, the utm columns and webview are the event's own. Until the
  -- alter block has been run against the live table:
  --
  --   a page-view count needs
  --     and (refusal_code is null or refusal_code not like 'ev\_%')
  --   and each of the seven is
  --     event = '<name>' or refusal_code like 'ev\_<name>%'
  --
  -- The second form keeps working afterwards and reads the rows from before
  -- and after the widening as one series. Nothing is backfilled by re-running
  -- this file; the ev_ rows stay page_view rows.
  --
  -- So: this column is no longer a synonym for "this row is a refusal".
  -- Group by `event` as well, or a demo cap count silently picks up every
  -- price impression in the app.
  refusal_code text,

  created_at timestamptz not null default now()
);

-- Idempotent upgrades for a table created before a column existed.
alter table funnel_events add column if not exists refusal_code text;
alter table funnel_events add column if not exists webview boolean;

-- And for a table created before demo_sample, signup_submitted, share_created,
-- share_saved, first_study or return_visit joined the taxonomy: the inline check
-- above only applies on create, so an existing table keeps the list it was made
-- with — which is why THIS BLOCK HAS TO BE RE-RUN whenever a name is added, or
-- every row carrying the new name is refused with 23514 and dropped by
-- app/api/events/route.ts with a 204 nothing on the screen can see. Re-issued
-- under the name Postgres gives an inline column check (<table>_<column>_check), so this replaces rather than
-- duplicates.
--
-- This list must be the inline one above, verbatim. It drifted once already —
-- signup_submitted was added to the create-table list and not to this one, so
-- re-running this file against the live table would have installed a constraint
-- that rejects the event the file had just been edited to allow, and every
-- signup_submitted row would have been dropped with a 204 no gate can see.
-- tests/funnel-log.test.ts is what now holds the two lists and FUNNEL_EVENTS
-- together; if you add an event name, all three change.
alter table funnel_events drop constraint if exists funnel_events_event_check;
alter table funnel_events add constraint funnel_events_event_check check (event in (
  'page_view', 'view_content', 'lead', 'complete_registration',
  'initiate_checkout', 'purchase', 'upgrade_shown', 'demo_refused',
  'demo_sample', 'signup_submitted', 'claim_lost', 'first_pack',
  'share_created', 'share_saved', 'first_study', 'return_visit',
  'checkout_intent'
));

-- Every rate query is "count of event X in a window", and every drill-down
-- starts from one browser's rows in order.
create index if not exists funnel_events_event_created_idx
  on funnel_events (event, created_at);
create index if not exists funnel_events_anon_idx
  on funnel_events (anon_id);

-- RLS on with NO policies: the anon/publishable key can neither read nor
-- write. Only the service role (which bypasses RLS) touches this table, from
-- the server. Deliberate — a table anyone could read is a list of who visited
-- what and when, and a table anyone could write is a table of made-up rates.
alter table funnel_events enable row level security;
