-- Resume files live in the database, so hosts that wipe their disk on restart (like Heroku) never lose them.
-- Older installs may still have files in storage/; the app reads those as a fallback.
create table if not exists resume_files (
  storage_key  text primary key,
  user_id      bigint not null references users(id) on delete cascade,
  data         bytea not null,
  created_at   timestamptz not null default now()
);
create index if not exists resume_files_user_idx on resume_files (user_id);

-- If a dyno restarts during an import, its run would stay "running" forever
update import_runs set status = 'failed', finished_at = now(), error_message = 'Interrupted (the server restarted).'
 where status = 'running' and started_at < now() - interval '1 hour';
