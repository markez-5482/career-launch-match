// Match score: how well one job fits one student, with a readable breakdown.
// Factors that don't apply (e.g. a job with no detectable skills) are left out of the total
// instead of counting against the student.

const WEIGHTS = { skills: 40, interests: 20, type: 15, location: 15, major: 10 };

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

export function scoreJob(job, student) {
  const parts = [];
  const profile = student || {};
  const studentSkills = new Set(profile.skillIds || []);

  // Skills
  const jobSkills = job.skillIds || [];
  if (jobSkills.length) {
    const matched = jobSkills.filter((id) => studentSkills.has(id));
    parts.push({
      key: 'skills', label: 'Skills', max: WEIGHTS.skills,
      points: Math.round((WEIGHTS.skills * matched.length) / jobSkills.length),
      detail: !studentSkills.size
        ? 'Add skills or upload a resume to compare.'
        : matched.length
          ? `You have ${matched.length} of the ${jobSkills.length} skills we found in this posting.`
          : 'None of your skills appear in this posting yet.',
      matchedIds: matched,
      missingIds: jobSkills.filter((id) => !studentSkills.has(id)),
    });
  }

  // Career interests
  if (job.category) {
    const hit = (profile.interests || []).includes(job.category);
    parts.push({
      key: 'interests', label: 'Career interests', max: WEIGHTS.interests, points: hit ? WEIGHTS.interests : 0,
      detail: !(profile.interests || []).length ? 'Pick career interests on your profile to compare.'
        : hit ? `Matches your interest in ${job.category}.` : `${job.category} isn't one of your interests.`,
    });
  }

  // Job type
  const wanted = profile.jobTypes && profile.jobTypes.length ? profile.jobTypes : ['internship', 'entry_level'];
  const typeHit = wanted.includes(job.jobType);
  parts.push({
    key: 'type', label: 'Job type', max: WEIGHTS.type, points: typeHit ? WEIGHTS.type : 0,
    detail: typeHit ? `${job.jobType === 'internship' ? 'Internship' : 'Entry level'}, which you're looking for.`
      : `This is ${job.jobType === 'internship' ? 'an internship' : 'an entry-level job'}; you're looking for ${wanted.map((t) => (t === 'internship' ? 'internships' : 'entry-level jobs')).join(' and ')}.`,
  });

  // Location
  if (profile.hasLocation || job.workplace === 'remote') {
    let points = 0;
    let detail;
    const radius = profile.radiusMiles || 100;
    if (job.workplace === 'remote') {
      points = profile.openToRemote === false ? 6 : WEIGHTS.location;
      detail = profile.openToRemote === false ? "Remote role (you said you prefer in person)." : 'Remote, so it works from where you live.';
    } else if (job.distanceMiles == null) {
      detail = 'Location couldn’t be measured.';
      points = 5;
    } else if (job.distanceMiles <= radius) {
      points = WEIGHTS.location;
      detail = `${Math.round(job.distanceMiles)} miles from your ZIP code, within your ${radius}-mile range.`;
    } else if (job.distanceMiles <= radius * 2) {
      points = 8;
      detail = `${Math.round(job.distanceMiles)} miles away, a bit outside your ${radius}-mile range.`;
    } else {
      detail = `${Math.round(job.distanceMiles)} miles from your ZIP code.`;
    }
    parts.push({ key: 'location', label: 'Location', max: WEIGHTS.location, points, detail });
  }

  // Major
  const major = norm(profile.major);
  if (major && (job.majors?.length || job.description)) {
    const majors = (job.majors || []).map(norm);
    const text = norm(`${job.title} ${job.description || ''}`);
    const hit = majors.some((m) => m && (m === major || m.includes(major) || major.includes(m)))
      || (major.length > 3 && text.includes(major));
    parts.push({
      key: 'major', label: 'Major', max: WEIGHTS.major, points: hit ? WEIGHTS.major : 0,
      detail: hit ? `Mentions your major (${profile.major}).` : `Doesn't mention ${profile.major}.`,
    });
  }

  const max = parts.reduce((s, p) => s + p.max, 0);
  const points = parts.reduce((s, p) => s + p.points, 0);
  const score = max ? Math.round((100 * points) / max) : 0;
  const personalized = studentSkills.size > 0 || (profile.interests || []).length > 0 || !!major;
  return { score, personalized, parts };
}

export function scoreLabel(score) {
  if (score >= 80) return 'Great match';
  if (score >= 60) return 'Good match';
  if (score >= 40) return 'Fair match';
  return 'Low match';
}
