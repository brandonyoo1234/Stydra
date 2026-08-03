-- A card count that doesn't cost the cards. Safe to run more than once.
-- Reversible: alter table public.packs drop column card_count;
--
-- Several reads in the app want one number off a pack row — how many cards it
-- has — and there is no way to ask PostgREST for the length of a jsonb array,
-- so every one of them asked for the array. The whole array. Every question and
-- every answer of every pack, parsed in a browser, to render "24 cards".
--
-- The one that is not merely wasteful is app/api/leaderboard/route.ts. It runs
-- on the service role, across every friend of whoever is looking, and its own
-- row type in lib/leaderboard.ts says "Only what the tally needs from a pack.
-- Never the cards themselves." Thirty friends with eight packs each is a
-- megabyte of other people's flashcards through a serverless function, per
-- page view, to add up thirty numbers.
--
-- A stored generated column moves that count into the row. It costs four bytes
-- per pack, Postgres keeps it correct on every insert and update with no
-- application code involved, and it cannot drift from the array it counts
-- because it is not a copy of anything — it is the array's length, recomputed
-- by the database whenever the array changes.
--
-- The expression is the exact one the app has always used. lib/pack-shape.ts:
--
--   storedCardCount(value) = Array.isArray(value) ? value.length : 0
--
-- which is `case when jsonb_typeof(flashcards) = 'array' then
-- jsonb_array_length(flashcards) else 0 end` — a null column, a JSON null, an
-- object, and a string that happens to hold JSON all count zero rather than
-- throwing or, in the string's case, reporting its characters.
--
-- Until this runs, the app reads `flashcards` exactly as it does today:
-- lib/pack-counts.ts asks for `card_count`, recognises Postgres's
-- undefined-column error, and falls back for the life of the process. So this
-- is a speed-up to apply when convenient, not a migration the code is waiting
-- on. Nothing breaks if it is never run, and nothing breaks if it is run
-- twice.
--
-- One caveat worth knowing before you paste it: adding a stored generated
-- column rewrites the table under an ACCESS EXCLUSIVE lock. On a `packs` table
-- of this size that is milliseconds; it is mentioned because it is the kind of
-- thing that stops being milliseconds later.

do $$
declare
  column_type regtype;
begin
  if exists (
    select 1 from pg_attribute
    where attrelid = 'public.packs'::regclass
      and attname = 'card_count'
      and attnum > 0
      and not attisdropped
  ) then
    raise notice 'public.packs.card_count already exists — nothing to do';
    return;
  end if;

  -- json and jsonb are different types with differently-named functions, and
  -- which one this column is was decided by whoever first created the table.
  -- Reading it here rather than assuming is the difference between a migration
  -- that works and one that fails on a syntax error naming a function.
  select atttypid::regtype into column_type
  from pg_attribute
  where attrelid = 'public.packs'::regclass
    and attname = 'flashcards'
    and attnum > 0
    and not attisdropped;

  if column_type = 'jsonb'::regtype then
    execute $ddl$
      alter table public.packs
        add column card_count integer
        generated always as (
          case when jsonb_typeof(flashcards) = 'array'
               then jsonb_array_length(flashcards)
               else 0 end
        ) stored
    $ddl$;
  elsif column_type = 'json'::regtype then
    execute $ddl$
      alter table public.packs
        add column card_count integer
        generated always as (
          case when json_typeof(flashcards) = 'array'
               then json_array_length(flashcards)
               else 0 end
        ) stored
    $ddl$;
  else
    -- Refused rather than guessed. A count that doesn't mean what
    -- storedCardCount means is worse than no count at all: the app would
    -- believe it, and every XP total and card badge in the product is built
    -- on it.
    raise exception
      'public.packs.flashcards is %, not json or jsonb — card_count would not mean what the app reads',
      coalesce(column_type::text, 'missing');
  end if;

  raise notice 'public.packs.card_count added';
end $$;

-- PostgREST serves from a cached copy of the schema and will answer with
-- "column packs.card_count does not exist" until it reloads. Supabase reloads
-- it on DDL by itself; this is the belt to that pair of braces, and costs
-- nothing if the reload already happened.
notify pgrst, 'reload schema';

-- Check afterwards — the two numbers in every row should match:
--
--   select id,
--          card_count,
--          case when jsonb_typeof(flashcards) = 'array'
--               then jsonb_array_length(flashcards) else 0 end as recomputed
--   from packs
--   where card_count is distinct from (
--     case when jsonb_typeof(flashcards) = 'array'
--          then jsonb_array_length(flashcards) else 0 end
--   );
--
-- It cannot return rows — Postgres computes the column from that expression —
-- which is the point: there is no drift to check for, only a definition to
-- read back.
