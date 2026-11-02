// Fake outside APIs for tests (and the shape of real responses, useful as documentation).
export const NEXT_YEAR = new Date().getFullYear() + 1; // keeps "Summer <year>" titles in the future
const iso = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 19);

export function usajobsItem({ id, title, org = 'Department of the Interior', hiringPath = ['student'], lowGrade = '4', location, lat, lng, state = 'Georgia', city = 'Atlanta, Georgia', remote = false, series = '2210', duties = [], qual = '', closes = 20, summary }) {
  return {
    MatchedObjectId: id,
    MatchedObjectDescriptor: {
      PositionID: `ANN-${id}`,
      PositionTitle: title,
      PositionURI: `https://www.usajobs.gov:443/job/${id}`,
      ApplyURI: [`https://www.usajobs.gov:443/job/${id}/apply`],
      PositionLocationDisplay: location,
      PositionLocation: [{ LocationName: location, CountryCode: 'United States', CountrySubDivisionCode: state, CityName: city, Longitude: lng, Latitude: lat }],
      OrganizationName: org,
      DepartmentName: 'Department of the Interior',
      JobCategory: [{ Name: 'Information Technology Management', Code: series }],
      JobGrade: [{ Code: 'GS' }],
      PositionSchedule: [{ Name: 'Full-time', Code: '1' }],
      QualificationSummary: qual,
      PositionRemuneration: [{ MinimumRange: '18.50', MaximumRange: '24.10', RateIntervalCode: 'PH', Description: 'Per Hour' }],
      PublicationStartDate: iso(-3),
      ApplicationCloseDate: iso(closes),
      UserArea: { Details: { JobSummary: summary || `${title} position.`, MajorDuties: duties, LowGrade: lowGrade, HighGrade: lowGrade, HiringPath: hiringPath, RemoteIndicator: remote, TeleworkEligible: false, WhoMayApply: { Name: 'Students', Code: '' }, RequiredDocuments: 'Resume and transcripts.' } },
    },
  };
}

export const USAJOBS_ITEMS = [
  usajobsItem({ id: '800001', title: 'Student Trainee (Information Technology)', location: 'Atlanta, Georgia', lat: 33.7489, lng: -84.3881,
    duties: ['Assist with help desk tickets and troubleshooting for Windows laptops', 'Document network changes'], qual: 'Coursework in Python or SQL is helpful.' }),
  usajobsItem({ id: '800002', title: 'IT Specialist (Recent Graduate)', hiringPath: ['graduates'], lowGrade: '7', location: 'Anywhere in the U.S. (remote job)', lat: '', lng: '', remote: true, city: '', state: '',
    qual: 'Bachelor’s degree in Computer Science. Experience with Linux, networking and cybersecurity.' }),
  usajobsItem({ id: '800003', title: 'Supervisory IT Specialist', hiringPath: ['public', 'fed-competitive'], lowGrade: '14', location: 'Washington, District of Columbia', lat: 38.89, lng: -77.03, state: 'District of Columbia', city: 'Washington, District of Columbia' }),
  usajobsItem({ id: '800004', title: 'Management Analyst', hiringPath: ['public'], lowGrade: '9', location: 'Denver, Colorado', lat: 39.74, lng: -104.99, state: 'Colorado', city: 'Denver, Colorado',
    qual: 'Applicants must have at least 3 years of specialized experience.', series: '0343' }),
];

// Shapes copied from a real USAJOBS response: unpaid ("WC") student volunteer job, remote, with 0,0 coordinates
export function usajobsVolunteerItem(id = '800009') {
  const item = usajobsItem({ id, title: 'Student Volunteer', hiringPath: ['student'], lowGrade: '00', series: '0099',
    location: 'Anywhere in the U.S. (remote job), United States', lat: 0, lng: 0, remote: true, city: '', state: undefined });
  const d = item.MatchedObjectDescriptor;
  d.PositionLocation = [{ LocationName: 'Anywhere in the U.S. (remote job), United States', CountryCode: 'United States', CityName: '', Longitude: 0, Latitude: 0 }];
  d.PositionRemuneration = [{ MinimumRange: '0.0', MaximumRange: '0.0', RateIntervalCode: 'WC', Description: 'Without Compensation' }];
  d.PositionOfferingType = [{ Name: '', Code: '15328' }];
  d.UserArea.Details.SecurityClearance = 'Not Required';
  return item;
}

