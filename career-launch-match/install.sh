#!/usr/bin/env bash
# =====================================================================
# Career Launch Match: one-command setup for Ubuntu / Debian / WSL
#   bash install.sh            (installs Node.js + PostgreSQL if missing, sets up the database, loads demo data)
#   bash install.sh --no-demo  (same, without demo accounts and sample jobs; use this for a real launch)
# Safe to run again: it skips anything that's already done.
# =====================================================================
set -euo pipefail

DEMO=1
for arg in "$@"; do [[ "$arg" == "--no-demo" ]] && DEMO=0; done

blue() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m  ✔ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m  ! %s\033[0m\n' "$*"; }
die()  { printf '\n\033[1;31m  ✖ %s\033[0m\n\n' "$*"; exit 1; }

cd "$(dirname "$(readlink -f "$0")")"
[[ -f package.json ]] || die "Run this from inside the career-launch-match folder (the one with package.json)."

if [[ $EUID -eq 0 ]]; then SUDO=""; else SUDO="sudo"; fi
as_postgres() { (cd /tmp && if [[ $EUID -eq 0 ]]; then runuser -u postgres -- "$@"; else sudo -u postgres "$@"; fi); }

# apt-get update that can repair a broken extra download source (a common one: a mistyped PostgreSQL source)
APT_UPDATED=0
apt_update() {
  ((APT_UPDATED)) && return 0
  local log=/tmp/clm-apt-update.log
  if $SUDO apt-get update 2>&1 | tee "$log"; then APT_UPDATED=1; return 0; fi
  # Which download sources failed? (lines like "Err:8 https://www.postgresql.org resolute-pgdg Release")
  local hosts; hosts=$(grep -E '^(Err|E|Error|W|Warning):' "$log" | grep -oE 'https?://[^ ]+' | sed -E 's#https?://([^/ ]+).*#\1#' | sort -u)
  local files=()
  for h in $hosts; do
    [[ "$h" =~ (archive|security|ports)\.ubuntu\.com$ ]] && continue   # never touch Ubuntu's own sources
    while IFS= read -r f; do [[ -n "$f" ]] && files+=("$f"); done < <(grep -rlF "$h" /etc/apt/sources.list.d/ 2>/dev/null || true)
    grep -qF "$h" /etc/apt/sources.list 2>/dev/null && files+=("/etc/apt/sources.list|$h")
  done
  if ((${#files[@]})); then
    echo
    warn "These extra download sources are broken, so Ubuntu can't update its package list:"
    for f in "${files[@]}"; do echo "      ${f%%|*}"; done
    warn "(Career Launch Match doesn't need them. Ubuntu already includes PostgreSQL.)"
    read -r -p "  Turn them off and continue? A backup is kept. [Y/n] " answer
    if [[ -z "${answer:-}" || "$answer" =~ ^[Yy] ]]; then
      for f in "${files[@]}"; do
        if [[ "$f" == /etc/apt/sources.list\|* ]]; then
          local host="${f#*|}"
          $SUDO cp /etc/apt/sources.list /etc/apt/sources.list.clm-backup
          $SUDO sed -i "\#${host}# s/^\([^#]\)/# \1/" /etc/apt/sources.list
        else
          $SUDO mkdir -p /etc/apt/sources.list.d.clm-disabled
          $SUDO mv "$f" /etc/apt/sources.list.d.clm-disabled/
        fi
      done
      ok "Turned off (moved to /etc/apt/sources.list.d.clm-disabled). Trying again…"
      if $SUDO apt-get update; then APT_UPDATED=1; return 0; fi
    fi
  fi
  die "Ubuntu couldn't update its package list (see the red lines above). Send a screenshot of this window for help."
}

# ---------- 0. Working on the Windows drive is slow and causes permission problems ----------
if [[ "$PWD" == /mnt/* ]]; then
  blue "This folder is on your Windows drive ($PWD)"
  target="$HOME/career-launch-match"
  if [[ -e "$target" ]]; then
    die "Move the project into Linux first:  cp -r \"$PWD\" ~/  &&  cd ~/career-launch-match  &&  bash install.sh
     (A folder already exists at $target. If it's an old copy, rename or delete it first.)"
  fi
  read -r -p "  Copy it to $target and continue there? It's much faster. [Y/n] " answer
  if [[ -z "${answer:-}" || "$answer" =~ ^[Yy] ]]; then
    cp -r "$PWD" "$target"
    ok "Copied. From now on, work in ~/career-launch-match"
    exec bash "$target/install.sh" "$@"
  fi
  warn "Continuing on the Windows drive. If npm install fails, move the folder into Linux."
fi

# ---------- 1. Basic tools ----------
blue "Checking basic tools"
missing=()
for t in curl unzip; do command -v "$t" >/dev/null || missing+=("$t"); done
if ((${#missing[@]})); then
  apt_update
  $SUDO apt-get install -y "${missing[@]}" ca-certificates
fi
ok "curl and unzip are ready"

# ---------- 2. Node.js 22 (Ubuntu's own package is Node 18, which is too old) ----------
blue "Checking Node.js"
need_node=1
if command -v node >/dev/null; then
  ver=$(node -p 'process.versions.node')
  major=${ver%%.*}; rest=${ver#*.}; minor=${rest%%.*}
  if (( major > 20 || (major == 20 && minor >= 12) )); then need_node=0; ok "Node.js $ver is installed"; else warn "Node.js $ver is too old (need 20.12+). Upgrading to Node.js 22."; fi
fi
node_ok() {
  command -v node >/dev/null && command -v npm >/dev/null || return 1
  local v; v=$(node -p 'process.versions.node'); local M=${v%%.*} r=${v#*.}; local m=${r%%.*}
  (( M > 20 || (M == 20 && m >= 12) ))
}
if ((need_node)); then
  apt_update
  if dpkg -s npm >/dev/null 2>&1; then $SUDO apt-get remove -y npm; fi   # Ubuntu's npm package conflicts with NodeSource's Node.js
  if curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh && $SUDO -E bash /tmp/nodesource_setup.sh; then
    $SUDO apt-get install -y nodejs
  else
    warn "Couldn't use the NodeSource installer. Trying Ubuntu's own Node.js package…"
    $SUDO apt-get install -y nodejs npm || true
  fi
  hash -r
  node_ok || die "Node.js 20.12 or newer couldn't be installed automatically. Send a screenshot of this window for help."
  ok "Installed Node.js $(node -v) and npm $(npm -v)"
fi

# ---------- 3. PostgreSQL ----------
blue "Checking PostgreSQL"
if ! command -v psql >/dev/null || ! ls /usr/lib/postgresql/*/bin/postgres >/dev/null 2>&1; then
  apt_update
  $SUDO apt-get install -y postgresql postgresql-contrib
  ok "Installed PostgreSQL"
fi
if ! pg_isready -q -h localhost 2>/dev/null; then
  $SUDO service postgresql start >/dev/null 2>&1 || $SUDO systemctl start postgresql || true
  for _ in $(seq 1 20); do pg_isready -q -h localhost && break; sleep 1; done
fi
pg_isready -q -h localhost || die "PostgreSQL won't start. Try: sudo service postgresql start   then run this script again."
ok "PostgreSQL is running"

# ---------- 4. App libraries ----------
blue "Installing the app's libraries (npm install)"
npm install --no-audit --no-fund
ok "Libraries installed"

# ---------- 5. Settings file (.env) with a fresh encryption key ----------
blue "Creating settings"
if [[ ! -f .env ]]; then node scripts/setup.js >/dev/null; ok "Created .env"; else ok ".env already exists (kept as is)"; fi

# ---------- 6. Database user + databases from DATABASE_URL in .env ----------
blue "Setting up the database"
eval "$(node --input-type=module -e "
  import { readFileSync } from 'node:fs';
  const line = readFileSync('.env', 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1]?.trim().replace(/^[\"']|[\"']$/g, '');
  const u = new URL(line);
  const q = (s) => \"'\" + String(s).replace(/'/g, \"'\\\\''\") + \"'\";
  console.log('DB_USER=' + q(decodeURIComponent(u.username)));
  console.log('DB_PASS=' + q(decodeURIComponent(u.password)));
  console.log('DB_HOST=' + q(u.hostname));
  console.log('DB_NAME=' + q(u.pathname.slice(1)));
")"
if [[ "$DB_HOST" != "localhost" && "$DB_HOST" != "127.0.0.1" ]]; then
  warn "DATABASE_URL points to $DB_HOST, so I won't create users there. Skipping to migrations."
else
  [[ "$DB_USER" =~ ^[a-z_][a-z0-9_]*$ ]] || die "The database user name in .env should be lowercase letters, numbers and _ only."
  [[ "$DB_NAME" =~ ^[a-z_][a-z0-9_]*$ ]] || die "The database name in .env should be lowercase letters, numbers and _ only."
  pass_sql=${DB_PASS//\'/\'\'}
  as_postgres psql -q -v ON_ERROR_STOP=1 -c "DO \$\$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$DB_USER') THEN CREATE ROLE $DB_USER LOGIN PASSWORD '$pass_sql';
      ELSE ALTER ROLE $DB_USER WITH LOGIN PASSWORD '$pass_sql'; END IF; END \$\$;"
  for db in "$DB_NAME" "${DB_NAME}_test"; do
    if ! as_postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$db'" | grep -q 1; then
      as_postgres createdb -O "$DB_USER" "$db"
      ok "Created database $db"
    else
      ok "Database $db already exists"
    fi
  done
fi

# ---------- 7. Tables + data ----------
blue "Building tables and loading data"
npm run --silent migrate
if ((DEMO)); then npm run --silent seed -- --demo; else npm run --silent seed; fi
node scripts/doctor.js --quiet || true

cat <<EOF

$(printf '\033[1;32m')All set!$(printf '\033[0m')

  Start the website:     npm run dev
  Then open:             http://localhost:3000   (works in your Windows browser too)
$( ((DEMO)) && printf '  Demo sign-ins:         student@clm.test · employer@clm.test · admin@clm.test\n  Demo password:         Launch-Demo-2026\n' )
  Your own admin:        npm run create-admin -- you@example.com "Your Name"
  Check for problems:    npm run doctor

  After restarting your computer, start the database again with:
                         sudo service postgresql start

EOF
