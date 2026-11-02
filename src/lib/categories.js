// Assigns each job one career field, so students' "career interests" can match it.

const RULES = [
  ['Cybersecurity', /\b(cyber|infosec|information security|information assurance|security (?:analyst|engineer|operations|intern)|soc analyst|penetration|vulnerability)/i],
  ['Design & Creative', /\b(ux\b|ui\b|user experience|product design|graphic|visual\b|visual design|creative|illustrat|animation|video|photograph|motion design|designer)/i],
  ['Data & Analytics', /\b(data|analytics|statistic|business intelligence|machine learning|quantitative|actuar|economist|research analyst)/i],
  ['Software & IT', /\b(software|developer|programmer|web\b|website|front[- ]?end|back[- ]?end|full[- ]?stack|devops|cloud|it specialist|information technology|help desk|technical support|desktop support|network|systems? admin|qa |quality assurance|computer|mobile|app developer|sre\b)/i],
  ['Healthcare', /\b(nurs|health|medical|clinical|clinic\b|clinics\b|pharma|patient|therap|dental|hospital\b|hospitals\b|physician)/i],
  ['Science & Environment', /\b(scien|biolog|chemist|laborator|environment|ecolog|geolog|physics\b|physicist|wildlife|forestry|hydrolog|botan|conservation|natural resource|fisheries|meteorolog)/i],
  ['Engineering', /\b(engineer|engineering|mechanical|electrical|civil\b|chemical eng|aerospace|manufacturing|industrial|structural|cad\b|drafter)/i],
  ['Marketing & Communications', /\b(market\b|marketing|communicat|social media|public relations|content\b|copywrit|writer|editor|journalis|brand\b|branding|public affairs|media\b)/i],
  ['Business & Finance', /\b(financ|accounting|accountant|audit|tax\b|taxes|taxation|budget|business|consult|investment|banking|bank\b|treasury|management analyst|contract specialist|procurement|human resources|recruit|talent|sales|insurance|underwrit|economics)/i],
  ['Operations & Logistics', /\b(logistic|supply chain|operations|warehouse|transport|inventory|purchas|fleet|distribution)/i],
  ['Education & Community', /\b(teach|tutor|education|instruct|social work|community|youth|counsel|librar|camp\b|camps\b)/i],
  ['Government & Public Service', /\b(policy|government|public service|legislat|program analyst|program assistant|administrative|clerk|park ranger|legal|paralegal|law\b|attorney|judicial|court\b|courts\b)/i],
];

export function inferCategory(...texts) {
  const text = texts.filter(Boolean).join(' • ');
  for (const [cat, re] of RULES) if (re.test(text)) return cat;
  return null;
}

// Federal occupational series (USAJOBS JobCategory code) → career field
const SERIES = [
  [/^2210$/, 'Software & IT'], [/^(1550|0854)$/, 'Software & IT'], [/^0080$/, 'Cybersecurity'],
  [/^(1515|1520|1529|1530|1560)$/, 'Data & Analytics'], [/^(0110|0150)$/, 'Data & Analytics'],
  [/^08\d\d$/, 'Engineering'], [/^(0028|04\d\d|13\d\d|0401)$/, 'Science & Environment'],
  [/^(05\d\d|0343|1102|1160|1163|0201|0203)$/, 'Business & Finance'], [/^(1035|1082|1087)$/, 'Marketing & Communications'],
  [/^(1001|1084|1071|1060)$/, 'Design & Creative'], [/^06\d\d$/, 'Healthcare'], [/^17\d\d$/, 'Education & Community'],
  [/^(20\d\d|0346|2101|2150)$/, 'Operations & Logistics'], [/^(01\d\d|03\d\d|09\d\d|0025)$/, 'Government & Public Service'],
];

export function categoryFromSeries(code) {
  const c = String(code || '').padStart(4, '0');
  for (const [re, cat] of SERIES) if (re.test(c)) return cat;
  return null;
}