// The Muse public jobs API: results come back 20 a page (2 here, to test paging)
const museJob = (id, name, level, locations, { company = 'Acme Robotics', category = 'Software Engineering', contents } = {}) => ({
  id, name, type: 'external', model_type: 'jobs', short_name: `job-${id}`, publication_date: `${iso(-2)}Z`,
  contents: contents || `<p>Join ${company} as a ${name}. Work with <b>Python</b> and SQL. Students and recent graduates welcome.</p>`,
  locations: locations.map((n) => ({ name: n })), categories: [{ name: category }],
  levels: [{ name: level, short_name: level === 'Internship' ? 'internship' : 'entry' }], tags: [],
  refs: { landing_page: `https://www.themuse.com/jobs/acme/job-${id}` }, company: { id: 9, short_name: 'acme', name: company },
});
export const MUSE_JOBS = [
  museJob(5001, 'Software Engineering Intern', 'Internship', ['Atlanta, GA']),
  museJob(5002, 'Marketing Intern', 'Internship', ['Flexible / Remote'], { company: 'Brightside Co', category: 'Marketing' }),
  museJob(5003, 'Product Intern', 'Internship', ['London, United Kingdom'], { category: 'Product Management' }),
  museJob(5004, 'Data Analyst', 'Entry Level', ['New York, NY', 'Flexible / Remote'], { category: 'Data and Analytics' }),
  museJob(5005, 'Sales Development Representative', 'Entry Level', ['Chicago, IL'], { category: 'Sales', contents: '<p>Requires 4+ years of B2B sales experience.</p>' }),
];

export const GREENHOUSE_JOBS = {
  jobs: [
    { id: 101, title: `Software Engineering Intern (Summer ${NEXT_YEAR})`, absolute_url: 'https://boards.greenhouse.io/acme/jobs/101', updated_at: iso(-1), location: { name: 'Atlanta, GA' },
      content: '&lt;p&gt;Build features in &lt;strong&gt;React&lt;/strong&gt; and Node.js. Students pursuing a CS degree.&lt;/p&gt;', departments: [{ name: 'Engineering' }] },
    { id: 102, title: 'Senior Backend Engineer', absolute_url: 'https://boards.greenhouse.io/acme/jobs/102', updated_at: iso(-2), location: { name: 'Remote - US' }, content: '&lt;p&gt;7+ years of experience.&lt;/p&gt;', departments: [] },
    { id: 103, title: 'Data Analyst, New Grad', absolute_url: 'https://boards.greenhouse.io/acme/jobs/103', updated_at: iso(-1), location: { name: 'Remote - US' },
      content: '&lt;ul&gt;&lt;li&gt;SQL and Tableau dashboards&lt;/li&gt;&lt;/ul&gt;', departments: [{ name: 'Analytics' }] },
  ],
};

export const CUSTOM_FEED = {
  data: {
    results: [
      { ref: 'A1', name: 'Marketing Intern', org: { title: 'Brightside Co' }, place: 'Chicago, IL', body: '<p>Social media and content writing for campus brands.</p>', link: 'https://brightside.example/jobs/A1', kind: 'Internship' },
      { ref: 'A2', name: 'Regional Sales Director', org: { title: 'Brightside Co' }, place: 'Chicago, IL', body: '10+ years of sales leadership.', link: 'https://brightside.example/jobs/A2', kind: 'Full-time' },
    ],
  },
};

/** fetch() replacement that serves the fixtures above. Record calls for assertions. */
export function mockFetch(overrides = {}) {
  const calls = [];
  const state = { usajobs: USAJOBS_ITEMS, greenhouse: GREENHOUSE_JOBS, custom: CUSTOM_FEED, muse: MUSE_JOBS, ...overrides };
  const fn = async (url, opts = {}) => {
    calls.push({ url, headers: opts.headers || {} });
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const u = new URL(url);
    if (u.hostname === 'data.usajobs.gov') {
      if (opts.headers?.['Authorization-Key'] !== 'test-usajobs-key') return json({ message: 'Unauthorized' }, 401);
      const wanted = (u.searchParams.get('HiringPath') || '').split(/[;:]/).filter(Boolean);
      const items = wanted.length ? state.usajobs.filter((i) => i.MatchedObjectDescriptor.UserArea.Details.HiringPath.some((h) => wanted.includes(h))) : state.usajobs;
      return json({ SearchResult: { SearchResultCount: items.length, SearchResultCountAll: items.length, SearchResultItems: items, UserArea: { NumberOfPages: '1', IsRadialSearch: false } } });
    }
    if (u.hostname === 'www.themuse.com' && u.pathname === '/api/public/jobs') {
      const levels = u.searchParams.getAll('level');
      const all = state.muse.filter((j) => !levels.length || j.levels.some((l) => levels.includes(l.name)));
      const per = 2, page = Number(u.searchParams.get('page') || 0), pageCount = Math.max(1, Math.ceil(all.length / per));
      if (page > 99) return json({ error: 'page too high' }, 400);
      return json({ page, page_count: pageCount, items_per_page: per, took: 3, timed_out: false, total: all.length, results: all.slice(page * per, page * per + per), aggregations: {} });
    }
    if (u.hostname === 'boards-api.greenhouse.io') {
      if (u.pathname === '/v1/boards/acme') return json({ name: 'Acme Robotics' });
      if (u.pathname === '/v1/boards/acme/jobs') return json(state.greenhouse);
      return json({ status: 404 }, 404);
    }
    if (u.hostname === 'feeds.brightside.example') {
      if (opts.headers?.['X-Api-Key'] !== 'secret-123') return json({ error: 'forbidden' }, 403);
      return json(state.custom);
    }
    return json({ error: 'not found' }, 404);
  };
  fn.calls = calls;
  fn.state = state;
  return fn;
}
