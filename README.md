# Career Launch Match

Internships and early-career jobs for students, with a real PostgreSQL database behind it.

- **Students**: the first page asks for their resume, ZIP code, name, phone, email and a password (signing in is at the bottom of the same card). Skills are read from the resume right away. After sign-up, a one-minute guided tour and a "Your first steps" checklist show exactly what to click, and each step has a "show me how" guide on the right page. Students also build a profile, keep several resumes, get a resume check, search jobs by ZIP code + distance with explained match scores, quick-apply or get apply help, and track every application with follow-up and deadline reminders (in-app + email).
- **Employers**: sign up (reviewed by an admin), post internships / entry-level jobs, or connect their job feed (Greenhouse, Lever, or any JSON jobs API), and review applicants.
- **Admins**: plug in outside APIs (USAJOBS is ready for your key; The Muse works with no key), test them, run imports, approve companies and feeds, moderate jobs, and read every email the site sends.
- **Only student-eligible jobs are listed.** Every job from every source passes a filter that blocks senior titles, 3+ years of experience, high federal GS grades and required clearances. Each job shows students *why* it qualifies.

---

## 1. Set it up with one command (Ubuntu, Debian, or Ubuntu on Windows/WSL)

Open your **Ubuntu** terminal and run these, one line at a time. If the zip is somewhere other than your Windows Downloads folder, change that path.

```bash
sudo apt update && sudo apt install -y unzip
cd ~
unzip -o /mnt/c/Users/YOUR-WINDOWS-NAME/Downloads/career-launch-match-v14.zip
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

## 1b. Set it up on a Mac (MacBook Air or any Mac)

`install.sh` is for Ubuntu. On a Mac, use Homebrew instead. In **Terminal** (press Cmd+Space and type Terminal):

```bash
# 1. Homebrew (it asks for your Mac password; typing shows nothing). When it finishes, run the 2 "Next steps" lines it prints.
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# 2. Node.js 22, PostgreSQL and the GitHub tool
brew install node@22 postgresql@18 gh
echo "export PATH=\"$(brew --prefix)/opt/node@22/bin:$(brew --prefix)/opt/postgresql@18/bin:\$PATH\"" >> ~/.zprofile
source ~/.zprofile
brew services start postgresql@18     # also starts automatically whenever the Mac starts

# 3. Your code
gh auth login --web --git-protocol https
gh repo clone markez-5482/career-launch-match ~/career-launch-match
cd ~/career-launch-match
npm install

# 4. Settings and database (ignore the Linux "sudo -u postgres" lines that setup prints)
npm run setup
PW=$(grep ^DATABASE_URL .env | sed -E 's#.*clm:([^@]+)@.*#\1#')
psql postgres -c "CREATE USER clm WITH PASSWORD '$PW';"
psql postgres -c "CREATE DATABASE career_launch_match OWNER clm;"
psql postgres -c "CREATE DATABASE career_launch_match_test OWNER clm;"
npm run migrate
npm run seed -- --demo

# 5. Start it, then open http://localhost:3000
npm run dev
```
Next time, run `cd ~/career-launch-match && npm run dev`. To get updates from GitHub, run `git pull && npm install`.

## 1c. Moving to a new Linux laptop (Ubuntu, Debian, Mint or Pop!_OS)

Your code moves through GitHub. Your local database and `.env` stay on the old computer, and the new laptop gets fresh ones.

```bash
# 1. Tools to get the code
sudo apt update && sudo apt install -y git gh curl unzip
gh auth login --web --git-protocol https
git config --global user.name "Your Name"
git config --global user.email "the email on your GitHub account"

# 2. The code
gh repo clone markez-5482/career-launch-match ~/career-launch-match
cd ~/career-launch-match
grep '"version"' package.json     # should match the newest zip from the chat

# 3. Everything else: Node.js 22, PostgreSQL, libraries, .env, database, demo data
bash install.sh

