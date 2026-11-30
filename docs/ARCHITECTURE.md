# Architecture

## Big picture

```
 Browser (public/: HTML + CSS + JS modules)
    │  JSON over HTTPS, session cookie, X-CLM-Request header
    ▼
 Node.js + Express (src/app.js)
    ├── routes/        auth · public · student (/api/me) · employer · admin
    ├── services/      jobSearch · importer · reminders · mailer · resumes · resumeReview
    ├── scheduler      every 60 s: run due imports → close expired jobs → reminders → send emails
    │
    ├──► PostgreSQL    all data (20 tables)
    ├──► storage/      uploaded resume files (private, never served publicly)
    ├──► SMTP          outgoing email (optional in development)
    └──► Outside APIs  USAJOBS · Greenhouse · Lever · custom JSON (through safeFetch)
```

## Database tables

| Area | Tables | Notes |
|---|---|---|
| Accounts | `users`, `sessions`, `auth_tokens` | One `users` table with a `role` of student, employer or admin. Session and reset tokens are stored only as SHA-256 hashes. |
| Reference | `zip_codes`, `skills` | 42,555 US ZIP codes with latitude/longitude for distance search; a skills dictionary with aliases. |
| Students | `student_profiles`, `student_skills`, `resumes` | One profile per student; skills link to the dictionary (source: manual or resume); up to 10 resumes, with one default. |
| Employers | `companies`, `company_members` | A company starts `pending`; an admin approves it. |
| Sources | `api_connections`, `import_runs` | One row per outside API; non-secret settings in `config` (JSONB), the key encrypted in `secret_ciphertext`; every run is logged. |
| Jobs | `jobs`, `job_locations`, `job_skills` | Unique on `(source, external_id)` so re-imports update rather than duplicate. Full-text search uses a generated `search_vector` column. |
| Activity | `saved_jobs`, `applications`, `application_events` | Applications keep a snapshot of the title and company, so the tracker survives a deleted job; every status change is logged. |
| Messages | `notifications`, `notification_prefs`, `email_outbox` | `dedupe_key` makes each reminder fire once; emails are queued, then sent by the scheduler. |

## How an import works (`services/importer.js`)

1. A PostgreSQL advisory lock stops the same connection from running twice at once.
2. `connector.fetchJobs()` calls the API (USAJOBS pages through results; feeds return everything at once).
3. `connector.normalize()` converts each item to the standard job shape.
4. `prepareJob()` runs the **eligibility check**, reads skills from the text, and geocodes locations through `zip_codes` (or uses the API’s own latitude/longitude).
5. Jobs are upserted in batches of 100, inside transactions.
6. Jobs from this connection that weren’t in the feed this time are marked `closed`.
7. The counts and up to 25 example skip reasons are saved to `import_runs`.

## Student-eligibility rules (`lib/eligibility.js`)

- **Blocked:** senior titles (senior, lead, manager, director, supervisory, and similar), job grades III and above, “N+ years of experience” where N is more than 2, and an existing security clearance required.
- **Allowed:** internship and co-op titles; entry-level and new-grad titles; USAJOBS **Students** and **Recent Graduates** hiring paths; GS-7 and below; jobs the employer marked entry level that don’t ask for more than 2 years.
- **Everything else is skipped** with the reason “No internship or entry-level signals.” The reason a job qualifies is stored and shown on the job page.

## Match score (`lib/scoring.js`)

Skills 40 · career interests 20 · job type 15 · location 15 · major 10. Factors that don’t apply (for example, a job with no detectable skills) are left out of the total rather than counted against the student. Every job page shows the breakdown.

## Location search (`services/jobSearch.js`)

The ZIP code typed in the search (or the student’s profile ZIP) is turned into latitude/longitude. A quick bounding-box filter is followed by the exact haversine distance in SQL. The radius is 100 miles unless the search or the student’s profile says otherwise (1 to 500 miles). Only jobs with a location inside the radius are listed, including remote jobs based nearby. Remote jobs based anywhere else are counted and offered through the **Remote only** filter. Remote jobs limited to another state (“Remote - Arizona”) are left out. A ZIP code that isn’t in `zip_codes` returns a clear 400 error instead of a nationwide search.

## Reminders (`services/reminders.js`)

- A follow-up date that arrives, in the student’s own time zone
- “Applied N days ago with no follow-up planned” (N is set by the student; default 7)
- A saved or Interested job closing within N days (default 3)
- An employer changing an applicant’s status

## Security summary

- Passwords: scrypt. Sessions: random 256-bit tokens in an httpOnly, SameSite=Lax cookie, with only the hash stored.
- CSRF: every state-changing request needs the `X-CLM-Request` header plus a same-site Origin.
- API keys: AES-256-GCM, with the key kept only in an environment variable; keys are masked in the UI.
- Business URLs: http/https only, standard ports, private and metadata addresses blocked at connect time, limited redirects, plus size and time limits.
- Uploads: PDF or DOCX checked by file signature (not just the name), 5 MB limit, stored outside the public folder, served only to the owner or to an employer the student applied to.
- Headers: strict Content-Security-Policy (no inline scripts), clickjacking protection, HSTS in production. Rate limits on all APIs and stricter limits on sign-in, sign-up and reset.
- All SQL uses parameters; everything shown on the page is escaped; CSV exports guard against spreadsheet formulas.
