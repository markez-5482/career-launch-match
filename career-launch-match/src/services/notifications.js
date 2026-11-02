// In-app notifications (the bell) plus matching emails, respecting each user's email settings.
import { config } from '../config.js';
import { queueEmail, renderEmail } from './mailer.js';

/**
 * @param db         client or pool
 * @param userId
 * @param n          { kind, title, body, link, dedupeKey, emailPref: 'email_followups'|'email_deadlines'|'email_status'|null, emailSubject, buttonLabel }
 * @returns true if a new notification was created (false if it was a duplicate)
 */
export async function notify(db, userId, n) {
  const { rows } = await db.query(
    `insert into notifications (user_id, kind, title, body, link, dedupe_key) values ($1,$2,$3,$4,$5,$6)
     on conflict (user_id, dedupe_key) do nothing returning id`,
    [userId, n.kind, n.title.slice(0, 200), n.body || null, n.link || null, n.dedupeKey || null]);
  if (!rows.length) return false;
  if (n.emailPref && !['email_followups', 'email_deadlines', 'email_status'].includes(n.emailPref)) throw new Error('Unknown email preference');
  if (n.emailPref) {
    const { rows: [u] } = await db.query(
      `select u.email, u.full_name, u.email_verified_at, coalesce(p.${n.emailPref}, true) as wants
         from users u left join notification_prefs p on p.user_id = u.id where u.id = $1`, [userId]);
    if (u && u.wants && u.email_verified_at) {
      const first = (u.full_name || '').split(' ')[0];
      const { text, html } = renderEmail({
        heading: n.title,
        paragraphs: [first ? `Hi ${first},` : 'Hi,', n.body].filter(Boolean),
        button: n.link ? { label: n.buttonLabel || 'Open Career Launch Match', url: `${config.publicUrl}${n.link}` } : null,
      });
      await queueEmail(db, { userId, to: u.email, subject: n.emailSubject || n.title, text, html });
    }
  }
  return true;
}
