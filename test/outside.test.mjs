import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { SOURCES, fromGoogle, fromTodo, merge, openOutside } from '../src/main/outside.mjs';
import { exampleState, reduce } from '../src/shared/state.mjs';
import { addDays, iso } from '../src/shared/dates.mjs';

const today = iso(new Date());
const until = async (ok) => { for (let i = 0; i < 100; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 30)); } throw new Error('It never happened'); };

test('events become plans', () => {
  const [timed] = fromGoogle({ id: 'a', summary: 'Standup', start: { dateTime: `${today}T09:30:00` }, end: { dateTime: `${today}T10:00:00` } }, today, today);
  assert.deepEqual([timed.date, timed.time, timed.mins, timed.from], [today, '09:30', 30, 'google']);
  const trip = fromGoogle({ id: 'b', summary: 'Trip', start: { date: '2027-01-30' }, end: { date: '2027-02-02' } }, '2027-01-01', '2027-03-01');
  assert.deepEqual(trip.map((p) => p.date), ['2027-01-30', '2027-01-31', '2027-02-01']);
  const said = (more) => fromGoogle({ id: 'c', start: { date: today }, end: { date: addDays(today, 1) }, ...more }, today, today).length;
  assert.deepEqual([said({}), said({ status: 'cancelled' }), said({ eventType: 'workingLocation' }), said({ attendees: [{ self: true, responseStatus: 'declined' }] })], [1, 0, 0, 0]);
});

test('tasks become plans: late and undated ones wait under today', () => {
  const at = (day) => fromTodo({ id: 'x', title: 'Pay rent', ...(day && { dueDateTime: { dateTime: `${day}T00:00:00.0000000`, timeZone: 'UTC' } }) }, 'l', '2027-01-10').date;
  assert.deepEqual([at(), at('2027-01-02'), at('2027-01-15')], ['2027-01-10', '2027-01-10', '2027-01-15']);
});

test('ticks on events stay, and finished tasks stay on show for a week', () => {
  const event = { id: 'google:a', from: 'google', date: today, done: { [today]: true }, project: 'p' };
  assert.deepEqual(merge([event], [{ id: 'google:a', from: 'google', date: today }], 'google', today)[0], event);
  const task = (date) => ({ id: `todo:${date}`, from: 'todo', date, ticked: true, done: { [date]: true } });
  assert.deepEqual(merge([task(today), task(addDays(today, -9))], [], 'todo', today).map((i) => i.date), [today]);
});

/** Google and Microsoft in one small server, strict about the sign-in. */
async function world(t) {
  const seen = { patches: [], tokens: 0, status: 'notStarted', dead: false };
  let challenge;
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const send = (out, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/token') {
      const form = new URLSearchParams(body);
      if (seen.dead) return send({ error: 'invalid_grant' }, 400);
      if (form.get('grant_type') === 'authorization_code' && crypto.createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== challenge) return send({ error: 'bad_verifier' }, 400);
      return send({ access_token: `t${++seen.tokens}`, expires_in: seen.short ? 1 : 3600, refresh_token: 'r' });
    }
    if (req.headers.authorization !== `Bearer t${seen.tokens}`) return send({ error: { message: 'who are you' } }, 401);
    if (url.pathname.endsWith('/calendarList')) return send({ items: [{ id: 'me@x', primary: true }, { id: 'hidden' }] });
    if (url.pathname.endsWith('/events')) return url.searchParams.get('pageToken') ? send({ items: [{ id: 'e2', summary: 'Dinner', start: { dateTime: `${today}T19:00:00` }, end: { dateTime: `${today}T20:00:00` } }] }) : send({ nextPageToken: 'n', items: [{ id: 'e1', summary: 'Standup', start: { dateTime: `${today}T09:30:00` }, end: { dateTime: `${today}T10:00:00` } }] });
    if (url.pathname === '/me/todo/lists') return send({ value: [{ id: 'l1' }], ...(seen.trap && { '@odata.nextLink': 'http://evil.test/more' }) });
    if (req.method === 'PATCH') { seen.patches.push(JSON.parse(body).status); seen.status = JSON.parse(body).status; return send({}); }
    return send({ value: seen.status === 'completed' ? [] : [{ id: 'k1', title: 'Buy milk' }] });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  let state = exampleState(today);
  const kept = {};
  const outside = openOutside({
    secrets: { get: (k) => kept[k] ?? null, set: (k, v) => { if (v) kept[k] = v; else delete kept[k]; } }, state: () => state, change: (a) => { state = reduce(state, a); }, onStatus: () => {},
    sources: Object.fromEntries(Object.entries(SOURCES).map(([id, s]) => [id, { ...s, host: '127.0.0.1', authorize: `${url}/auth`, token: `${url}/token`, api: url }])),
    // Stands in for the person signing in in their browser.
    open: async (page) => { const q = new URL(page).searchParams; challenge = q.get('code_challenge'); assert.equal((await fetch(`${q.get('redirect_uri')}?code=c&state=wrong`)).status, 404); await fetch(`${q.get('redirect_uri')}?code=c&state=${q.get('state')}`); },
  });
  t.after(() => outside.close());
  return { seen, outside, kept, state: () => state, act: (a) => { state = reduce(state, a); outside.changed(); }, of: (from) => state.items.filter((i) => i.from === from) };
}

test('Google: signing in brings the events, disconnecting takes them away', async (t) => {
  const w = await world(t);
  const own = w.state().items.length;
  await w.outside.connect('google', { id: 'app' });
  assert.deepEqual(w.of('google').map((i) => i.title), ['Standup', 'Dinner']);
  w.act({ type: 'item/remove', id: 'google:e1' });
  assert.equal(w.of('google').length, 2);
  w.outside.disconnect('google');
  assert.deepEqual([w.state().items.length, w.kept.google], [own, { client: { id: 'app' } }]);
});

test('To Do: ticking here ticks it there, and undo takes it back', async (t) => {
  const w = await world(t);
  await w.outside.connect('todo', { id: 'app' });
  const before = w.state();
  w.act({ type: 'item/toggle', id: 'todo:k1', day: today });
  await until(() => w.seen.patches.length === 1);
  await w.outside.sync('todo');
  assert.equal(w.of('todo').length, 1, 'a finished task stays on show');
  assert.ok(before);
  w.act({ type: 'item/toggle', id: 'todo:k1', day: today });
  await until(() => w.seen.patches.length === 2);
  assert.deepEqual(w.seen.patches, ['completed', 'notStarted']);
});

test('a sign-in is renewed when it is old, asks again when it has run out, and never goes to another address', async (t) => {
  const w = await world(t);
  w.seen.short = true;
  await w.outside.connect('todo', { id: 'app' });
  await w.outside.sync('todo');
  assert.ok(w.seen.tokens > 2);
  w.seen.trap = true;
  await w.outside.sync('todo');
  assert.match(w.outside.status().todo.error, /unexpected address/);
  w.seen.dead = true;
  await w.outside.sync('todo');
  assert.equal(w.outside.status().todo.on, false);
  assert.match(w.outside.status().todo.error, /Sign in again/);
  assert.equal(w.of('todo').length, 1, 'nothing is lost');
});
