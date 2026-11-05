// Resume check: a strength score with concrete tips, plus in-demand skills the student is missing.
// Tips are tuned for U.S. student resumes (one page, projects and experience, measurable results).

const SECTIONS = [
  { key: 'contact', label: 'Contact information', points: 10, test: (t) => /[\w.+-]+@[\w-]+\.[\w.]+/.test(t) && /\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/.test(t),
    tip: 'Put your email and phone number at the top so recruiters can reach you.' },
  { key: 'education', label: 'Education', points: 15, test: (t) => /\b(education|university|college|bachelor|associate|b\.?s\.?|b\.?a\.?|gpa|expected (?:graduation|may|december|20\d\d))\b/i.test(t),
    tip: 'Add an Education section with your school, degree, major and expected graduation date.' },
  { key: 'experience', label: 'Experience', points: 15, test: (t) => /\b(experience|employment|work history|intern(?:ship)?|assistant|associate|worked)\b/i.test(t),
    tip: 'Add an Experience section. Part-time jobs, campus jobs and volunteering all count.' },
  { key: 'projects', label: 'Projects', points: 15, test: (t) => /\bprojects?\b/i.test(t),
    tip: 'Add 2–3 projects (class, personal or club). They prove skills when you don’t have much work experience yet.' },
  { key: 'skills', label: 'Skills section', points: 10, test: (t) => /\b(skills|technical skills|proficienc|tools|technologies)\b/i.test(t),
    tip: 'Add a Skills section listing the tools and languages you know, matched to the jobs you want.' },
  { key: 'leadership', label: 'Leadership or activities', points: 10, test: (t) => /\b(leadership|activities|volunteer|club|organization|president|captain|mentor|society|chapter)\b/i.test(t),
    tip: 'Mention clubs, leadership roles or volunteering. Employers hiring students look for them.' },
  { key: 'achievements', label: 'Awards or certifications', points: 5, test: (t) => /\b(award|honou?rs?|dean'?s list|scholarship|certif|achievement)\b/i.test(t),
    tip: 'List any honors, scholarships or certifications (Dean’s List counts).' },
];
const ACTION_VERBS = /\b(led|built|developed|designed|created|analy[sz]ed|managed|improved|increased|reduced|launched|organized|implemented|automated|coordinated|presented|trained|researched|wrote|delivered|streamlined)\b/gi;

export function reviewResumeText(text, { skillCount = 0 } = {}) {
  const t = String(text || '');
  const words = t.split(/\s+/).filter(Boolean).length;
  const checks = SECTIONS.map((s) => ({ key: s.key, label: s.label, points: s.points, ok: s.test(t), tip: s.tip }));
  const verbs = new Set((t.match(ACTION_VERBS) || []).map((v) => v.toLowerCase()));
  const numbers = (t.match(/\b\d+(?:\.\d+)?\s*(?:%|percent|\+|k\b)|\$\s?\d[\d,]*|\b\d{2,}\s+(?:students|users|people|customers|members|hours|records|tickets)/gi) || []).length;
  const hasLink = /linkedin\.com\/in\/|github\.com\//i.test(t);
  const lengthOk = words >= 200 && words <= 850;
  checks.push(
    { key: 'verbs', label: 'Strong action verbs', points: 8, ok: verbs.size >= 4, tip: `Start bullet points with action verbs like built, led, analyzed or improved${verbs.size ? ` (we found ${verbs.size})` : ''}.` },
    { key: 'numbers', label: 'Measurable results', points: 7, ok: numbers >= 2, tip: 'Add numbers to show impact: “cut report time 30%,” “tutored 25 students,” “handled 40 tickets a week.”' },
    { key: 'links', label: 'LinkedIn or portfolio link', points: 3, ok: hasLink, tip: 'Add your LinkedIn or GitHub/portfolio URL in the header.' },
    { key: 'length', label: 'One-page length', points: 2, ok: lengthOk, tip: words < 200 ? `It’s short (${words} words). Add projects, coursework or activities.` : `It’s long (${words} words). Most student resumes fit on one page.` },
  );
  const max = checks.reduce((s, c) => s + c.points, 0);
  const score = Math.round((100 * checks.filter((c) => c.ok).reduce((s, c) => s + c.points, 0)) / max);
  return {
    score, words, skillCount,
    label: score >= 85 ? 'Strong' : score >= 65 ? 'Good, with room to grow' : score >= 45 ? 'Needs work' : 'Just getting started',
    checks: checks.map(({ key, label, ok, tip }) => ({ key, label, ok, tip: ok ? null : tip })),
  };
}

/** Skills that show up most in open jobs for this student's interests that the student doesn't list yet. */
export async function inDemandSkills(db, userId, { limit = 8 } = {}) {
  const { rows: [p] } = await db.query('select interests from student_profiles where user_id = $1', [userId]);
  const interests = p?.interests?.length ? p.interests : null;
  const { rows } = await db.query(
    `with pool as (select id from jobs where status = 'open' and duplicate_of is null and ($2::text[] is null or category = any($2)))
     select s.id, s.name, s.category, count(*)::int as jobs, (select count(*) from pool)::int as total
       from job_skills js join pool on pool.id = js.job_id join skills s on s.id = js.skill_id
      where not exists (select 1 from student_skills ss where ss.user_id = $1 and ss.skill_id = s.id)
        and s.category <> 'Core skills'
      group by s.id order by count(*) desc, s.name limit $3`, [userId, interests, limit]);
  return {
    basedOn: interests || ['all open jobs'],
    skills: rows.map((r) => ({
      id: r.id, name: r.name, category: r.category, jobs: r.jobs, share: r.total ? Math.round((100 * r.jobs) / r.total) : 0,
      learnUrl: `https://www.coursera.org/search?query=${encodeURIComponent(r.name)}`,
    })),
  };
}
