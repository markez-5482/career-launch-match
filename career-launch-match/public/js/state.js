// Session + shared data the whole site needs.
import { api } from './api.js';

export const session = { me: null, meta: null, listeners: new Set() };

export async function refreshMe() {
  try { session.me = await api.get('/auth/me'); } catch { session.me = { user: null }; }
  session.listeners.forEach((fn) => fn(session.me));
  return session.me;
}

export async function getMeta() {
  if (!session.meta) session.meta = await api.get('/meta');
  return session.meta;
}

export const user = () => session.me?.user || null;
export const role = () => session.me?.user?.role || null;
export const onSessionChange = (fn) => { session.listeners.add(fn); return () => session.listeners.delete(fn); };
