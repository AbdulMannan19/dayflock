import { html, render, COLOURS } from './ui.js';
import { startSky } from './sky.js';
import { startFlights } from './flights.js';
import { dropAt } from './drag.js';
import { DayPane, ThirdPane } from './day.js';
import { MainPane } from './main-pane.js';
import { createVoice } from './voice.js';
import { orbAt, paneOf, unitFor } from './geometry.js';
import { finishedCount } from '../shared/state.mjs';
import { iso } from '../shared/dates.mjs';
import { pageWith } from '../shared/widgets.mjs';
import { SKIES, nextSky, skyName } from './skies.js';
import * as sound from './sound.js';

const { send } = window.dayflock;
const first = await window.dayflock.hello();
const role = first.role;
const root = document.documentElement;
root.dataset.role = role;

// ---------- everything the page knows ----------

const ctx = {
  ...first,
  now: new Date(),
  words: '', reading: false, dump: null, toast: null,
  chat: null, // talking to Claude: { said, step } while it works, then { said, answer }
  incoming: new Set(), // on their way, so not shown yet
  landed: new Set(),
  lifted: new Set(),
  focusBox: { current: null },
  act: (action) => send('do', action),
  deckPage: 0, // which page of cards is showing
  turnDeck: (page) => { ctx.deckPage = page; draw(); },
};
window.paneOrigin = () => { const p = paneOf(ctx.world, role); return { x: p.x, y: p.y }; };
window.dayflockCtx = ctx;

let queued = false;
function draw() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    ctx.now = new Date();
    ctx.today = iso(ctx.now);
    ctx.sky = skyName(ctx.state.settings.sky);
    for (const key of ['accent', 'ink', 'tint']) root.style.setProperty(`--${key}`, SKIES[ctx.sky][key]);
    sound.sound.on = ctx.state.settings.sound;
    render(html`<${{ main: MainPane, day: DayPane, third: ThirdPane }[role]} ctx=${ctx} />`, document.getElementById('root'));
    placeOrb();
  });
}

function resize() {
  root.style.fontSize = `${unitFor(role, innerWidth, innerHeight)}px`;
  draw();
}

function placeOrb() {
  if (role !== 'main') return;
  // The button sits where the orb will end up; the glass itself is drawn in sky.js.
  const s = orbAt(ctx.world, { ...ctx.live, viewAt: 0, listeningAt: 0 }, 1e13);
  const o = window.paneOrigin();
  root.style.setProperty('--orb-x', `${s.x - o.x}px`);
  root.style.setProperty('--orb-y', `${s.y - o.y}px`);
  root.style.setProperty('--orb-r', `${s.r}px`);
}

// ---------- sky and birds ----------

let finished = -1;
const sky = startSky(document.getElementById('sky'), () => ({
  world: ctx.world, live: ctx.live, pane: paneOf(ctx.world, role), sky: skyName(ctx.state.settings.sky),
  finished: finished < 0 ? (finished = finishedCount(ctx.state)) : finished,
}));

