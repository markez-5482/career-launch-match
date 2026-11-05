// Notifications (bell), email settings, and account & security.
import { api } from '../api.js';
import { session, refreshMe } from '../state.js';
import { frame, setTopbarTitle, updateCounts, resetFrame } from '../layout.js';
import { navigate } from '../router.js';
import { esc, icon, setTitle, emptyState, timeAgo, formData, showErrors, clearErrors, busy, toast, toastError, confirmDialog } from '../ui.js';

const KIND_ICON = { followup: 'calendar', deadline: 'clock', status: 'building', new_applicant: 'users', review: 'shield' };

export async function notificationsPage() {
  setTitle('Notifications');
  const main = frame('app');
  setTopbarTitle('Notifications');
  main.innerHTML = `<div class="view">
    <div class="page-head"><div><p class="eyebrow">Notifications</p><h1 tabindex="-1">Updates and reminders</h1><p>Follow-ups, deadlines and replies from employers. We also email these unless you turn them off.</p></div>
      <div class="page-actions"><a class="btn btn-ghost" href="/notifications/settings">${icon('mail')}Email settings</a><button type="button" class="btn btn-outline" data-read-all>${icon('check')}Mark all read</button></div></div>
    <h2 class="sr-only">Your notifications</h2><div class="stack" id="notes"><div class="skeleton" style="height:80px"></div></div></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const box = main.querySelector('#notes');
  const notes = await api.get('/notifications');
  box.innerHTML = notes.length ? notes.map((n) => `
    <a class="banner${n.readAt ? '' : ' unread'}" href="${esc(n.link || '#')}" data-note="${n.id}" style="text-decoration:none;color:inherit;${n.readAt ? 'background:var(--surface);border-color:var(--border)' : ''}">
      <span class="banner-icon">${icon(KIND_ICON[n.kind] || 'bell')}</span>
      <p><strong>${esc(n.title)}</strong>${n.readAt ? '' : ' <span class="chip chip-primary" style="padding:1px 8px">New</span>'}<br><span class="muted small">${esc(n.body || '')}${n.body ? ' · ' : ''}${timeAgo(n.createdAt)}</span></p>${icon('arrow')}
    </a>`).join('') : emptyState({ iconName: 'bell', title: 'You’re all caught up', text: 'Reminders about follow-ups and deadlines will show up here.' });
  box.addEventListener('click', (e) => {
    const a = e.target.closest('[data-note]');
    if (a) api.post('/notifications/read', { ids: [Number(a.dataset.note)] }).then(() => { session.me.unreadNotifications = Math.max(0, (session.me.unreadNotifications || 1) - 1); updateCounts(); }).catch(() => {});
  });
  main.querySelector('[data-read-all]').addEventListener('click', async () => {
    await api.post('/notifications/read', { all: true });
    session.me.unreadNotifications = 0; updateCounts();
    notificationsPage();
  });
}

export async function emailSettingsPage() {
  setTitle('Email settings');
  const main = frame('app');
  setTopbarTitle('Email settings');
  const p = await api.get('/notifications/prefs');
  const isStudent = session.me.user.role === 'student';
  main.innerHTML = `<div class="view" style="max-width:720px">
    <div class="page-head"><div><p class="eyebrow">Notifications</p><h1 tabindex="-1">Email settings</h1><p>In-app notifications always appear. Choose which ones also go to ${esc(session.me.user.email)}.</p></div></div>
    ${session.me.user.emailVerified ? '' : `<div class="banner banner-warn"><span class="banner-icon">${icon('mail')}</span><p>Emails can’t be sent until you confirm your address.</p><button type="button" class="btn btn-outline btn-sm" id="resend">Resend confirmation</button></div>`}
    <form class="card form" novalidate>
      ${isStudent ? `<label class="check"><input type="checkbox" name="emailFollowups" ${p.emailFollowups ? 'checked' : ''}><span><strong>Follow-up reminders</strong><br><span class="muted small">When a follow-up date you set arrives, or it’s been a while since you applied.</span></span></label>
      <label class="check"><input type="checkbox" name="emailDeadlines" ${p.emailDeadlines ? 'checked' : ''}><span><strong>Deadline alerts</strong><br><span class="muted small">Before a saved job stops taking applications.</span></span></label>` : ''}
      <label class="check"><input type="checkbox" name="emailStatus" ${p.emailStatus ? 'checked' : ''}><span><strong>${isStudent ? 'Updates from employers' : 'Applicants and account updates'}</strong><br><span class="muted small">${isStudent ? 'When an employer reviews your application, invites you to interview, or makes an offer.' : 'New applicants and approval decisions.'}</span></span></label>
      ${isStudent ? `<div class="form-grid">
        <label class="field"><span>Warn me before deadlines</span><select name="deadlineDays">${[1, 2, 3, 5, 7, 14].map((d) => `<option value="${d}" ${d === p.deadlineDays ? 'selected' : ''}>${d} day${d === 1 ? '' : 's'} before</option>`).join('')}</select></label>
        <label class="field"><span>Suggest a follow-up after applying</span><select name="followupDays">${[3, 5, 7, 10, 14, 21].map((d) => `<option value="${d}" ${d === p.followupDays ? 'selected' : ''}>${d} days</option>`).join('')}</select></label>
      </div>` : ''}
      <p class="form-error" hidden></p>
      <div class="form-actions"><button class="btn btn-primary" type="submit">Save settings</button></div>
    </form></div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  main.querySelector('#resend')?.addEventListener('click', (e) => busy(e.currentTarget, () => api.post('/auth/resend-verification')).then(() => toast('Confirmation email sent.')).catch(toastError));
  const form = main.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(form);
    try {
      await busy(form.querySelector('[type=submit]'), () => api.put('/notifications/prefs', {
        emailFollowups: isStudent ? d.emailFollowups : p.emailFollowups, emailDeadlines: isStudent ? d.emailDeadlines : p.emailDeadlines, emailStatus: d.emailStatus,
        deadlineDays: Number(d.deadlineDays || p.deadlineDays), followupDays: Number(d.followupDays || p.followupDays),
      }), 'Saving…');
      toast('Email settings saved.');
    } catch (err) { showErrors(form, err); }
  });
}