# 4. Start it, then open http://localhost:3000
npm run dev
```

If the version is older than the newest zip, the last update was never pushed. Download the zip from the chat, then run `unzip -o ~/Downloads/career-launch-match-vN.zip -d ~` and `cd ~/career-launch-match && npm install`. Then push it so GitHub is up to date: `git add . && git commit -m "Update" && git push`.

What doesn't come over:
- **Saved API keys.** Each computer locks keys with its own secret in `.env`. Sign in as `admin@clm.test`, open **API connections → USAJOBS**, enter the key and email again, then **Save** and **Turn on**. Turn on **The Muse** too.
- **Test accounts and imported jobs.** These lived in the old laptop's database. The demo accounts come back with `install.sh`, and jobs come back after **Run now**.

On a regular Linux install, PostgreSQL starts by itself when the laptop starts. After a restart, `cd ~/career-launch-match && npm run dev` is all you need. New versions from the chat go straight to `~/Downloads`, so updating is `unzip -o ~/Downloads/career-launch-match-vN.zip -d ~`, then `npm install` and `npm run dev`.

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
Your data is kept: accounts, jobs and saved API keys live in PostgreSQL, not in the folder.
1. Download the new zip from the chat to your Windows computer (for example `career-launch-match-v14.zip`).
2. In Ubuntu, copy it over from your Windows user folder (this finds your Windows user name and checks Downloads, Desktop and OneDrive). Change `v14` to the new version number:
```bash
WIN="$(wslpath "$(cmd.exe /c 'echo %USERPROFILE%' 2>/dev/null | tr -d '\r')")"
Z="$(find "$WIN" -maxdepth 3 -iname 'career-launch-match-v14*.zip' 2>/dev/null | head -1)"
echo "Found: $Z"
cp "$Z" ~/career-launch-match-v14.zip
```
   (Or drag it in: run `cd ~ && explorer.exe .` and drag the zip into the window that opens.)
3. Unzip it and check the version:
```bash
cd ~
unzip -o career-launch-match-v14.zip
cd ~/career-launch-match
grep '"version"' package.json
```
4. Stop the running site with **Ctrl+C**, then run `npm install` and `npm run dev`. Database updates are applied automatically when it starts.
5. Press **Ctrl+Shift+R** in the browser so it loads the new pages.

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
- It searches the **Internship** and **Entry level** levels separately, 20 jobs a page, up to the **Pages per level** you set (25 = up to 500 jobs per level each run). It stops early once it reaches pages of only old postings.
- **U.S. and remote jobs only** is on by default. Jobs only offered abroad are skipped and counted in “Why jobs were skipped”.
- Every job still goes through the student filter (for example, “Requires 4+ years of experience” is skipped).
- **Skip postings older than** (default 180 days): The Muse doesn’t list closing dates, so very old postings are skipped. Set 0 to keep everything. The test results show when each job was posted, so you can judge the setting.
- On every source, titles for a term or year that has already started (like “Spring 2026 Intern” after January 2026) are skipped, and they close automatically on the next run.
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

## 6. Going live (Heroku)

The site needs a server that runs Node.js plus a PostgreSQL database, so static hosts like Netlify can't run it. These steps use **Heroku**. The included `Procfile` already does two things:
- **Every deploy** applies database updates and loads ZIP codes and skills (`release`).
- **It starts the site** (`web`).

**What it costs:** a Basic dyno ($7/mo, always on) plus Heroku Postgres Essential-0 ($5/mo, 1 GB). Total $12/mo, which the GitHub Student offer's $13/mo platform credit covers.
- **Resumes** are stored in the database, so Heroku restarts never lose them. 1 GB holds a few thousand resumes plus the jobs.
- **More space later:** Essential-1 ($9/mo, 10 GB).

**A. Accounts** (approval can take a few days)
1. **GitHub Student Developer Pack:** apply at education.github.com/pack with your school email or student ID.
2. **Heroku:**
   1. Sign up at signup.heroku.com.
   2. Apply at heroku.com/github-students/signup.
   3. After you're approved, add a payment method. Heroku requires it before applying the credits.
3. **Free domain:** from the Student Pack, for example a `.me` from Namecheap (free for 1 year). Namecheap supports the ALIAS record Heroku needs for a bare domain.
4. **Resend:** sign up at resend.com (free: 3,000 emails/month, 100/day).

**B. Put the code on GitHub** (private). In Ubuntu:
```bash
sudo apt install -y git gh
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
cd ~/career-launch-match
git init -b main
git add .
git commit -m "Career Launch Match"
gh auth login                      # choose GitHub.com, HTTPS, "Login with a web browser"
gh repo create career-launch-match --private --source . --push
```
`.env`, `node_modules/` and `storage/` are in `.gitignore`, so your secrets stay on your laptop. Check with `git status`: `.env` must never appear.

**C. Create the app** (all in dashboard.heroku.com)
1. **New → Create new app.** Choose a name and the United States region.
2. **Resources:**
   1. Add the **Heroku Postgres** add-on, plan **Essential-0**. This sets `DATABASE_URL` for you.
   2. Make sure the web dyno type is **Basic**.
3. **Settings → Config Vars:** add these.
   - `NODE_ENV` = `production`
   - `TRUST_PROXY` = `true`
   - `PUBLIC_URL` = the app's address from **Open app** (later: your domain)
   - `CLM_SECRET_KEY` = a new key, made with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Keep a private copy. If it's lost, saved API keys must be re-entered.
4. **Deploy:**
   1. Choose **GitHub**, connect the repository, and turn on **Automatic Deploys** from `main`.
   2. Click **Deploy Branch** and wait for the build log to finish.
   3. Open **More → View logs**. Lines starting with ⚠ name a missing setting (for example `PUBLIC_URL` or `MAIL_FROM`). Fix them in Config Vars.
   4. Visit `/healthz` on your app's address. It should say `{"ok":true}`.
5. **More → Run console:** run `npm run create-admin -- you@yourschool.edu "Your Name"`, then choose a password.
6. **Open app** and sign in.
   1. Go to **API connections → USAJOBS**, enter your key and registered email, then **Save** and **Turn on**.
   2. Turn on **The Muse**.

   API keys from your laptop don't carry over: they're locked with your laptop's own secret key.

**D. Your domain**
1. In Heroku, go to **Settings → Domains** and add `www.yourdomain.me` and `yourdomain.me`. Copy each **DNS target**.
2. In Namecheap, go to **Domain List → Manage → Advanced DNS**:
   1. Delete the parking records.
   2. Add a **CNAME** record: host `www` → the www DNS target.
   3. Add an **ALIAS** record: host `@` → the root DNS target.
3. In Heroku, go to **Settings → SSL Certificates → Configure SSL → Automatically**. The free HTTPS certificate can take up to an hour.
4. Change `PUBLIC_URL` to `https://www.yourdomain.me`. Visitors who use the herokuapp.com address are sent to your domain automatically.