const later = (fn, ms) => setTimeout(() => { fn(); draw(); }, ms);
const flights = startFlights(document.getElementById('flights'), {
  pane: () => paneOf(ctx.world, role),
  colours: COLOURS,
  ink: () => '#f3f6f4',
  onLift: (f) => {
    if (role === 'main') sound.wings(f.join ? 10 : 7);
    if (f.seg !== undefined) { ctx.lifted.add(f.seg); draw(); }
  },
  onLand: (f) => {
    if (f.join) return;
    if (role === 'main') sound.land();
    ctx.incoming.delete(f.id);
    ctx.landed.add(f.id);
    draw();
    later(() => ctx.landed.delete(f.id), 1400);
  },
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Turns to the page that holds a card. True when the page had to change. */
function showCard(id) {
  const page = pageWith(ctx.state, id);
  if (page < 0 || page === ctx.deckPage) return false;
  ctx.turnDeck(page);
  return true;
}

/** Finds where things should land on this screen and tells the main process. */
async function answer({ arrivals }) {
  if (role === 'main' && ctx.live.view === 'today') {
    const card = arrivals.flatMap((a) => a.perches).map((p) => p.match(/^(?:log|tracker):(.+)$/)?.[1]).find(Boolean);
    if (card && showCard(card === 'supplement' ? 'supplements' : card)) await wait(60);
  }
  const o = window.paneOrigin();
  const report = (id, rank, perch, el) => {
    const r = el.getBoundingClientRect();
    if (r.width && r.bottom > 0 && r.top < innerHeight) send('found', { id, rank, perch, x: o.x + r.x + Math.min(r.width / 2, 200), y: o.y + r.y + Math.min(r.height / 2, 90) });
  };
  for (const a of arrivals) {
    a.perches.forEach((perch, rank) => {
      const el = document.querySelector(`[data-perch="${CSS.escape(perch)}"]`);
      if (el) report(a.id, rank, perch, el);
    });
    const words = document.querySelector(`[data-seg="${a.seg}"]`);
    if (words) report(`seg:${a.seg}`, 0, 'words', words);
  }
}

// ---------- talking ----------

let voice = null;
if (role === 'main') {
  voice = createVoice({
    onStatus: (v) => send('voice', v),
    onWords: (w) => send('words', w),
    onLevel: (l) => send('level', l),
    onQuiet: () => stopTalking(),
  });
  // Once the voice model has been downloaded, warm it up at launch so the first word is quick.
  if (localStorage.getItem('voice-ready') && !new URLSearchParams(location.search).has('quiet')) setTimeout(() => voice.boot().catch(() => {}), 2500);
}

async function startTalking() {
  clearDump();
  send('words', '');
  send('listening', true);
  sound.flockUp();
  try {
    await voice.start();
  } catch (err) {
    send('listening', false);
    say(err.name === 'NotFoundError' ? 'No microphone found. Plug one in, or type instead.' : 'Dayflock can’t use the microphone. Allow it in Windows privacy settings, or type instead.');
  }
}

async function stopTalking() {
  if (!voice.running) return;
  ctx.reading = true;
  send('listening', false);
  draw();
  let text = '';
  try { text = await voice.stop(); } catch (err) {
    say(`Your voice could not be read: ${err.message}`);
  }
  ctx.reading = false;
  // In a chat, the words go with whatever is typed and attached there. Elsewhere they are sorted as usual.
  if (text && ctx.chatSend) ctx.chatSend(text);
  else if (text) send('dump', { text });
  else if (!ctx.toast) say('Nothing was heard. Try again a little louder.');
  draw();
}

ctx.talk = () => (voice.running ? stopTalking() : startTalking());
ctx.dumpText = (text) => { clearDump(); send('dump', { text }); };

/** Plays an example as if it were spoken: words appear, rings ripple, birds fly. */
ctx.perform = async (text) => {
  if (performing || voice.running) return;
  performing = true;
  clearDump();
  send('words', '');
  send('listening', true);
  sound.flockUp();
  const words = text.split(' ');
  for (let i = 0; i < words.length; i++) {
    await new Promise((r) => setTimeout(r, 105 + words[i].length * 14));
    send('words', words.slice(0, i + 1).join(' '));
    for (let k = 0; k < 4; k++) setTimeout(() => performing && send('level', 0.25 + Math.random() * 0.6 * Math.sin(((k + 1) / 5) * Math.PI)), k * 34);
  }
  await new Promise((r) => setTimeout(r, 350));
  performing = false;
  send('level', 0);
  send('listening', false);
  send('dump', { text });
};
let performing = false;

let dumpTimer;
function clearDump() {
  clearTimeout(dumpTimer);
  ctx.dump = null;
  ctx.chat = null;
  ctx.lifted = new Set();
  draw();
}
ctx.clearDump = clearDump;

let toastTimer;
/** A short message at the top. One about a chat opens that chat when pressed. */
function say(text, undo = false, ms = 6000, thread = null) {
  ctx.toast = { text, undo, thread };
  clearTimeout(toastTimer);
  toastTimer = later(() => { ctx.toast = null; }, ms);
  ctx.closeToast = () => { clearTimeout(toastTimer); ctx.toast = null; draw(); };
  draw();
}

ctx.say = say;

const count = (n, one, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : null);
function summary(results) {
  const of = (type) => results.filter((r) => r.type === type).length;
  const bits = [count(of('item'), 'plan'), count(of('goal'), 'goal'), count(of('note'), 'note'), count(of('log'), 'log')].filter(Boolean);
  return `Added ${bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits.at(-1)}` : bits[0]}`;
}

// ---------- messages from the main process ----------

const on = {
  state(state) {
    ctx.state = state;
    finished = -1;
  },
  live(live) {
    ctx.live = live;
    if (live.voice.status === 'ready') localStorage.setItem('voice-ready', '1');
  },
  world(world) { ctx.world = world; resize(); },
  words(w) { ctx.words = w; },
  level({ level }) { sky.level({ at: performance.timeOrigin + performance.now(), level }); },
  dump({ text, results, arrivals = [] }) {
    if (!results.length) { if (role === 'main') { clearDump(); say('Nothing to add there. Try “dentist Tuesday at 4pm”.'); } return; }
    arrivals.forEach((a) => ctx.incoming.add(a.id));
    // If a bird has nowhere to land on screen, show its plan anyway.
    later(() => arrivals.forEach((a) => ctx.incoming.delete(a.id)), 3600 + arrivals.length * 430);
    if (role !== 'main') return;
    ctx.dump = { text, results, arrivals };
    ctx.lifted = new Set();
    clearTimeout(dumpTimer);
    dumpTimer = setTimeout(() => { clearDump(); }, 3400 + arrivals.length * 430);
    setTimeout(() => say(summary(results), true, 9000), 1200 + arrivals.length * 430);
  },
  /** Something changed in one conversation. */
  thread({ thread, list, doing }) {
    ctx.chats = { ...ctx.chats, [thread]: list };
    ctx.doing = { ...ctx.doing, [thread]: doing ?? undefined };
  },
  chat(chat) {
    ctx.chat = chat;
    clearTimeout(dumpTimer);
    // Long enough to read twice. Talking again or Escape clears it sooner.
    if (chat?.answer) dumpTimer = setTimeout(clearDump, 9000 + chat.answer.length * 90);
  },
  find(what) { answer(what); return false; },
  // The connector wants a card on show, and maybe where it is, to take its picture.
  async ask({ ticket, show, today }) {
    if (today && ctx.live.view !== 'today') { send('view', 'today'); await wait(1300); }
    const moved = show ? showCard(show) : false;
    if (!today) { send('answer', { ticket, value: true }); return; }
    await wait(moved ? 1300 : 700);
    const r = document.querySelector(`[data-card="${CSS.escape(show)}"]`)?.getBoundingClientRect();
    send('answer', { ticket, value: r ? { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) } : null });
  },
  flights(list) {
    const now = performance.timeOrigin + performance.now();
    const s = orbAt(ctx.world, ctx.live, now);
    const seg = new Map((ctx.dump?.arrivals ?? []).map((a) => [a.id, a.seg]));
    flights.add(list.map((f) => ({ ...f, seg: seg.get(f.id), from: f.from ?? { x: s.x, y: s.y } })));
  },
  toast({ text, undo, thread }) { if (role === 'main') say(text, undo, thread ? 12000 : 6000, thread ?? null); },
  drag(d) {
    const o = window.paneOrigin();
    const x = d.x - o.x;
    const y = d.y - o.y;
    const over = dropAt(x, y);
    if (d.phase === 'end' || d.phase === 'cancel') {
      ghost.hidden = true;
      delete root.dataset.dragging;
      if (d.phase === 'end' && over) { ctx.act({ type: 'item/move', id: d.id, from: d.from, date: over.date, time: over.time }); sound.land(); }
      return false;
    }
    root.dataset.dragging = 'yes';
    ghost.hidden = false;
    ghost.style.transform = `translate(${x}px, ${y}px)`;
    ghost.style.setProperty('--c', COLOURS[d.area]);
    ghost.firstChild.textContent = d.title;
    ghost.lastChild.textContent = over?.label ?? '';
    return false;
  },
};

const ghost = document.createElement('div');
ghost.className = 'ghost';
ghost.hidden = true;
ghost.append(document.createElement('b'), document.createElement('span'));
document.body.append(ghost);

window.dayflock.on((channel, data) => {
  if (!Object.hasOwn(on, channel)) return;
  if (on[channel](data) !== false && channel !== 'level') draw();
});

// ---------- keys ----------

addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, select, textarea');
  if (e.key === 'Escape') { document.activeElement?.blur(); if (ctx.chat?.answer) clearDump(); return; }
  // Enter while talking stops listening and sends it all, words and pictures together.
  if (e.key === 'Enter' && role === 'main' && voice?.running) { e.preventDefault(); stopTalking(); return; }
  if (typing || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
  const views = { 1: 'today', 2: 'week', 3: 'year', 4: 'notes', 5: 'projects', 6: 'chat' };
  if (e.key === ' ') { e.preventDefault(); if (role === 'main') ctx.talk(); else send('space'); } else if (views[e.key]) send('view', views[e.key]);
  else if (e.key === '/' && role === 'main') { e.preventDefault(); if (ctx.live.view !== 'chat' && !(ctx.live.view === 'projects' && ctx.live.project)) send('view', 'today'); setTimeout(() => ctx.focusBox.current?.(), 60); } else if (e.key === 't') {
    ctx.act({ type: 'settings', change: { sky: nextSky(ctx.state.settings.sky) } });
  } else if (e.key === 'm') ctx.act({ type: 'settings', change: { sound: !ctx.state.settings.sound } });
});
on.space = () => { if (role === 'main') ctx.talk(); };

addEventListener('resize', resize);
setInterval(draw, 20000);
resize();
