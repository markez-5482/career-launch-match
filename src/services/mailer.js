// Email: messages are queued in the email_outbox table, then sent by the scheduler.
// Without SMTP settings (development), they are marked "logged" and can be read in Admin > Email outbox.
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { pool } from '../db.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let transport = null;
function getTransport() {
  if (!config.smtp.host) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.smtp.host, port: config.smtp.port, secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    });
  }
  return transport;
}

/** Simple branded email: heading, paragraphs, optional button. */
export function renderEmail({ heading, paragraphs = [], button, footer }) {
  const text = [heading, '', ...paragraphs, button ? `\n${button.label}: ${button.url}` : '', '', footer || 'Career Launch Match · You can change email settings on your Notifications page.'].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#EEEAF6;font-family:Arial,Helvetica,sans-serif;color:#1A1328">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:8px;border:1px solid #D7D3E0;overflow:hidden" cellpadding="0" cellspacing="0">
  <tr><td style="padding:18px 28px;background:#120C1C"><span style="display:inline-block;background:#6EF0C8;color:#120C1C;font-weight:800;font-size:12px;padding:6px 7px;border-radius:3px">CLM</span>
  <span style="font-weight:700;margin-left:10px;color:#EEEAF6">Career Launch Match</span></td></tr>
  <tr><td style="padding:26px 28px"><h1 style="font-size:21px;margin:0 0 14px;color:#120C1C">${esc(heading)}</h1>
  ${paragraphs.map((p) => `<p style="font-size:15px;line-height:1.55;margin:0 0 12px;color:#3A3150">${esc(p)}</p>`).join('')}
  ${button ? `<p style="margin:22px 0 4px"><a href="${esc(button.url)}" style="background:#6EF0C8;color:#120C1C;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:6px;display:inline-block">${esc(button.label)}</a></p>
  <p style="font-size:12px;color:#5C5470;margin:10px 0 0">Button not working? Copy this link: ${esc(button.url)}</p>` : ''}
  </td></tr><tr><td style="padding:16px 28px;border-top:1px solid #E1DEE9;font-size:12px;color:#5C5470">${esc(footer || 'You can change email settings on your Notifications page.')}</td></tr>
  </table></td></tr></table></body></html>`;
  return { text, html };
}

export async function queueEmail(db, { userId = null, to, subject, text, html }) {
  await db.query(
    'insert into email_outbox (user_id, to_email, subject, text_body, html_body) values ($1, $2, $3, $4, $5)',
    [userId, to, subject.slice(0, 200), text, html || null]);
}

/** Send up to `limit` queued emails. Returns counts. */
export async function sendQueuedEmails(db = pool, { limit = 25 } = {}) {
  const { rows } = await db.query(
    `update email_outbox set attempts = attempts + 1
      where id in (select id from email_outbox where status = 'queued' and attempts < 5 and (next_attempt_at is null or next_attempt_at <= now())
                    order by created_at limit $1 for update skip locked)
      returning *`, [limit]);
  const t = getTransport();
  let sent = 0, failed = 0, logged = 0;
  for (const m of rows) {
    if (!t) {
      await db.query("update email_outbox set status = 'logged', sent_at = now() where id = $1", [m.id]);
      if (!config.isTest) console.log(`[mail:dev] To ${m.to_email} · ${m.subject}`);
      logged++;
      continue;
    }
    try {
      await t.sendMail({ from: config.smtp.from, to: m.to_email, subject: m.subject, text: m.text_body, html: m.html_body || undefined });
      await db.query("update email_outbox set status = 'sent', sent_at = now(), last_error = null where id = $1", [m.id]);
      sent++;
    } catch (err) {
      // Email services have short outages and daily limits: wait longer after each failed try
      const final = m.attempts >= 5;
      const waitMinutes = [1, 5, 15, 60][m.attempts - 1] ?? 60;
      await db.query(
        `update email_outbox set status = $2, last_error = $3, next_attempt_at = now() + make_interval(mins => $4) where id = $1`,
        [m.id, final ? 'failed' : 'queued', String(err.message).slice(0, 500), waitMinutes]);
      if (!config.isTest) console.error(`[mail] couldn't send to ${m.to_email} (try ${m.attempts}): ${err.message}`);
      failed++;
    }
  }
  return { sent, failed, logged };
}
