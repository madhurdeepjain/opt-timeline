-- The Reddit app (devvit/) replaces the cookie-based scraper. It keeps comment
-- text and authors inside Reddit, so the public table loses those columns, and
-- it deletes (rather than de-links) rows whose comment was deleted.

-- ── Explicit grants ──────────────────────────────────────────────────────────
-- Supabase no longer grants API roles access to new public tables by default
-- (Oct 2026), so spell out what each role may do. Public: read only (RLS also
-- allows only SELECT). service_role (the secret key the app uses): read/write.
revoke insert, update, delete, truncate on public.timeline, public.meta from anon, authenticated;
grant select on public.timeline, public.meta to anon, authenticated;
grant select, insert, update, delete on public.timeline, public.meta to service_role;

-- ── Seed: the scraper's edit times ───────────────────────────────────────────
-- Reddit tells apps only *whether* a comment was edited, not when, and the
-- parser needs that time to place yearless dates ("12/28"). The scraper knew
-- it, so its value is kept here with a hash of the text it was recorded for;
-- the app reads this once and uses a time only while the text is unchanged.
-- Not public: RLS on, no policies, so only the secret key can read it.
create table if not exists public.last_seen_seed (
  comment_id     text primary key,
  last_seen_utc  timestamptz not null,
  body_md5       text not null
);
alter table public.last_seen_seed enable row level security;
revoke all on public.last_seen_seed from anon, authenticated;
grant select on public.last_seen_seed to service_role;

insert into public.last_seen_seed (comment_id, last_seen_utc, body_md5)
select comment_id, coalesce(last_seen_utc, created_utc), md5(raw_text)
from public.timeline
where raw_text is not null
  and raw_text <> ''
  and comment_id not like 'anon-%'
  and coalesce(last_seen_utc, created_utc) is not null
on conflict (comment_id) do nothing;

-- ── No comment text or usernames in the public table ─────────────────────────
alter table public.timeline drop column if exists author;
alter table public.timeline drop column if exists raw_text;

-- De-linked "anon-" rows (from deleted comments) are no longer written; the
-- app's first push deletes them along with every other row it doesn't re-send.
--
-- last_seen_seed is needed only until the app's first full read (its status
-- then says "Seed no longer needed"); drop it after that:
--   drop table public.last_seen_seed;