**E. Email (Resend)**
1. In Resend, go to **Domains → Add domain**. Add the DNS records it shows in Namecheap's Advanced DNS, then click **Verify**.
2. Go to **API Keys → Create API key** (sending access).
3. Add these Heroku Config Vars:
   - `SMTP_HOST` = `smtp.resend.com`
   - `SMTP_PORT` = `465`
   - `SMTP_SECURE` = `true`
   - `SMTP_USER` = `resend`
   - `SMTP_PASS` = your Resend API key
   - `MAIL_FROM` = `Career Launch Match <no-reply@yourdomain.me>`

**F. Before you announce it**
- [ ] Sign up as a student with a real email, and confirm the verification email arrives.
- [ ] Upload a resume, apply to a job, and set a follow-up for today. The reminder email should arrive within a few minutes.
- [ ] Sign up as an employer, approve the company as admin, and post a job.
- [ ] Check the site on your phone.
- [ ] Back up the database: Heroku Postgres → **Durability**, then make a backup and schedule daily ones.
- [ ] Have the Privacy and Terms pages (`/privacy`, `/terms`) reviewed. They're templates, and you're storing students' resumes.
- [ ] **Never** run `--demo` on the live site.

**Updating the live site:**
1. Unzip a new version on your laptop as usual.
2. Run `cd ~/career-launch-match && git add . && git commit -m "Update" && git push`.

Heroku deploys it automatically.

## 6b. Going live on Render (instead of Heroku)

The included `render.yaml` (a Render "Blueprint") creates the website and its database in one step.

**What it costs:** about $13/month: the Starter web service ($7, always on) plus the smallest paid Postgres (about $6). Render shows the exact total before you confirm. Don't use the free plan: free databases are deleted after 30 days.

