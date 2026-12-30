// Brings in Google Calendar events and Microsoft To Do tasks. The person signs in on Google's or Microsoft's own page,
// and Dayflock talks to them straight from this computer. Google Calendar is only ever read. In To Do, ticking works both ways.
import crypto from 'node:crypto';
import http from 'node:http';
import { addDays, iso } from '../shared/dates.mjs';
import { guessArea } from '../shared/parse.mjs';

const EVERY = 3 * 60 * 1000;
const PATIENCE = 5 * 60 * 1000;

export const SOURCES = {
  google: {
    name: 'Google Calendar', scope: 'https://www.googleapis.com/auth/calendar.readonly',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', api: 'https://www.googleapis.com/calendar/v3',
    host: '127.0.0.1', extra: { access_type: 'offline', prompt: 'consent' },
  },
  todo: {
    name: 'Microsoft To Do', scope: 'offline_access Tasks.ReadWrite',
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', api: 'https://graph.microsoft.com/v1.0',
    host: 'localhost', extra: { prompt: 'select_account' },
  },
};

export class SignedOut extends Error {}

const page = (title, text) => `<!doctype html><meta charset="utf-8"><title>Dayflock</title><body style="font:500 20px/1.5 system-ui;background:#0b2023;color:#fbfdfb;display:grid;place-content:center;height:90vh;text-align:center"><h1 style="font-weight:500">${title}</h1><p>${text}</p>`;

async function tokens(source, body) {
  const res = await fetch(source.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(20000) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = String(json.error_description ?? json.error ?? res.status).split(/[\r\n]/)[0].slice(0, 160);
    throw json.error === 'invalid_grant' ? new SignedOut('The sign-in has run out') : new Error(`Sign-in was refused: ${why}`);
  }
  return { access: json.access_token, until: Date.now() + (json.expires_in - 60) * 1000, refresh: json.refresh_token };
}

/** Opens the sign-in page in the browser and waits for it to come back to this computer. */
export async function signIn(source, client, open, signal) {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const state = crypto.randomBytes(24).toString('base64url');
  const server = http.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const redirect = `http://${source.host}:${server.address().port}`;
  try {
    const code = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The sign-in took too long. Try again')), PATIENCE);
      const over = (fn, value) => { clearTimeout(timer); fn(value); };
      signal?.addEventListener('abort', () => over(reject, new Error('Sign-in was cancelled')));
      server.on('request', (req, res) => {
        const said = new URL(req.url, redirect).searchParams;
        // Anything without the right state did not come from the page we opened.
        if (said.get('state') !== state) { res.writeHead(404).end(); return; }
        const ok = said.get('code');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }).end(ok ? page('You’re signed in', 'You can close this tab and go back to Dayflock.') : page('That didn’t work', 'Close this tab and try again in Dayflock.'));
        if (ok) over(resolve, ok); else over(reject, new Error(said.get('error') === 'access_denied' ? 'The sign-in was cancelled' : 'The sign-in did not work'));
      });
      open(`${source.authorize}?${new URLSearchParams({ client_id: client.id, redirect_uri: redirect, response_type: 'code', scope: source.scope, state,
        code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...source.extra })}`);
    });
    return await tokens(source, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect, client_id: client.id, ...(client.secret && { client_secret: client.secret }) });
  } finally { server.close(); }
}

const clock = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** One event becomes a plan, or one plan per day when it runs over several whole days. */
export function fromGoogle(event, from, to) {
  if (event.status === 'cancelled' || event.eventType === 'workingLocation' || event.attendees?.some((a) => a.self && a.responseStatus === 'declined')) return [];
  const title = (event.summary ?? 'Busy').slice(0, 200);
  const plan = { title, area: guessArea(title), repeat: null, from: 'google', link: event.htmlLink };
  if (event.start.dateTime) {
    const start = new Date(event.start.dateTime);
    const mins = Math.round((new Date(event.end.dateTime) - start) / 60000);
    return [{ ...plan, id: `google:${event.id}`, date: iso(start), time: clock(start), mins: Math.max(5, Math.min(1440, mins)) }];
  }
  const days = [];
  // An all-day event ends on the day after its last one.
  for (let d = event.start.date < from ? from : event.start.date; d < event.end.date && d <= to; d = addDays(d, 1)) days.push({ ...plan, id: `google:${event.id}:${d}`, date: d, time: null, mins: null });
  return days;
}

