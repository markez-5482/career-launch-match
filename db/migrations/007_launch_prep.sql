-- The same job can arrive from two places (e.g. a company's own Greenhouse board and The Muse).
-- duplicate_of points at the copy we keep, so search shows each job once.
alter table jobs add column if not exists duplicate_of bigint references jobs(id) on delete set null;
create index if not exists jobs_duplicate_idx on jobs (duplicate_of) where duplicate_of is not null;

-- Email retries wait a little longer each time (1, 5, 15, 60 minutes) instead of failing within 5 minutes
alter table email_outbox add column if not exists next_attempt_at timestamptz;
