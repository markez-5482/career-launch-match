// Decides whether a job is realistically obtainable by a current student or recent graduate.
// Every listing on the site must pass this check. The reason is stored and shown to students.

const SENIOR_TITLE = /\b(senior|sr\.?|lead(?![- ]?gen)|principal|staff|director|manager|head of|vice president|vp|chief|architect|supervisor(?:y)?|executive|partner|superintendent|expert|specialist iii|level (?:iii|iv|v)|attorney|physician|nurse practitioner)\b/i;
const HIGH_LEVEL_SUFFIX = /\b(?:iii|iv|v|vi|3|4|5)\s*$|\b(?:iii|iv)\b/i;
const INTERN = /\b(intern|interns|internship|internships|co-?op|summer analyst|summer associate|apprentice|apprenticeship|student trainee|student assistant|student worker|pathways intern|fellowship|fellow|externship|work[- ]study)\b/i;
const ENTRY = /\b(entry[- ]level|new grad(?:uate)?s?|recent grad(?:uate)?s?|recent college grad(?:uate)?s?|early[- ]career|graduate program|rotational program|junior|jr\.?|associate\b(?! director| manager| vice| partner| professor)|trainee|level i\b|level 1\b|(?:engineer|analyst|developer|specialist|technician|assistant|coordinator) i\b|no experience (?:required|necessary)|0\s*[-–to]+\s*[12]\s*years?)\b/i;
const EXPERIENCE = /(?:(?:minimum|at least|min\.?)\s+(?:of\s+)?)?(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*(\d{1,2})\s*)?(?:years?|yrs?)\.?\s+(?:of\s+)?(?:[A-Za-z0-9][\w/+.-]*\s+){0,4}experience/gi;
// Staff who run internship programs are not interns
const INTERN_STAFF = /\binterns?(?:hips?)?\s+(?:program\s+)?(?:manager|coordinator|director|lead|recruiter|specialist|supervisor|administrator)\b/i;
// Recruiters and coordinators who run student hiring ("Early Career Recruiter") are staff jobs, not student jobs
const STUDENT_HIRING_STAFF = /\b(early[- ]careers?|university|campus|emerging talent|new grad(?:uate)?s?|student programs?|internship programs?)\b.*\b(recruit(?:er|ing)|sourcer|talent partner|coordinator|program (?:manager|lead|specialist))\b|\b(recruit(?:er|ing)|sourcer|talent partner|coordinator)\b.*\b(early[- ]careers?|university|campus|emerging talent|new grad(?:uate)?s?)\b/i;
// Fellowships that need a finished doctorate or medical degree aren't for students
const DOCTORATE_FELLOW = /\b(post-?doc(?:toral)?|physicians?|residency|m\.?d\.? required|board[- ]certified|clinical fellow(?:ship)?|medical fellow(?:ship)?|completed (?:a |your )?(?:ph\.?d|doctorate|medical degree))\b/i;
// Well-known new-graduate programs whose titles contain "Manager" or "Executive"
const GRAD_PROGRAM_TITLE = /\b(associate product (?:marketing )?manager|rotational (?:product )?manager|^(?:junior|jr\.?)\s+(?:account|sales|marketing) (?:executive|manager))\b/i;
// Federal programs written for students or new graduates (can start above GS-11, e.g. law clerks with an LL.M.)
const STUDENT_PROGRAM = /\b(students?|honors program|recent grad(?:uate)?s?|ll\.?m\.?|j\.?d\.? candidates?)\b/i;
const GS_FAMILY = /^(GS|GG|GL|GP|GM|GW)$/i;
const SECURITY_CLEARANCE_ACTIVE = /\b(active|current)\s+(ts\/sci|top secret|secret)\s+clearance\b/i;

const SEASON_START = { winter: [0, 1], spring: [0, 15], summer: [5, 1], fall: [8, 1], autumn: [8, 1] }; // [month index, day]

/**
 * Titles like "Summer 2025 Intern" or "Software Engineer, New Grad (2025)" go stale once that term or year has begun/passed.
 * Returns a skip reason, or null if the title has no date or the date is still ahead.
 */