export function accountPage() {
  setTitle('Account & security');
  const main = frame('app');
  setTopbarTitle('Account & security');
  const u = session.me.user;
  main.innerHTML = `<div class="view" style="max-width:720px">
    <div class="page-head"><div><p class="eyebrow">Account</p><h1 tabindex="-1">Account & security</h1><p>Signed in as ${esc(u.email)}${u.emailVerified ? ' · email confirmed' : ''}.</p></div></div>
    <form class="card form" id="pw" novalidate><h2 style="font-size:1.1rem">Change password</h2>
      <label class="field"><span>Current password</span><input type="password" name="currentPassword" autocomplete="current-password"></label>
      <label class="field"><span>New password</span><input type="password" name="newPassword" autocomplete="new-password" minlength="10"><span class="hint">At least 10 characters. You’ll stay signed in here and be signed out everywhere else.</span></label>
      <p class="form-error" hidden></p><div class="form-actions"><button class="btn btn-primary" type="submit">Update password</button></div></form>
    <form class="card form" id="del" novalidate style="border-color:color-mix(in srgb,var(--danger) 35%,var(--border))"><h2 style="font-size:1.1rem">Delete account</h2>
      <p class="muted">This permanently deletes your profile, resumes, saved jobs, tracker and notifications. It can’t be undone.</p>
      <label class="field"><span>Enter your password to confirm</span><input type="password" name="password" autocomplete="current-password"></label>
      <p class="form-error" hidden></p><div class="form-actions"><button class="btn btn-danger-solid" type="submit">${icon('trash')}Delete my account</button></div></form>
  </div>`;
  main.querySelector('h1').focus({ preventScroll: true });
  const pw = main.querySelector('#pw');
  pw.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(pw);
    try { await busy(pw.querySelector('[type=submit]'), () => api.post('/auth/change-password', formData(pw)), 'Updating…'); pw.reset(); toast('Password updated.'); } catch (err) { showErrors(pw, err); }
  });
  const del = main.querySelector('#del');
  del.addEventListener('submit', async (e) => {
    e.preventDefault(); clearErrors(del);
    if (!(await confirmDialog({ title: 'Delete your account?', text: 'Everything will be permanently removed.', confirm: 'Delete forever', danger: true }))) return;
    try {
      await busy(del.querySelector('[type=submit]'), () => api.del('/auth/account', formData(del)), 'Deleting…');
      await refreshMe(); resetFrame(); toast('Your account was deleted.'); navigate('/');
    } catch (err) { showErrors(del, err); }
  });
}
