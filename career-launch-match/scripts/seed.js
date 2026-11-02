// Loads reference data (ZIP codes, skills, the USAJOBS connection slot).
// With --demo it also adds demo accounts and sample jobs so you can try every feature.
import { createRequire } from 'node:module';
import { pool, tx } from '../src/db.js';
import { SKILLS } from '../src/data/skills.js';
import { hashPassword } from '../src/security/passwords.js';
import { prepareJob, upsertJob } from '../src/services/jobStore.js';
import { resetSkillCatalog } from '../src/services/catalog.js';

const require = createRequire(import.meta.url);
export const DEMO_PASSWORD = 'Launch-Demo-2026';

export async function seedReference(db = pool, { quiet = false } = {}) {
  const log = (...a) => { if (!quiet) console.log(...a); };
  // ZIP codes
  const { rows: [{ count }] } = await db.query('select count(*)::int as count from zip_codes');
  if (count < 1000) {
    const codes = require('zipcodes/lib/codes.js');
    const all = Object.values(codes.codes || codes).filter((c) => c.country === 'US' && /^\d{5}$/.test(c.zip) && Number.isFinite(c.latitude));
    for (let i = 0; i < all.length; i += 5000) {
      const b = all.slice(i, i + 5000);
      await db.query(
        `insert into zip_codes (zip, city, state, lat, lng)
         select * from unnest($1::char(5)[], $2::text[], $3::char(2)[], $4::float8[], $5::float8[]) on conflict (zip) do nothing`,
        [b.map((c) => c.zip), b.map((c) => c.city), b.map((c) => c.state), b.map((c) => c.latitude), b.map((c) => c.longitude)]);
    }
    log(`  loaded ${all.length.toLocaleString()} ZIP codes`);
  }
  // Skills (insert new ones, refresh aliases of existing ones)
  for (const [name, category, aliases] of SKILLS) {
    await db.query(
      `insert into skills (name, category, aliases) values ($1, $2, $3)
       on conflict (name) do update set category = excluded.category, aliases = excluded.aliases`, [name, category, aliases]);
  }
  resetSkillCatalog();
  log(`  loaded ${SKILLS.length} skills`);
  // The USAJOBS connection slot (paused until a key is added)
  const { rows: existing } = await db.query("select id from api_connections where provider = 'usajobs' and company_id is null limit 1");
  if (!existing.length) {
    await db.query(
      `insert into api_connections (name, provider, config, status, schedule_minutes)
       values ('USAJOBS: students and recent graduates', 'usajobs', $1, 'paused', 720)`,
      [JSON.stringify({ email: '', keyword: '', locationName: '', hiringPaths: ['student', 'graduates'], remoteOnly: false, datePosted: 0, resultsPerPage: 250, maxPages: 4 })]);
    log('  created the USAJOBS connection (paused until you add your key)');
  }
}

const days = (n) => new Date(Date.now() + n * 86400000);