export function staleTermReason(title, now = new Date()) {
  const t = String(title || '');
  const seasons = [...t.matchAll(/\b(winter|spring|summer|fall|autumn)\s*(?:'|’)?\s*(20\d{2}|\d{2})\b/gi)];
  if (seasons.length) {
    const starts = seasons.map((m) => {
      const year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
      const [mo, day] = SEASON_START[m[1].toLowerCase()];
      return { label: `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${year}`, date: new Date(year, mo, day) };
    });
    // Stale only if every term it mentions has already started ("Summer 2026 / Fall 2027" is still fine)
    if (starts.every((x) => x.date <= now)) return `That term has already started ("${starts.at(-1).label}")`;
    return null;
  }
  const years = [...t.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
  if (years.length && Math.max(...years) < now.getFullYear()) return `For ${Math.max(...years)}, which has passed`;
  return null;
}

/** Smallest "N years of experience" requirement found in the text, or null. */
export function minYearsRequired(text, { educationAlternatives = false } = {}) {
  if (!text) return null;
  let min = null;
  for (const m of String(text).matchAll(EXPERIENCE)) {
    const n = Number(m[1]);
    // Ignore "1-2 years of experience preferred" style ranges that start low
    if (!Number.isFinite(n)) continue;
    // Skip phrases like "students with 0 years" or "within 2 years of graduation"
    const ctx = text.slice(Math.max(0, m.index - 25), m.index).toLowerCase();
    if (/within|graduat|since|last/.test(ctx)) continue;
    // Company history, not a requirement: "over 60 years of experience", "we have 15 years of experience serving…"
    if (n > 20) continue;
    const sentence = text.slice(Math.max(0, m.index - 80), m.index).split(/[.!?]\s/).pop().toLowerCase();
    if (n >= 10 && /\b(?:we have|we've|our (?:company|firm|team|organization|founders?)|company has|firm has|founded|history|legacy|heritage|brings|boasts|backed by|proud)\b|\bwith (?:over|more than|nearly|almost)\s*$/.test(sentence)) continue;
    // Federal qualification text often says "a degree, OR 4 years of experience": the degree route is what students use
    if (educationAlternatives) {
      const after = text.slice(m.index, m.index + 220).split(/[.!?]\s/)[0];
      const whole = `${sentence} ${after}`.toLowerCase();
      if (/\bor\b/.test(whole) && /\b(degree|education|college|bachelor'?s?|coursework|semester hours|graduate study)\b/.test(whole)) continue;
    }
    if (min === null || n < min) min = n;
  }
  return min;
}

/**
 * @param {object} job  { title, description, jobTypeHint, hiringPaths:[], lowGrade, payPlan, now }
 * @returns {{ eligible: boolean, jobType: 'internship'|'entry_level'|null, reason: string }}
 */
export function checkEligibility(job) {
  const title = String(job.title || '').trim();
  const desc = String(job.description || '');
  const hint = job.jobTypeHint;
  const paths = (job.hiringPaths || []).map((p) => String(p).toLowerCase());
  const lowGrade = job.lowGrade !== undefined && job.lowGrade !== null && job.lowGrade !== '' ? Number(job.lowGrade) : null;

  if (!title) return { eligible: false, jobType: null, reason: 'Missing job title' };

  const stale = staleTermReason(title, job.now || new Date());
  if (stale) return { eligible: false, jobType: null, reason: stale };

  const isInternTitle = INTERN.test(title) && !INTERN_STAFF.test(title);
  if (!isInternTitle && STUDENT_HIRING_STAFF.test(title)) {
    return { eligible: false, jobType: null, reason: 'Staff job that runs student hiring, not a student job' };
  }
  // "Fellow" alone doesn't make a student job: postdoc and medical fellowships need a finished doctorate
  const onlyFellow = isInternTitle && /\bfellow(?:ship)?s?\b/i.test(title) && !/\b(intern|internship|co-?op|apprentice|student|undergrad|graduate fellowship)\b/i.test(title);
  if (onlyFellow && DOCTORATE_FELLOW.test(`${title}\n${desc}`)) {
    return { eligible: false, jobType: null, reason: 'Needs a finished doctorate or medical degree' };
  }
  if (GRAD_PROGRAM_TITLE.test(title)) {
    return { eligible: true, jobType: 'entry_level', reason: 'New-graduate program role' };
  }
  const federalStudentPath = paths.includes('student') || paths.includes('graduates');
  // A real GS grade (other pay plans like FCA's use different numbers)
  const gsGrade = lowGrade !== null && Number.isFinite(lowGrade) && lowGrade <= 15 && (!job.payPlan || GS_FAMILY.test(job.payPlan)) ? lowGrade : null;
  const years = minYearsRequired(`${title}\n${desc}`, { educationAlternatives: federalStudentPath });
  // Internships are student jobs by definition; their "years of experience" lines are preferences or boilerplate
  if (!isInternTitle && years !== null && years > 2) {
    return { eligible: false, jobType: null, reason: `Requires ${years}+ years of experience` };
  }

  if (federalStudentPath) {
    // The agency itself says students / recent graduates can apply, so only clearly senior roles are removed.
    if (gsGrade !== null && gsGrade >= 12 && !isInternTitle && !STUDENT_PROGRAM.test(title)) {
      return { eligible: false, jobType: null, reason: `Starts at GS-${gsGrade}, a senior grade` };
    }
    const top = title.match(/\b(supervisory|supervisor|manager|director|chief|head of|executive|deputy|senior|sr\.?|principal)\b/i);
    if (top && !isInternTitle) return { eligible: false, jobType: null, reason: `Senior-level title ("${top[0]}")` };
    // Student-only postings are Pathways internships; postings also open to the public or graduates are regular entry-level jobs
    const studentOnly = paths.includes('student') && !paths.includes('public') && !paths.includes('graduates');
    const internLike = isInternTitle || /\bstudent\b/i.test(title) || hint === 'internship' || studentOnly;
    if (paths.includes('student')) {
      return { eligible: true, jobType: internLike ? 'internship' : 'entry_level', reason: internLike ? 'Federal student position (USAJOBS Students hiring path)' : 'Open to current students (USAJOBS Students hiring path)' };
    }
    return { eligible: true, jobType: internLike ? 'internship' : 'entry_level', reason: 'Open to recent graduates (USAJOBS Recent Graduates hiring path)' };
  }

  if (SENIOR_TITLE.test(title) && !isInternTitle) {
    return { eligible: false, jobType: null, reason: `Senior-level title ("${title.match(SENIOR_TITLE)[0]}")` };
  }
  if (HIGH_LEVEL_SUFFIX.test(title) && !isInternTitle) {
    return { eligible: false, jobType: null, reason: 'Mid- or senior-level job grade in title' };
  }
  if (SECURITY_CLEARANCE_ACTIVE.test(desc) && !isInternTitle) {
    return { eligible: false, jobType: null, reason: 'Requires an existing security clearance' };
  }

  if (isInternTitle) return { eligible: true, jobType: 'internship', reason: 'Internship or co-op role' };
  if (ENTRY.test(title)) return { eligible: true, jobType: 'entry_level', reason: 'Entry-level role' };

  if (gsGrade !== null && gsGrade <= 7) {
    return { eligible: true, jobType: 'entry_level', reason: `Starts at GS-${gsGrade}, which a bachelor's degree can qualify you for` };
  }

  if (hint === 'internship' || hint === 'entry_level') {
    if (years !== null && years <= 2) {
      return { eligible: true, jobType: hint, reason: `${hint === 'internship' ? 'Internship' : 'Entry-level'} role (${years === 0 ? 'no' : `${years} year${years === 1 ? '' : 's'}`} of experience required)` };
    }
    if (INTERN.test(desc) || ENTRY.test(desc) || years === null) {
      return { eligible: true, jobType: hint, reason: hint === 'internship' ? 'Marked as an internship by the employer' : 'Marked as entry level by the employer' };
    }
  }

  if (ENTRY.test(desc) || /\b(no (?:prior )?experience (?:required|necessary)|will train|training provided|students? (?:are )?(?:encouraged|welcome) to apply|current students|recent graduates)\b/i.test(desc)) {
    return { eligible: true, jobType: 'entry_level', reason: 'Description says it is open to entry-level candidates' };
  }

  return { eligible: false, jobType: null, reason: 'No internship or entry-level signals found' };
}
