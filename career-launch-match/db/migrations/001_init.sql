-- =====================================================================
-- Career Launch Match: core schema
-- PostgreSQL 14+ (no extensions required)
-- =====================================================================

-- ---------- Accounts ----------
create table users (
  id               bigserial primary key,
  email            text not null,
  password_hash    text not null,
  role             text not null check (role in ('student', 'employer', 'admin')),
  full_name        text not null default '',
  timezone         text not null default 'America/New_York',
  email_verified_at timestamptz,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  last_login_at    timestamptz
);
create unique index users_email_key on users (lower(email));

create table sessions (
  id          bigserial primary key,
  user_id     bigint not null references users(id) on delete cascade,
  token_hash  bytea not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  user_agent  text,
  ip          text
);
create index sessions_user_idx on sessions (user_id);
create index sessions_expires_idx on sessions (expires_at);

-- One-time tokens for email verification and password resets
create table auth_tokens (
  id          bigserial primary key,
  user_id     bigint not null references users(id) on delete cascade,
  kind        text not null check (kind in ('verify_email', 'reset_password')),
  token_hash  bytea not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index auth_tokens_user_idx on auth_tokens (user_id, kind);

-- ---------- Reference data ----------
create table zip_codes (
  zip    char(5) primary key,
  city   text not null,
  state  char(2) not null,
  lat    double precision not null,
  lng    double precision not null
);
create index zip_codes_city_state_idx on zip_codes (lower(city), state);

create table skills (
  id        serial primary key,
  name      text not null unique,
  category  text not null default 'General',
  aliases   text[] not null default '{}'
);

-- ---------- Students ----------
create table student_profiles (
  user_id              bigint primary key references users(id) on delete cascade,
  headline             text,
  school               text,
  major                text,
  degree_level         text check (degree_level in ('high_school', 'associate', 'bachelor', 'master', 'doctoral', 'bootcamp', 'other')),
  grad_year            smallint check (grad_year between 1990 and 2100),
  zip                  char(5) references zip_codes(zip),
  search_radius_miles  smallint not null default 50 check (search_radius_miles in (10, 25, 50, 100, 250)),
  open_to_remote       boolean not null default true,
  job_types            text[] not null default '{internship,entry_level}',
  interests            text[] not null default '{}',
  phone                text,
  linkedin_url         text,
  portfolio_url        text,
  updated_at           timestamptz not null default now()
);

create table student_skills (
  user_id   bigint not null references users(id) on delete cascade,
  skill_id  int not null references skills(id) on delete cascade,
  source    text not null default 'manual' check (source in ('manual', 'resume')),
  added_at  timestamptz not null default now(),
  primary key (user_id, skill_id)
);

create table resumes (
  id                  bigserial primary key,
  user_id             bigint not null references users(id) on delete cascade,
  label               text not null,
  original_filename   text not null,
  storage_key         text not null unique,
  mime_type           text not null,
  size_bytes          int not null,
  extracted_text      text,
  extracted_skill_ids int[] not null default '{}',
  is_default          boolean not null default false,
  created_at          timestamptz not null default now()
);
create index resumes_user_idx on resumes (user_id);
create unique index resumes_one_default_idx on resumes (user_id) where is_default;

-- ---------- Employers ----------
create table companies (
  id           bigserial primary key,
  name         text not null,
  website      text,
  description  text,
  hq_zip       char(5) references zip_codes(zip),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'suspended')),
  created_by   bigint references users(id) on delete set null,
  created_at   timestamptz not null default now(),
  reviewed_at  timestamptz,
  reviewed_by  bigint references users(id) on delete set null,
  review_note  text
);
create unique index companies_name_key on companies (lower(name));

create table company_members (
  company_id  bigint not null references companies(id) on delete cascade,
  user_id     bigint not null references users(id) on delete cascade,
  role        text not null default 'owner' check (role in ('owner', 'recruiter')),
  primary key (company_id, user_id)
);
create index company_members_user_idx on company_members (user_id);

