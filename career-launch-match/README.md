# Career Launch Match

Internships and early-career jobs for students, with a real PostgreSQL database behind it.

- **Students**: build a profile, upload resumes (skills are read out automatically), get a resume check, search jobs by ZIP code + distance with explained match scores, quick-apply or get apply help, and track every application with follow-up and deadline reminders (in-app + email).
- **Employers**: sign up (reviewed by an admin), post internships / entry-level jobs, or connect their job feed (Greenhouse, Lever, or any JSON jobs API), and review applicants.
- **Admins**: plug in outside APIs (USAJOBS is ready for your key; The Muse works with no key), test them, run imports, approve companies and feeds, moderate jobs, and read every email the site sends.
- **Only student-eligible jobs are listed.** Every job from every source passes a filter that blocks senior titles, 3+ years of experience, high federal GS grades and required clearances. Each job shows students *why* it qualifies.

---

## 1. Set it up with one command (Ubuntu, Debian, or Ubuntu on Windows/WSL)

Open your **Ubuntu** terminal and run these, one line at a time. If the zip is somewhere other than your Windows Downloads folder, change that path.

```bash
sudo apt update && sudo apt install -y unzip
cd ~
unzip -o /mnt/c/Users/YOUR-WINDOWS-NAME/Downloads/career-launch-match-v6.zip
cd ~/career-launch-match
bash install.sh
```

`install.sh` does everything, and it’s safe to run again:
- installs **Node.js 22** if needed. Don’t use `sudo apt install npm`: Ubuntu’s version is Node 18, which is too old.
- installs and starts **PostgreSQL** if needed
- installs the app’s libraries
- creates `.env` with a fresh encryption key
- creates the database user and databases
- builds the tables
- loads 42,555 ZIP codes, 127 skills, and demo accounts with sample jobs (`bash install.sh --no-demo` skips the demo data)

It asks for your Ubuntu password once (for `sudo`). If your computer has a broken extra download source (for example, a mistyped PostgreSQL source that makes `apt update` show “does not have a Release file”), it offers to turn it off for you. A backup is kept in `/etc/apt/sources.list.d.clm-disabled`.

**Can’t find the zip?** Run `ls /mnt/c/Users/YOUR-WINDOWS-NAME/Downloads | grep -i career`, or search everywhere with `find /mnt/c/Users/YOUR-WINDOWS-NAME -iname "career-launch-match*.zip" 2>/dev/null`.

## 2. Start the website

```bash
cd ~/career-launch-match
npm run dev
```

Open **http://localhost:3000** in any browser, including your Windows browser. Press **Ctrl+C** to stop.

- Demo accounts (password `Launch-Demo-2026`): `student@clm.test`, `employer@clm.test`, `admin@clm.test`. These are sign-in names for testing only. `.test` addresses are not real mailboxes, so don't email them. Type them on the **Sign in** page.
- **API connections** is in the left menu only when you're signed in as an **admin**.
- Make your own admin: `npm run create-admin -- you@school.edu "Your Name"`
- **After restarting your computer**, run `sudo service postgresql start` before `npm run dev`.
- **Something not working?** Run `npm run doctor`. It checks everything and tells you the exact fix.

> Don’t open `public/index.html` by double-clicking it. The site only works through the server at http://localhost:3000.

### Updating to a new version
Your data is kept: the database lives in PostgreSQL, not in the folder.
```bash
cd ~
unzip -o "/mnt/c/Users/YOUR-WINDOWS-NAME/Downloads/career-launch-match-v6.zip"
cd ~/career-launch-match
npm install
npm run dev        # new database changes are applied automatically when it starts
```
Then press **Ctrl+Shift+R** in the browser so it loads the new pages.