const SAMPLE_JOBS = [
  { id: 'swe-intern', title: 'Software Developer Intern', company: 'Bluepeak Software', zip: '27601', loc: 'Raleigh, NC', type: 'internship', workplace: 'hybrid', pay: [24, 28, 'hour'], closes: 12, posted: 3,
    description: 'Join a product team building web tools for local schools. You will ship small features, fix bugs, and pair with senior engineers.\n\nWhat you will do\n• Build and test features in JavaScript and Python\n• Open Git pull requests and respond to code review\n• Write short docs for the features you ship\n\nWho should apply\nCurrent students in Computer Science, Software Engineering or Information Technology. Problem solving and teamwork matter more than experience.' },
  { id: 'data-analyst', title: 'Junior Data Analyst', company: 'Northwind Health', zip: '30303', loc: 'Atlanta, GA', type: 'entry_level', workplace: 'onsite', pay: [58000, 66000, 'year'], closes: 6, posted: 5,
    description: 'Turn patient-experience survey data into clear dashboards that help clinic managers decide where to improve.\n\nWhat you will do\n• Clean and query data with SQL and Excel\n• Build weekly dashboards in Tableau\n• Present findings to non-technical teams\n\nGood fit for recent graduates in Statistics, Mathematics, Economics, Data Science or Computer Science. Python is a plus. 0-1 years of experience.' },
  { id: 'cyber-intern', title: 'Cybersecurity Intern', company: 'Sentinel Systems Group', zip: '20001', loc: 'Washington, DC', type: 'internship', workplace: 'onsite', pay: [25, 30, 'hour'], closes: 20, posted: 1,
    description: 'Help a security operations team monitor alerts, document incidents, and harden internal systems.\n\n• Triage security alerts and escalate real threats\n• Run vulnerability scans on Linux and Windows hosts\n• Keep incident response runbooks up to date\n\nStudents studying Cybersecurity, Computer Science or Information Technology. Networking and Python coursework helps; Security+ is a plus.' },
  { id: 'marketing-coord', title: 'Digital Marketing Coordinator', company: 'Brightline Media', zip: null, loc: 'Remote (U.S.)', type: 'entry_level', workplace: 'remote', pay: [48000, 54000, 'year'], closes: 15, posted: 8,
    description: 'Plan and publish social campaigns for nonprofit clients, then report on what is working.\n\n• Write and schedule posts across social media channels\n• Design simple graphics in Canva\n• Track engagement with Google Analytics and share monthly results\n\nEntry-level role for recent graduates in Marketing, Communications or Journalism. Strong writing and communication skills required.' },
  { id: 'env-tech', title: 'Environmental Field Technician (Entry Level)', company: 'Green Valley Conservancy', zip: '80202', loc: 'Denver, CO', type: 'entry_level', workplace: 'onsite', pay: [45000, 50000, 'year'], closes: 25, posted: 10,
    description: 'Collect water and soil samples across Front Range field sites and log results for long-term habitat studies.\n\n• Collect and label field samples on a schedule (field research)\n• Map sites with GIS tools\n• Enter and check data in Excel\n\nRecent graduates in Environmental Science, Biology or Geography. Training provided.' },
  { id: 'finance-intern', title: 'Financial Analyst Intern', company: 'Harbor Point Capital', zip: '60601', loc: 'Chicago, IL', type: 'internship', workplace: 'onsite', pay: [27, 32, 'hour'], closes: 4, posted: 12,
    description: 'Support a corporate finance team with budgeting, forecasting and monthly reporting.\n\n• Update budget-versus-actual reports in Excel\n• Help build forecasting models (financial modeling)\n• Prepare charts and presentations for leadership\n\nRising juniors and seniors in Finance, Accounting, Economics or Business.' },
  { id: 'ux-intern', title: 'UX Design Intern', company: 'Pixel & Pine Studio', zip: null, loc: 'Remote (U.S.)', type: 'internship', workplace: 'remote', pay: [22, 26, 'hour'], closes: 18, posted: 2,
    description: 'Research, sketch and prototype app screens with a small design team.\n\n• Run user interviews and usability testing\n• Turn findings into wireframes and Figma prototypes\n• Hand off clear specs to developers (HTML/CSS knowledge helps)\n\nStudents in Graphic Design, Human-Computer Interaction, Psychology or Computer Science.' },
  { id: 'it-support', title: 'IT Support Specialist (Entry Level)', company: 'Cedar Ridge School District', zip: '27401', loc: 'Greensboro, NC', type: 'entry_level', workplace: 'onsite', pay: [44000, 50000, 'year'], closes: 9, posted: 4,
    description: 'Keep classrooms running by fixing laptops, managing accounts and helping teachers with everyday tech problems.\n\n• Resolve help desk tickets in person and remotely\n• Set up and image Windows laptops; manage Active Directory accounts\n• Maintain Wi-Fi and classroom networking gear\n\nNo experience required for recent IT graduates; strong customer service and troubleshooting skills.' },
];