1. **Push this version to GitHub:** `git add . && git commit -m "Render" && git push`.
2. **Create a Render account** at render.com. Sign up with GitHub so Render can see your private repository, and add a payment card under **Billing**.
3. **Create the site from the Blueprint:** go to **New → Blueprint**, pick `career-launch-match`, then click **Apply**. Render creates:
   - the website `career-launch-match` (U.S. East, always on)
   - the database `clm-db` (private to your website)
   - the settings: `NODE_ENV`, `TRUST_PROXY`, `DATABASE_URL`, `DATABASE_SSL`, and a random `CLM_SECRET_KEY`

   The first deploy takes about 5 minutes. Before the site starts, it builds the tables and loads ZIP codes and skills.
4. **Save your secret key:** open the website's **Environment** tab and copy `CLM_SECRET_KEY` into a password manager. Saved API keys can't be read without it.
5. **Check it:** open the address Render shows (`https://career-launch-match.onrender.com` or similar), then add `/healthz`. It should say `{"ok":true}`. In **Logs**, lines starting with ⚠ name a missing setting.
6. **Make your admin account:** on the website's **Shell** tab, run `npm run create-admin -- you@yourschool.edu "Your Name"` and choose a password.
7. **Turn on job imports:** sign in, then go to **API connections**:
   1. **USAJOBS:** enter your key and email, then **Save → Turn on**.
   2. **The Muse:** **Turn on**.
   3. Add your Greenhouse boards, like `stripe`, `duolingo` and `coinbase`.
8. **Your domain:**
   1. Go to **Settings → Custom Domains**, add `www.yourdomain.me` and `yourdomain.me`, and copy the DNS records Render shows into Namecheap's **Advanced DNS**. Render adds free HTTPS by itself.
   2. Under **Environment**, add `PUBLIC_URL` = `https://www.yourdomain.me`. Visitors on the onrender.com address are then sent to your domain.
9. **Email (Resend):** under **Environment**, add the same `SMTP_…` and `MAIL_FROM` settings listed in section 6, step E.

Every `git push` updates the live site automatically.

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
  css/app.css                all styles; colors, fonts and corner sizes are the tokens at the top
  js/reveal.js               scroll reveals, the loading signal, the theme switch animation
  fonts/                     Archivo (self-hosted, SIL Open Font License in OFL.txt)
test/                        unit + integration tests
docs/ARCHITECTURE.md         database design and how data flows
render.yaml                  one-step setup on Render (Blueprint)
Procfile                     setup on Heroku
```

### Add another job API (e.g. Adzuna)
1. Copy `src/connectors/greenhouse.js` to a new file and write `fetchJobs()` (calls the API) and `normalize()` (maps one item to the standard job shape).
2. Register it in `src/connectors/index.js`.
3. Add the provider name to the `provider` check constraints in a new migration file (for example `db/migrations/003_add_muse.sql`).
4. It then appears automatically in the “Add an API” form, with Test, Run and history.

## 8. Look and feel

Version 2.9 ("Signal night") gives the site its own look instead of the usual blue job-board style.

- **Colors.** The default is a near-black plum night theme. Light mode is one click away (the sun/moon button) and is remembered. Aqua-mint (`#6EF0C8`) is for actions, lilac (`#C9B6FF`) is for labels and highlights, and coral (`#FF5E57`) is only for urgent things like "closes soon". All colors are tokens at the top of `public/css/app.css`. Change them there and the whole site follows.
- **Type.** There is one font, Archivo, self-hosted from `public/fonts/`. Headlines use its wide ("expanded") cut at weight 800. Body text uses the normal width. No outside font service is called.
- **Shapes.** Corners are sharp (6px, and 3px for labels) instead of rounded pills. Shadows are soft and flat.
- **Motion.**
  - The first page opens with the headline wiping in and the highlighted words filling in.
  - Signal rings and abstract shapes drift behind the hero.
  - Floating cards show live numbers from the database.
  - Sections wipe or rise in as you scroll, and the big numbers count up.
  - The "How it works" cards stack like a deck as you scroll.
  - Pages rise in, and a thin signal runs along the top while a page loads.
  - Switching themes opens the new theme as a circle from the button.
  - Anyone whose device asks for less motion gets the same page with no animation.

## 9. What changed in version 2.11.1

