// Decides whether a job is realistically obtainable by a current student or recent graduate.
// Every listing on the site must pass this check. The reason is stored and shown to students.

const SENIOR_TITLE = /\b(senior|sr\.?|lead|principal|staff|director|manager|head of|vice president|vp|chief|architect|supervisor(?:y)?|executive|partner|superintendent|expert|specialist iii|level (?:iii|iv|v)|attorney|physician|nurse practitioner)\b/i;
const HIGH_LEVEL_SUFFIX = /\b(?:iii|iv|v|vi|3|4|5)\s*$|\b(?:iii|iv)\b/i;
const INTERN = /\b(intern|interns|internship|internships|co-?op|summer analyst|summer associate|apprentice|apprenticeship|student trainee|student assistant|student worker|pathways intern|fellowship|fellow|externship|work[- ]study)\b/i;
const ENTRY = /\b(entry[- ]level|new grad(?:uate)?s?|recent grad(?:uate)?s?|recent college grad(?:uate)?s?|early[- ]career|graduate program|rotational program|junior|jr\.?|associate\b(?! director| manager| vice| partner| professor)|trainee|level i\b|level 1\b|(?:engineer|analyst|developer|specialist|technician|assistant|coordinator) i\b|no experience (?:required|necessary)|0\s*[-–to]+\s*[12]\s*years?)\b/i;
const EXPERIENCE = /(?:(?:minimum|at least|min\.?)\s+(?:of\s+)?)?(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*(\d{1,2})\s*)?(?:years?|yrs?)\.?\s+(?:of\s+)?(?:[A-Za-z0-9][\w/+.-]*\s+){0,4}experience/gi;
const SECURITY_CLEARANCE_ACTIVE = /\b(active|current)\s+(ts\/sci|top secret|secret)\s+clearance\b/i;

/** Smallest "N years of experience" requirement found in the text, or null. */
export function minYearsRequired(text) {
  if (!text) return null;
  let min = null;
  for (const m of String(text).matchAll(EXPERIENCE)) {
    const n = Number(m[1]);
    // Ignore "1-2 years of experience preferred" style ranges that start low
    if (!Number.isFinite(n)) continue;
    // Skip phrases like "students with 0 years" or "within 2 years of graduation"
    const ctx = text.slice(Math.max(0, m.index - 25), m.index).toLowerCase();
    if (/within|graduat|since|last/.test(ctx)) continue;
    if (min === null || n < min) min = n;
  }
  return min;
}

/**
 * @param {object} job  { title, description, jobTypeHint, hiringPaths:[], lowGrade, source }
 * @returns {{ eligible: boolean, jobType: 'internship'|'entry_level'|null, reason: string }}
 */
export function checkEligibility(job) {
  const title = String(job.title || '').trim();
  const desc = String(job.description || '');
  const hint = job.jobTypeHint;
  const paths = (job.hiringPaths || []).map((p) => String(p).toLowerCase());
  const lowGrade = job.lowGrade !== undefined && job.lowGrade !== null && job.lowGrade !== '' ? Number(job.lowGrade) : null;

  if (!title) return { eligible: false, jobType: null, reason: 'Missing job title' };

  const isInternTitle = INTERN.test(title);
  const federalStudentPath = paths.includes('student') || paths.includes('graduates');
  const years = minYearsRequired(`${title}\n${desc}`);
  if (years !== null && years > 2) {
    return { eligible: false, jobType: null, reason: `Requires ${years}+ years of experience` };
  }

  if (federalStudentPath) {
    // The agency itself says students / recent graduates can apply, so only clearly senior roles are removed.
    if (lowGrade !== null && Number.isFinite(lowGrade) && lowGrade >= 12) {
      return { eligible: false, jobType: null, reason: `Starts at GS-${lowGrade}, a senior grade` };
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

  if (lowGrade !== null && Number.isFinite(lowGrade) && lowGrade <= 7) {
    return { eligible: true, jobType: 'entry_level', reason: `Starts at GS-${lowGrade}, which a bachelor's degree can qualify you for` };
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