<details><summary>Doing it by hand instead of install.sh</summary>

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh && sudo -E bash /tmp/nodesource_setup.sh
sudo apt-get install -y nodejs postgresql postgresql-contrib
sudo service postgresql start
npm install
npm run setup            # creates .env and prints two database commands; run them
npm run migrate
npm run seed -- --demo
npm run dev
```
</details>

## 3. Add your USAJOBS API key (the "API spot")

**Option A: in the website (recommended).**
1. Sign in as an admin, then go to **API connections**, then **USAJOBS: students and recent graduates**.
2. Paste your **Authorization key** into the blue box and enter the **email you registered with USAJOBS** (USAJOBS requires it).
3. Click **Test connection**. You’ll see every job USAJOBS returned, which ones are open to students, and why others were skipped. Nothing is saved yet.
4. Click **Save changes**, then **Turn on** (runs automatically every 12 hours) or **Run now**.

The key is encrypted (AES-256-GCM) before it’s stored, and the site never shows it again in full.

### After your first test: what to send so the import can be tuned
1. On the **Test connection** results, click **Download sample**. It saves up to 10 real USAJOBS listings as a `.json` file. **It never includes your key.** Attach that file.
2. Screenshot the test results (the counts and the “Why jobs were skipped” line).
3. After **Run now**, screenshot the **Import history** table, and open **Skipped examples**.
4. Note any job that was wrongly **skipped** or wrongly **included** (Admin → Jobs shows “Why it’s listed”).

**Option B: in `.env`.** Set `USAJOBS_API_KEY=` and `USAJOBS_EMAIL=`, restart, then turn the connection on in the admin page.

> Never paste API keys into chats, screenshots, or GitHub. `.env` is already in `.gitignore`.

### The Muse (internships and entry-level jobs from private companies)
No key needed. Go to **API connections**, then **The Muse: internships and entry-level jobs**, click **Test connection**, then **Turn on** (or **Run now**).
- It searches the **Internship** and **Entry level** levels separately, 20 jobs a page, up to the **Pages per level** you set (10 = up to 200 jobs per level each run).
- **U.S. and remote jobs only** is on by default. Jobs only offered abroad are skipped and counted in “Why jobs were skipped”.
- Every job still goes through the student filter (for example, “Requires 4+ years of experience” is skipped).
- Without a key, The Muse allows about 500 requests an hour, which is plenty for a run every 12 hours. A free key from The Muse raises that; paste it into the optional key box.

### Adding a business’s API
- **Employers** do it themselves: Employer portal, then **Job feed (API)**. Their feed waits for admin approval.
- **Admins** can add one directly: **API connections**, then **Add an API**.
- Supported: **Greenhouse** (board name), **Lever** (site name), and **Custom JSON** (any URL, an optional auth header, and a field mapping such as `title`, `company.name` or `locations.0.city`).
- Business URLs are fetched safely. Private and internal network addresses are blocked, and requests have time and size limits.

## 4. Email reminders

With `SMTP_HOST` empty (development), emails are **not sent**. They appear in **Admin, then Email outbox**, where you can click verification and password-reset links while testing.

To send real email, fill in `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM` in `.env`. These work with any provider (Resend, SendGrid, Mailgun, Postmark, Amazon SES, a Gmail app password for testing). Most providers require you to verify a domain you own before sending.

What gets emailed (students can turn each off): follow-up reminders, the “it’s been a week since you applied” nudge, deadline alerts for saved jobs, and employer status updates. Users must confirm their email first.

## 5. Run the tests

```bash
npm test      # install.sh already created the separate _test database
```

The tests use the separate `_test` database, which is wiped on each run. They cover the eligibility filter, skill reading, scoring, sign-up and sign-in, search by distance, resume upload, the tracker and reminders, USAJOBS, Greenhouse and custom-API imports (with fake API responses), the employer flow, password reset, and security checks.

## 6. Going live (important)

Your current Netlify site only hosts static files. **This version needs a server running Node.js plus a PostgreSQL database**, so it needs a host that runs Node: Render, Railway, Fly.io, DigitalOcean, or any Linux server. Pair it with managed PostgreSQL from the same host, or Neon or Supabase.

Launch checklist:
- [ ] `NODE_ENV=production`, `PUBLIC_URL=https://your-domain`, `TRUST_PROXY=true` (behind the host’s proxy)
- [ ] A new `CLM_SECRET_KEY` (keep a private backup; losing it means re-entering saved API keys)
- [ ] SMTP configured, with a domain verified with your email provider
- [ ] **Do not** run `--demo` in production; create your admin with `npm run create-admin`
- [ ] Daily database backups, plus backups of the `storage/` folder (uploaded resumes)
- [ ] Have the Privacy and Terms pages (`/privacy`, `/terms`) reviewed. They’re templates.
- [ ] HTTPS on (all the hosts above do this automatically)

`npm start` runs the production server. It applies any new database migrations on startup.

## 7. How the code is organized

```
db/migrations/               all tables (PostgreSQL); new files run automatically on start
scripts/                     setup, migrate, seed, create-admin
src/
  server.js / app.js         starts the server; security headers, rate limits, routes
  routes/                    auth, public (jobs, meta), student, employer, admin
  connectors/                usajobs, themuse, greenhouse, lever, customJson  ← add new job APIs here
  services/                  importer, jobSearch, reminders, scheduler, mailer, resumes, resumeReview
  lib/                       eligibility (student-only filter), scoring, skills, geo (ZIP distance), categories
  security/                  passwords (scrypt), secrets (AES-GCM), safeFetch (blocks private URLs), tokens
  data/skills.js             skills dictionary + career fields (edit, then `npm run seed`)
public/                      the website (HTML, CSS, JavaScript modules; no build step)
test/                        unit + integration tests
docs/ARCHITECTURE.md         database design and how data flows
```

### Add another job API (e.g. Adzuna)
1. Copy `src/connectors/greenhouse.js` to a new file and write `fetchJobs()` (calls the API) and `normalize()` (maps one item to the standard job shape).
2. Register it in `src/connectors/index.js`.
3. Add the provider name to the `provider` check constraints in a new migration file (for example `db/migrations/003_add_muse.sql`).
4. It then appears automatically in the “Add an API” form, with Test, Run and history.