-- ---------- API connections (where outside job APIs plug in) ----------
create table api_connections (
  id                 bigserial primary key,
  name               text not null,
  provider           text not null check (provider in ('usajobs', 'greenhouse', 'lever', 'custom_json')),
  company_id         bigint references companies(id) on delete cascade,  -- null = platform-wide source
  config             jsonb not null default '{}',   -- non-secret settings
  secret_ciphertext  text,                          -- AES-256-GCM encrypted API key / auth header
  status             text not null default 'active' check (status in ('active', 'paused', 'pending_review', 'rejected')),
  schedule_minutes   int not null default 1440 check (schedule_minutes between 15 and 10080),
  next_run_at        timestamptz,
  last_run_at        timestamptz,
  last_run_status    text,
  last_error         text,
  created_by         bigint references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index api_connections_due_idx on api_connections (status, next_run_at);

create table import_runs (
  id             bigserial primary key,
  connection_id  bigint not null references api_connections(id) on delete cascade,
  trigger        text not null check (trigger in ('schedule', 'manual')),
  status         text not null default 'running' check (status in ('running', 'success', 'partial', 'failed')),
  started_at     timestamptz not null default now(),
  finished_at    timestamptz,
  fetched        int not null default 0,
  eligible       int not null default 0,
  inserted       int not null default 0,
  updated        int not null default 0,
  skipped        int not null default 0,
  closed         int not null default 0,
  errors         int not null default 0,
  error_message  text,
  skip_samples   jsonb not null default '[]'
);
create index import_runs_conn_idx on import_runs (connection_id, started_at desc);

-- ---------- Jobs ----------
create table jobs (
  id                  bigserial primary key,
  source              text not null check (source in ('usajobs', 'greenhouse', 'lever', 'custom_json', 'employer', 'sample')),
  connection_id       bigint references api_connections(id) on delete set null,
  external_id         text,
  company_id          bigint references companies(id) on delete set null,
  company_name        text not null,
  title               text not null,
  summary             text,
  description         text not null default '',
  job_type            text not null check (job_type in ('internship', 'entry_level')),
  workplace           text not null default 'onsite' check (workplace in ('onsite', 'hybrid', 'remote')),
  category            text,
  majors              text[] not null default '{}',
  pay_min             numeric(12, 2),
  pay_max             numeric(12, 2),
  pay_period          text check (pay_period in ('hour', 'week', 'month', 'year')),
  apply_url           text,
  apply_method        text not null default 'external' check (apply_method in ('external', 'in_platform')),
  required_documents  text,
  eligibility_reason  text not null,
  posted_at           timestamptz,
  closes_at           timestamptz,
  status              text not null default 'open' check (status in ('open', 'closed', 'draft', 'pending_review', 'removed')),
  first_seen_at       timestamptz not null default now(),
  last_seen_at        timestamptz not null default now(),
  created_by          bigint references users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  search_vector       tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(company_name, '') || ' ' || coalesce(category, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(summary, '') || ' ' || coalesce(description, '')), 'C')
  ) stored,
  unique (source, external_id)
);
create index jobs_search_idx on jobs using gin (search_vector);
create index jobs_listing_idx on jobs (status, job_type, posted_at desc);
create index jobs_company_idx on jobs (company_id);
create index jobs_connection_idx on jobs (connection_id);

create table job_locations (
  id      bigserial primary key,
  job_id  bigint not null references jobs(id) on delete cascade,
  label   text not null,
  city    text,
  state   char(2),
  zip     char(5),
  lat     double precision,
  lng     double precision
);
create index job_locations_job_idx on job_locations (job_id);
create index job_locations_geo_idx on job_locations (lat, lng);

create table job_skills (
  job_id    bigint not null references jobs(id) on delete cascade,
  skill_id  int not null references skills(id) on delete cascade,
  primary key (job_id, skill_id)
);
create index job_skills_skill_idx on job_skills (skill_id);

-- ---------- Student activity ----------
create table saved_jobs (
  user_id     bigint not null references users(id) on delete cascade,
  job_id      bigint not null references jobs(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, job_id)
);

create table applications (
  id                bigserial primary key,
  user_id           bigint not null references users(id) on delete cascade,
  job_id            bigint references jobs(id) on delete set null,
  title             text not null,
  company_name      text not null default '',
  location_label    text,
  link              text,
  status            text not null default 'interested'
                    check (status in ('interested', 'applied', 'interview', 'offer', 'rejected', 'withdrawn')),
  applied_at        timestamptz,
  next_action_on    date,
  next_action_note  text,
  notes             text,
  resume_id         bigint references resumes(id) on delete set null,
  via_platform      boolean not null default false,
  cover_note        text,
  employer_status   text check (employer_status in ('new', 'reviewing', 'interview', 'offer', 'declined')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index applications_user_job_key on applications (user_id, job_id) where job_id is not null;
create index applications_user_idx on applications (user_id, updated_at desc);
create index applications_followup_idx on applications (next_action_on) where next_action_on is not null;

create table application_events (
  id              bigserial primary key,
  application_id  bigint not null references applications(id) on delete cascade,
  at              timestamptz not null default now(),
  kind            text not null check (kind in ('created', 'status', 'note', 'reminder', 'employer_status', 'applied_in_platform')),
  from_status     text,
  to_status       text,
  detail          text
);
create index application_events_app_idx on application_events (application_id, at);

-- ---------- Notifications ----------
create table notification_prefs (
  user_id            bigint primary key references users(id) on delete cascade,
  email_followups    boolean not null default true,
  email_deadlines    boolean not null default true,
  email_status       boolean not null default true,
  deadline_days      smallint not null default 3 check (deadline_days between 1 and 14),
  followup_days      smallint not null default 7 check (followup_days between 2 and 30)
);

create table notifications (
  id          bigserial primary key,
  user_id     bigint not null references users(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text,
  link        text,
  dedupe_key  text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  unique (user_id, dedupe_key)
);
create index notifications_user_idx on notifications (user_id, created_at desc);

create table email_outbox (
  id          bigserial primary key,
  user_id     bigint references users(id) on delete set null,
  to_email    text not null,
  subject     text not null,
  text_body   text not null,
  html_body   text,
  status      text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'logged')),
  attempts    int not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create index email_outbox_queue_idx on email_outbox (status, created_at);
