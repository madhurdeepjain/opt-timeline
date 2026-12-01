-- The Reddit app no longer talks to this database (Reddit didn't approve the
-- fetch domain), so the scraper-era edit times it was going to load once are
-- not needed. They held comment ids and text hashes: drop them.
drop table if exists public.last_seen_seed;