export async function seedDemo(db = pool, { quiet = false } = {}) {
  const log = (...a) => { if (!quiet) console.log(...a); };
  const pw = await hashPassword(DEMO_PASSWORD);
  const user = async (email, role, name) => {
    const { rows: [u] } = await db.query(
      `insert into users (email, password_hash, role, full_name, email_verified_at) values ($1,$2,$3,$4, now())
       on conflict (lower(email)) do update set role = excluded.role returning id`, [email, pw, role, name]);
    return u.id;
  };
  const adminId = await user('admin@clm.test', 'admin', 'Site Admin');
  const studentId = await user('student@clm.test', 'student', 'Jordan Lee');
  const employerId = await user('employer@clm.test', 'employer', 'Riley Chen');

  await db.query(
    `insert into student_profiles (user_id, headline, school, major, degree_level, grad_year, zip, search_radius_miles, interests, job_types)
     values ($1, 'Data-curious CS student', 'Georgia State University', 'Computer Science', 'bachelor', 2027, '30303', 50, '{"Data & Analytics","Software & IT"}', '{internship,entry_level}')
     on conflict (user_id) do nothing`, [studentId]);
  await db.query(
    `insert into student_skills (user_id, skill_id) select $1, id from skills where name = any($2) on conflict do nothing`,
    [studentId, ['Python', 'SQL', 'Excel', 'Git', 'Communication']]);
  await db.query('insert into notification_prefs (user_id) values ($1), ($2), ($3) on conflict do nothing', [studentId, employerId, adminId]);

  const { rows: [company] } = await db.query(
    `insert into companies (name, website, description, hq_zip, status, created_by, reviewed_at, reviewed_by)
     values ('Northwind Health', 'https://example.com', 'Regional healthcare network investing in data-driven care.', '30303', 'approved', $1, now(), $2)
     on conflict (lower(name)) do update set status = 'approved' returning id`, [employerId, adminId]);
  await db.query('insert into company_members (company_id, user_id, role) values ($1, $2, $3) on conflict do nothing', [company.id, employerId, 'owner']);

  const geoCache = new Map();
  let n = 0;
  for (const s of SAMPLE_JOBS) {
    const normalized = {
      externalId: s.id, title: s.title, companyName: s.company, description: s.description, summary: s.description.split('\n')[0],
      applyUrl: null, postedAt: days(-s.posted), closesAt: days(s.closes),
      locations: s.workplace === 'remote' ? [] : [{ label: s.loc, zip: s.zip }],
      workplace: s.workplace, payMin: s.pay[0], payMax: s.pay[1], payPeriod: s.pay[2],
      jobTypeHint: s.type, hiringPaths: [], lowGrade: null, category: null, majors: [],
    };
    const prepared = await prepareJob(db, normalized, { geoCache });
    if (!prepared.ok) { log(`  skipped sample ${s.title}: ${prepared.reason}`); continue; }
    const isNorthwind = s.company === 'Northwind Health';
    await tx(async (client) => {
      await upsertJob(client, prepared.job, {
        source: isNorthwind ? 'employer' : 'sample', companyId: isNorthwind ? company.id : null,
        applyMethod: isNorthwind ? 'in_platform' : 'external', createdBy: isNorthwind ? employerId : null,
      });
    }, db);
    n++;
  }
  // Sample jobs need an apply link; point them at a search on USAJOBS so the button works in the demo
  await db.query(`update jobs set apply_url = 'https://www.usajobs.gov/search/results/?hp=student' where source = 'sample' and apply_url is null`);
  log(`  demo accounts ready (password: ${DEMO_PASSWORD})\n    admin@clm.test · student@clm.test · employer@clm.test`);
  log(`  loaded ${n} sample jobs`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  (async () => {
    console.log('Seeding reference data…');
    await seedReference();
    if (process.argv.includes('--demo')) {
      console.log('Adding demo data…');
      await seedDemo();
    }
    await pool.end();
    console.log('Done.');
  })().catch((err) => { console.error(err); process.exit(1); });
}
