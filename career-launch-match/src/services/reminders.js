// Finds follow-ups and deadlines that need a nudge. Safe to run often: every reminder has a dedupe key.
import { pool } from '../db.js';
import { notify } from './notifications.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export async function runReminders(db = pool) {
  let created = 0;

  // 1) Follow-ups that are due today (in the student's time zone) or overdue
  const { rows: due } = await db.query(
    `select a.id, a.user_id, a.title, a.company_name, a.status, a.next_action_on, a.next_action_note
       from applications a join users u on u.id = a.user_id
      where a.next_action_on is not null
        and a.status not in ('offer', 'rejected', 'withdrawn')
        and a.next_action_on <= (now() at time zone u.timezone)::date
      limit 500`);
  for (const a of due) {
    const ok = await notify(db, a.user_id, {
      kind: 'followup',
      title: `Follow up: ${a.title}${a.company_name ? ` at ${a.company_name}` : ''}`,
      body: a.next_action_note || (a.status === 'applied' ? 'A short, polite check-in with the recruiter keeps your application top of mind.' : 'You planned to take the next step on this application today.'),
      link: `/tracker?app=${a.id}`,
      dedupeKey: `followup:${a.id}:${a.next_action_on}`,
      emailPref: 'email_followups',
      buttonLabel: 'Open your tracker',
    });
    if (ok) {
      created++;
      await db.query("insert into application_events (application_id, kind, detail) values ($1, 'reminder', $2)", [a.id, `Follow-up reminder sent for ${a.next_action_on}`]);
    }
  }

  // 2) Applied a while ago with no follow-up planned: suggest one
  const { rows: stale } = await db.query(
    `select a.id, a.user_id, a.title, a.company_name, coalesce(p.followup_days, 7) as days
       from applications a join users u on u.id = a.user_id left join notification_prefs p on p.user_id = a.user_id
      where a.status = 'applied' and a.next_action_on is null and a.applied_at is not null
        and a.applied_at < now() - make_interval(days => coalesce(p.followup_days, 7))
      limit 500`);
  for (const a of stale) {
    const ok = await notify(db, a.user_id, {
      kind: 'followup',
      title: `It’s been ${plural(a.days, 'day', 'days')} since you applied to ${a.title}`,
      body: `Haven't heard back from ${a.company_name || 'the employer'}? Now is a good time to send a short follow-up email.`,
      link: `/tracker?app=${a.id}`,
      dedupeKey: `nudge:${a.id}`,
      emailPref: 'email_followups',
      buttonLabel: 'Plan your follow-up',
    });
    if (ok) created++;
  }

  // 3) Saved or "interested" jobs closing soon
  const { rows: closing } = await db.query(
    `select distinct on (x.user_id, j.id) x.user_id, j.id as job_id, j.title, j.company_name, j.closes_at,
            ceil(extract(epoch from (j.closes_at - now())) / 86400)::int as days_left
       from (select user_id, job_id from saved_jobs
             union select user_id, job_id from applications where job_id is not null and status = 'interested') x
       join jobs j on j.id = x.job_id
       left join notification_prefs p on p.user_id = x.user_id
      where j.status = 'open' and j.closes_at is not null and j.closes_at > now()
        and j.closes_at < now() + make_interval(days => coalesce(p.deadline_days, 3))
        and not exists (select 1 from applications a2 where a2.user_id = x.user_id and a2.job_id = j.id and a2.status <> 'interested')
      limit 1000`);
  for (const c of closing) {
    const when = c.days_left <= 1 ? 'closes within a day' : `closes in ${c.days_left} days`;
    const ok = await notify(db, c.user_id, {
      kind: 'deadline',
      title: `${c.title} ${when}`,
      body: `${c.company_name} stops taking applications on ${new Date(c.closes_at).toDateString()}. Apply before it’s gone.`,
      link: `/jobs/${c.job_id}`,
      dedupeKey: `deadline:${c.job_id}`,
      emailPref: 'email_deadlines',
      buttonLabel: 'View the job',
    });
    if (ok) created++;
  }
  return created;
}