- **The "show me how" walkthroughs no longer end in a dead end.** Before, the last card of every walkthrough said "Nice work!" and only offered **Back** or **Back to my steps**, so students had to go back to the home page to keep going. Now the last card offers the next step right there:
  - After saving a job: **Apply to this job** walks you through applying to the job you just saved.
  - After adding a resume: **Add my details**. After adding your details: **Find a job to save**. After applying: **Email me the link again** (to confirm your email).
  - **Back to my steps** is still there, and the useless **Back** button is gone from the last card.
  - If a walkthrough is skipped through without doing the step, the card says the step checks itself off once it's done, instead of "Nice work!"
- **The welcome tour ends with a button for your first step** (for example **Add my resume**), not just "Got it".
- **The apply walkthrough moves on by itself** once you've applied, like the other walkthroughs.
- **Quick apply without a resume:** **Upload a resume** now starts the resume walkthrough, and when you finish, **Finish applying** takes you straight back to the job with the application form open. Before, the apply walkthrough kept pointing at a button that wasn't on the page.

## 9b. What changed in version 2.11

- **Distance search fixed.** Searching from a ZIP code (for example Wake Forest, NC 27587) now lists only jobs within the chosen distance. Before, every remote job appeared in every search, including remote jobs based in Arizona.
  - The distance is **100 miles** by default. Students can type any distance from 1 to 500 miles on the search page, or set it on their profile. Profiles still on the old 50-mile default move to 100.
  - When nothing is nearby, the page says **“No results found within this area”**, with buttons to search a wider area or see remote jobs.
  - Remote jobs have their own **Remote only** filter. The results line also shows a link such as “3 remote jobs you can do from anywhere”. Remote jobs limited to another state (“Remote - Arizona”) are left out.
  - A ZIP code the site doesn’t know now says so, instead of quietly showing jobs from everywhere.
- **Remote jobs say “Remote”.** Cards show “Remote” with no city or distance. Where the company is based appears only on the opened posting (“Remote · based in Phoenix, AZ”).
- **Details match the search.** The distance and match score in a job’s details (and on the job page on phones) are measured from the ZIP code you searched, not only your profile ZIP.
- **Closing times fixed.** USAJOBS closing times are 11:59 pm Eastern. They were read as 11:59 pm UTC, so federal jobs disappeared about 5 hours early. Employer and custom-feed closing dates now also mean 11:59 pm Eastern on that day. Jobs past their closing time never appear in search, even before the scheduler closes them.
- **Smaller fixes.**
  - A search containing a hidden “null” character no longer causes an error page.
  - An old link to a page past the end of the results shows the last page.
  - Distances like 12.5 are rounded instead of ignored.
  - Admin tables and the Companies filter tabs no longer run off the side of a phone screen.
  - A missing job page now has a proper page heading for screen readers.
- **Tests:** 49 automated tests, including the Wake Forest and Arizona cases.

## 10. Launch checks (version 2.10)

Checked before going live:
- **Access:** students can't open each other's resumes or applications. Employers only see their own applicants. Only admins can use admin tools. All of this is covered by automated tests.
- **Live-site settings:**
  - Visitors on `http://` are sent to `https://`.
  - Pages and scripts are compressed.
  - Each visit re-checks scripts and styles, so a new version is never mixed with old files.
  - On Heroku the router is trusted automatically, so every visitor gets their own limits.
- **Sign-in limits:** 10 wrong passwords per account per network in 15 minutes, with correct sign-ins never counted. A whole campus on one Wi-Fi network isn't locked out together.
- **Uploads:** Word files that would unzip to a huge size are refused. Only the first 10 PDF pages are read, and reading stops after 20 seconds.
- **Job imports:**
  - The same job from two sources (for example Stripe's Greenhouse board and The Muse) shows once, from the company's own board.
  - Jobs no feed has listed for 30 days close.
  - A connection the job site refuses 3 times in a row (wrong board name or key) pauses itself.
  - Board name boxes accept a pasted link.
- **Student filter:** recruiters who hire students ("Early Career Recruiter") and postdoc or medical fellowships are left out. Associate Product Manager-style new-grad programs are included.
- **Email:** a failed send waits 1, 5, 15, then 60 minutes before trying again. Emails use the new look.
- **Search and sharing:**
  - `robots.txt` keeps private pages out of search engines.
  - `sitemap.xml` lists open jobs.
  - Shared links show a preview image.
- **Accessibility:** an automated scan of visitor, student, employer and admin pages in both themes found no problems.