/** To Do gives a day as midnight, sometimes in UTC, so midnight here can look like the evening before. */
function dayOf({ dateTime, timeZone }) {
  if (timeZone !== 'UTC' || /T00:00:00/.test(dateTime)) return dateTime.slice(0, 10);
  return iso(new Date(`${dateTime.slice(0, 19)}Z`));
}

/** One open task becomes a plan on its due day. Late ones and ones with no date wait under today. */
export function fromTodo(task, list, today) {
  const due = task.dueDateTime ? dayOf(task.dueDateTime) : null;
  const date = due && due > today ? due : today;
  let time = null;
  if (task.isReminderOn && task.reminderDateTime) {
    const { dateTime, timeZone } = task.reminderDateTime;
    const at = new Date(`${dateTime.slice(0, 19)}${timeZone === 'UTC' ? 'Z' : ''}`);
    if (iso(at) === date) time = clock(at);
  }
  const title = (task.title || 'Task').slice(0, 200);
  return { id: `todo:${task.id}`, title, date, time, mins: null, repeat: null, area: guessArea(title), done: {}, from: 'todo', list, task: task.id, ticked: false };
}

/** Keeps what the person ticked: events have no tick of their own, and finished tasks stay on show for a week. */
export function merge(before, fresh, from, today) {
  const old = new Map(before.filter((i) => i.from === from).map((i) => [i.id, i]));
  const items = fresh.map((i) => ({ ...i, project: old.get(i.id)?.project, done: from === 'google' ? old.get(i.id)?.done ?? {} : {} }));
  if (from === 'google') return items;
  const open = new Set(items.map((i) => i.id));
  return [...items, ...[...old.values()].filter((i) => i.ticked && !open.has(i.id) && i.date >= addDays(today, -7))];
}

/** state() and change(action) reach the planner. onStatus hears how each source is doing. */
export function openOutside({ secrets, state, change, onStatus, open, sources = SOURCES, every = EVERY }) {
  const status = {};
  const busy = {}; // one thing at a time per source
  const signing = {};
  const say = (id, now) => { status[id] = { ...status[id], ...now }; onStatus({ ...status }); };

  async function call(id, where, options = {}) {
    const source = sources[id];
    const kept = secrets.get(id);
    if (!kept?.refresh) throw new SignedOut('Not signed in');
    let { access } = kept;
    if (!access || kept.until < Date.now()) {
      const next = await tokens(source, { grant_type: 'refresh_token', refresh_token: kept.refresh, client_id: kept.client.id, ...(kept.client.secret && { client_secret: kept.client.secret }), ...(id === 'todo' && { scope: source.scope }) });
      secrets.set(id, { ...kept, ...next, refresh: next.refresh ?? kept.refresh });
      ({ access } = next);
    }
    const url = where.startsWith('http') ? where : source.api + where;
    // The next page's address comes from the answer, so make sure it is still theirs before sending the sign-in along.
    if (new URL(url).origin !== new URL(source.api).origin) throw new Error('An unexpected address was given');
    const res = await fetch(url, { ...options, headers: { authorization: `Bearer ${access}`, ...(options.body && { 'content-type': 'application/json' }) }, signal: AbortSignal.timeout(20000) });
    if (res.status === 401) throw new SignedOut('The sign-in has run out');
    if (res.status === 404 && options.method === 'PATCH') return null; // deleted there meanwhile
    if (!res.ok) {
      const why = (await res.json().catch(() => null))?.error?.message;
      throw new Error(why ? why.slice(0, 160) : `${source.name} answered with an error (${res.status})`);
    }
    return res.json();
  }

  const pull = {
    async google(today) {
      const from = addDays(today, -7);
      const to = addDays(today, 60);
      const { items: calendars } = await call('google', '/users/me/calendarList?maxResults=250');
      const events = [];
      for (const { id } of calendars.filter((c) => c.selected || c.primary)) {
        let next = '';
        do {
          const got = await call('google', `/calendars/${encodeURIComponent(id)}/events?${new URLSearchParams({ singleEvents: 'true', maxResults: '250', timeMin: new Date(`${from}T00:00:00`).toISOString(), timeMax: new Date(`${addDays(to, 1)}T00:00:00`).toISOString(), ...(next && { pageToken: next }) })}`);
          events.push(...(got.items ?? []).flatMap((e) => fromGoogle(e, from, to)));
          next = got.nextPageToken;
        } while (next);
      }
      // The same meeting can sit in two calendars.
      return [...new Map(events.map((e) => [e.id, e])).values()];
    },
    async todo(today) {
      const all = async (where) => { const out = []; for (let at = where; at;) { const got = await call('todo', at); out.push(...got.value); at = got['@odata.nextLink']; } return out; };
      const lists = await all('/me/todo/lists');
      const found = await Promise.all(lists.map(async (l) => (await all(`/me/todo/lists/${l.id}/tasks?$top=100&$filter=${encodeURIComponent("status ne 'completed'")}`)).map((t) => fromTodo(t, l.id, today))));
      return found.flat();
    },
  };

  const isTicked = (i) => Object.values(i.done ?? {}).some(Boolean);

  /** Sends ticks made here to To Do. Comparing with what To Do last heard makes Undo work too. */
  async function push() {
    for (const i of state().items.filter((x) => x.from === 'todo' && isTicked(x) !== x.ticked)) {
      const ticked = isTicked(i);
      await call('todo', `/me/todo/lists/${i.list}/tasks/${i.task}`, { method: 'PATCH', body: JSON.stringify({ status: ticked ? 'completed' : 'notStarted' }) });
      change({ type: 'outside', from: 'todo', items: state().items.filter((x) => x.from === 'todo').map((x) => (x.id === i.id ? { ...x, ticked } : x)) });
    }
  }

  const inTurn = (id, work) => {
    busy[id] = (busy[id] ?? Promise.resolve()).then(async () => {
      if (!secrets.get(id)?.refresh) return;
      try { await work(); say(id, { on: true, at: Date.now(), error: null }); } catch (err) {
        say(id, { on: !(err instanceof SignedOut), error: err instanceof SignedOut ? `${err.message}. Sign in again` : /fetch failed|timeout/i.test(err.message) ? 'No internet right now' : err.message });
      }
    });
    return busy[id];
  };

  const sync = (id) => inTurn(id, async () => {
    if (id === 'todo') await push();
    const today = iso(new Date());
    const fresh = await pull[id](today);
    // Something may have been ticked while the list was on its way.
    const items = merge(state().items, fresh, id, today).map((i) => { const now = state().items.find((x) => x.id === i.id); return id === 'todo' && now && isTicked(now) && !now.ticked ? { ...i, done: now.done } : i; });
    const same = JSON.stringify(items) === JSON.stringify(state().items.filter((i) => i.from === id));
    if (!same) change({ type: 'outside', from: id, items });
  });

  for (const id of Object.keys(sources)) { const kept = secrets.get(id); status[id] = { on: Boolean(kept?.refresh), ready: Boolean(kept?.client), at: null, error: null }; }
  const all = () => Object.keys(sources).forEach(sync);
  const timer = setInterval(all, every);
  timer.unref?.();
  all();

  let pushTimer;
  return {
    status: () => status,
    sync,
    /** Call after every change to the planner. */
    changed() { if (status.todo?.on && state().items.some((i) => i.from === 'todo' && isTicked(i) !== i.ticked)) { clearTimeout(pushTimer); pushTimer = setTimeout(() => inTurn('todo', push), 1200); } },
    async connect(id, client) {
      signing[id]?.abort();
      signing[id] = new AbortController();
      const app = client ?? secrets.get(id)?.client;
      if (!app?.id) throw new Error('The app ID is missing');
      say(id, { waiting: true, error: null });
      try {
        secrets.set(id, { client: app });
        const kept = await signIn(sources[id], app, open, signing[id].signal);
        if (!kept.refresh) throw new Error('The sign-in did not allow Dayflock to stay connected. Try again');
        secrets.set(id, { client: app, ...kept });
        say(id, { waiting: false, on: true, ready: true });
        await sync(id);
      } catch (err) { say(id, { waiting: false, ready: true, error: err.message }); throw err; }
    },
    /** Signs out here and takes its plans off the planner. Nothing changes at Google or Microsoft. */
    disconnect(id) {
      signing[id]?.abort();
      const client = secrets.get(id)?.client;
      secrets.set(id, client ? { client } : null);
      change({ type: 'outside', from: id, items: [] });
      say(id, { on: false, waiting: false, at: null, error: null });
    },
    close() { clearInterval(timer); clearTimeout(pushTimer); },
  };
}
