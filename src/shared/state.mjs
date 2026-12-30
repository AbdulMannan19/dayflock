// All planner data lives in one plain object. Every change goes through reduce().
import { addDays, daysBetween, iso, weekday, weekOf, toMinutes } from './dates.mjs';
import { DECK, isBuiltin, valueOn } from './widgets.mjs';

export const AREAS = [
  { id: 'body', name: 'Body' }, { id: 'mind', name: 'Mind' }, { id: 'growth', name: 'Growth' },
  { id: 'work', name: 'Work' }, { id: 'money', name: 'Money' }, { id: 'home', name: 'Home' },
  { id: 'people', name: 'People' }, { id: 'fun', name: 'Fun' },
];

export const VIEWS = ['today', 'week', 'year', 'notes', 'projects', 'chat'];

let counter = 0;
export const newId = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

const EMPTY_LOG = { water: 0, sleep: 0, pages: 0, steps: 0, supplements: {} };

export const emptyState = () => ({
  version: 1,
  example: false,
  // ai: who you talk to. claude (your Claude Code) or off (built-in rules).
  settings: { sky: 'fjord', sound: true, third: false, screens: 'auto', ai: 'off', model: 'opus' },
  targets: { water: 8, sleep: 8, pages: 20, steps: 8000 },
  supplements: ['Vitamin D', 'Magnesium', 'Omega 3'],
  items: [],
  goals: [],
  notes: [],
  projects: [], // { id, name, note, folder, files: [{ path, name }], tasks: [{ id, text, done }], session }
  areas: Object.fromEntries(AREAS.map((a) => [a.id, 5])),
  logs: {},
  trackers: [], // things you added yourself: { id, name, unit, goal, start, step, keeps, look, size, colour, words }
  entries: {}, // { [tracker]: { [day]: number } }
  coded: [], // widgets with their own code: { id, name, size, full, html, saved, version }
  deck: DECK, // which cards are on show, in order
});

export const logFor = (state, day) => ({ ...EMPTY_LOG, ...(state.logs[day] ?? {}) });

export const happensOn = (item, day) => {
  if (item.skip?.includes(day)) return false;
  if (item.date === day) return true;
  if (!item.repeat || day < item.date) return false;
  if (item.repeat === 'daily') return true;
  if (item.repeat === 'weekdays') return ![0, 6].includes(weekday(day));
  return daysBetween(item.date, day) % 7 === 0;
};

export const isDone = (item, day) => Boolean(item.done?.[day]);

/** Everything on a day: timed things in order, then the rest. */
export const itemsOn = (state, day) => state.items
  .filter((i) => happensOn(i, day))
  .sort((a, b) => (a.time ? toMinutes(a.time) : 1e4) - (b.time ? toMinutes(b.time) : 1e4));

export const finishedCount = (state) => state.items.reduce((n, i) => n + Object.keys(i.done ?? {}).length, 0)
  + state.goals.filter((g) => g.done).length;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const patch = (list, id, fn) => list.map((x) => (x.id === id ? fn(x) : x));

const withLog = (state, day, change) => ({ ...state, logs: { ...state.logs, [day]: { ...logFor(state, day), ...change } } });

const matchSupplement = (state, said) => {
  if (/^(supplements|vitamins)$/.test(said)) return state.supplements;
  const key = said.replace(/[^a-z0-9]/g, '').replace('three', '3').slice(0, 5);
  return state.supplements.filter((s) => s.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(key));
};

export function addLog(state, day, entry) {
  const log = logFor(state, day);
  switch (entry.kind) {
    case 'water': return withLog(state, day, { water: clamp(log.water + entry.amount, 0, 30) });
    case 'pages': return withLog(state, day, { pages: clamp(log.pages + entry.amount, 0, 2000) });
    case 'steps': return withLog(state, day, { steps: clamp(log.steps + entry.amount, 0, 100000) });
    case 'sleep': return withLog(state, day, { sleep: clamp(entry.amount, 0, 14) });
    case 'supplement': {
      const taken = { ...log.supplements };
      for (const name of entry.names ?? matchSupplement(state, entry.name)) taken[name] = entry.value ?? true;
      return withLog(state, day, { supplements: taken });
    }
    default: return state;
  }
}

const tidy = (n) => Math.round(clamp(n, -1e7, 1e7) * 1000) / 1000;

/** Adds to or sets one number on one day, for built-in trackers and your own. */
export function track(state, { id, day, value, how }) {
  if (['water', 'sleep', 'pages', 'steps'].includes(id)) {
    const amount = how === 'set' && id !== 'sleep' ? value - logFor(state, day)[id] : value;
    return addLog(state, day, { kind: id, amount: how === 'add' && id === 'sleep' ? logFor(state, day).sleep + value : amount });
  }
  const tracker = state.trackers.find((t) => t.id === id);
  if (!tracker) return state;
  const adding = (how ?? (tracker.keeps === 'latest' ? 'set' : 'add')) === 'add';
  const sum = tidy(adding ? (valueOn(state, tracker, day) ?? tracker.start ?? 0) + value : value);
  const next = tracker.look === 'habit' ? clamp(Math.round(sum), 0, 1) : sum;
  return { ...state, entries: { ...state.entries, [id]: { ...state.entries[id], [day]: next } } };
}

const put = (list, thing) => (list.some((x) => x.id === thing.id) ? patch(list, thing.id, (x) => ({ ...x, ...thing })) : [...list, thing]);
const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));
/** A new card goes first, where the person will see it. */
const shown = (state, id) => (state.deck.includes(id) ? state.deck : [id, ...state.deck]);

/** Your own trackers and widgets stay when the example day comes or goes. */
const own = (state) => ({ settings: state.settings, trackers: state.trackers, coded: state.coded, deck: state.deck, projects: state.projects });
const outside = (state) => state.items.filter((i) => i.from);

/** Plans that come from Google Calendar or Microsoft To Do are changed there, not here. */
export const isOutside = (state, id) => Boolean(state.items.find((i) => i.id === id)?.from);

const inProject = (state, action, fn) => ({ ...state, projects: patch(state.projects, action.id, fn) });

export function reduce(state, action) {
  if (['item/edit', 'item/move', 'item/remove'].includes(action.type) && isOutside(state, action.id)) return state;
  switch (action.type) {
    case 'item/add': return { ...state, items: [...state.items, { done: {}, ...action.item }] };
    case 'item/edit': return { ...state, items: patch(state.items, action.id, (i) => ({ ...i, ...action.change })) };
    case 'item/remove': return { ...state, items: state.items.filter((i) => i.id !== action.id) };
    case 'item/toggle':
      return { ...state, items: patch(state.items, action.id, (i) => {
        const done = { ...i.done };
        if (done[action.day]) delete done[action.day]; else done[action.day] = true;
        return { ...i, done };
      }) };
    // Dragging one day of a repeating plan moves that day only.
    case 'item/move': {
      const item = state.items.find((i) => i.id === action.id);
      if (!item) return state;
      const place = { date: action.date, time: action.time === undefined ? item.time : action.time };
      if (!item.repeat || action.from === action.date) {
        const change = item.repeat ? { time: place.time } : place;
        return { ...state, items: patch(state.items, item.id, (i) => ({ ...i, ...change })) };
      }
      const single = { ...item, ...place, id: action.newId ?? newId(), repeat: null, done: {}, skip: undefined };
      return { ...state, items: [
        ...patch(state.items, item.id, (i) => ({ ...i, skip: [...(i.skip ?? []), action.from] })), single] };
    }
    case 'goal/add': return { ...state, goals: [...state.goals, action.goal] };
    case 'goal/toggle': return { ...state, goals: patch(state.goals, action.id, (g) => ({ ...g, done: !g.done })) };
    case 'goal/remove': return { ...state, goals: state.goals.filter((g) => g.id !== action.id) };
    case 'note/add': return { ...state, notes: [action.note, ...state.notes] };
    case 'note/remove': return { ...state, notes: state.notes.filter((n) => n.id !== action.id) };
    case 'project/save': return { ...state, projects: put(state.projects, { note: '', folder: null, files: [], tasks: [], session: null, ...state.projects.find((p) => p.id === action.project.id), ...action.project }) };
    case 'project/remove': return { ...state, projects: state.projects.filter((p) => p.id !== action.id), items: state.items.map((i) => (i.project === action.id ? { ...i, project: undefined } : i)) };
    case 'project/task': return inProject(state, action, (p) => ({ ...p, tasks: [...p.tasks, { id: newId(), text: action.text, done: false }] }));
    case 'project/tick': return inProject(state, action, (p) => ({ ...p, tasks: patch(p.tasks, action.task, (t) => ({ ...t, done: !t.done })) }));
    case 'project/untask': return inProject(state, action, (p) => ({ ...p, tasks: p.tasks.filter((t) => t.id !== action.task) }));
    case 'project/file': return inProject(state, action, (p) => (p.files.some((f) => f.path === action.file.path) ? p : { ...p, files: [...p.files, action.file] }));
    case 'project/unfile': return inProject(state, action, (p) => ({ ...p, files: p.files.filter((f) => f.path !== action.path) }));
    // Everything from one outside source is replaced at once.
    case 'outside': return { ...state, items: [...state.items.filter((i) => i.from !== action.from), ...action.items] };
    case 'log': return addLog(state, action.day, action.entry);
    case 'area/set': return { ...state, areas: { ...state.areas, [action.area]: clamp(Math.round(action.score), 1, 10) } };
    case 'settings': return { ...state, settings: { ...state.settings, ...action.change } };
    case 'targets': return { ...state, targets: { ...state.targets, ...action.change } };
    case 'supplements': return { ...state, supplements: action.names };
    case 'track': return track(state, action);
    case 'track/clear': return { ...state, entries: { ...state.entries, [action.id]: without(state.entries[action.id] ?? {}, action.day) } };
    case 'tracker/save': return { ...state, trackers: put(state.trackers, action.tracker), deck: shown(state, action.tracker.id) };
    case 'coded/save': return { ...state, coded: put(state.coded, action.widget), deck: shown(state, action.widget.id) };
    case 'coded/keep': return { ...state, coded: patch(state.coded, action.id, (c) => ({ ...c, saved: action.saved })) };
    // Built-in cards can only be hidden. Your own are removed along with what they kept.
    case 'widget/remove': {
      const deck = state.deck.filter((id) => id !== action.id);
      if (isBuiltin(action.id)) return { ...state, deck };
      return { ...state, deck, trackers: state.trackers.filter((t) => t.id !== action.id),
        coded: state.coded.filter((c) => c.id !== action.id), entries: without(state.entries, action.id) };
    }
    case 'deck': return { ...state, deck: [...new Set(action.ids)] };
    case 'example': {
      const example = exampleState(action.day);
      return { ...example, ...own(state), items: [...example.items, ...outside(state)], entries: state.entries };
    }
    case 'fresh': {
      if (!state.example) return { ...emptyState(), ...own(state), items: outside(state) };
      // Only the made-up things go. What you added next to them stays, and so do numbers in your own trackers.
      const made = exampleState();
      const yours = (list, key) => state[list].filter((x) => !made[list].some((m) => m[key] === x[key]));
      return { ...emptyState(), ...own(state), items: state.items.filter((i) => i.from || !made.items.some((m) => m.title === i.title)),
        goals: yours('goals', 'title'), notes: yours('notes', 'text'), entries: state.entries };
    }
    default: return state;
  }
}

/** Adds everything from one brain dump and says where each thing belongs on screen. */
export function applyDump(state, results, today) {
  let next = state;
  const arrivals = [];
  results.forEach((r, seg) => {
    const id = newId();
    if (r.type === 'item') {
      const { type, source, ...rest } = r;
      next = reduce(next, { type: 'item/add', item: { id, ...rest } });
      arrivals.push({ id, seg, area: r.area, perches: [`item:${id}:${r.date}`, `day:${r.date}`, 'later', 'ground'] });
    } else if (r.type === 'goal') {
      next = reduce(next, { type: 'goal/add', goal: { id, title: r.title, area: r.area, done: false } });
      arrivals.push({ id, seg, area: r.area, perches: [`goal:${id}`, 'tab:year'] });
    } else if (r.type === 'note') {
      next = reduce(next, { type: 'note/add', note: { id, text: r.title, day: today } });
      arrivals.push({ id, seg, area: 'mind', perches: [`note:${id}`, 'tab:notes'] });
    } else if (r.kind === 'tracker') {
      next = track(next, { id: r.id, day: today, value: r.amount });
      arrivals.push({ id, seg, area: 'body', perches: [`tracker:${r.id}`, 'tab:today'] });
    } else {
      next = addLog(next, today, r);
      const area = { water: 'growth', sleep: 'mind', pages: 'work' }[r.kind] ?? 'body';
      arrivals.push({ id, seg, area, perches: [`log:${r.kind}`, 'tab:today'] });
    }
  });
  return { state: next, arrivals };
}

/** A week of made-up tracking, so the small charts have something to show. */
export function exampleLogs(today) {
  const past = [[7, 7.25, 22, 8600, 3], [6, 6.75, 14, 6100, 2], [8, 8, 31, 10400, 3], [5, 7.5, 18, 5200, 1], [7, 6.25, 9, 9100, 2], [8, 8.25, 26, 7300, 3]];
  const logs = { [today]: { water: 3, sleep: 6.5, pages: 12, steps: 4200, supplements: { 'Vitamin D': true } } };
  past.forEach(([water, sleep, pages, steps, n], i) => {
    logs[addDays(today, i - 6)] = { water, sleep, pages, steps, supplements: Object.fromEntries(emptyState().supplements.slice(0, n).map((s) => [s, true])) };
  });
  return logs;
}

export function exampleState(today = iso(new Date())) {
  const s = emptyState();
  const week = weekOf(today);
  const yesterday = addDays(today, -1);
  const add = (title, date, time, area, extra = {}) => s.items.push({ id: newId(), title, date, time, mins: null, repeat: null, area, done: {}, ...extra });

  add('Morning walk', week[0], '07:00', 'body', { mins: 30, repeat: 'daily', done: { [today]: true } });
  add('Team standup', week[0], '09:30', 'work', { mins: 15, repeat: 'weekdays', done: { [today]: true } });
  add('Edit the new reel', today, '11:00', 'fun', { mins: 90 });
  add('Lunch with Sam', today, '13:00', 'people', { mins: 60 });
  add('Gym', week[0], '18:00', 'body', { mins: 60, repeat: 'weekly' });
  add('Gym', week[2], '18:00', 'body', { mins: 60, repeat: 'weekly' });
  add('Gym', week[4], '18:00', 'body', { mins: 60, repeat: 'weekly' });
  add('Read before bed', week[0], '21:30', 'growth', { mins: 30, repeat: 'daily' });
  add('Pay the phone bill', today, null, 'money');
  add('Water the plants', today, null, 'home');
  add('Client review', week[1], '15:00', 'work', { mins: 60 });
  add('Physio', week[2], '10:30', 'body', { mins: 45 });
  add('Write the video script', week[3], '10:00', 'fun', { mins: 120 });
  add('Call the bank', week[3], '14:00', 'money', { mins: 30 });
  add('Big food shop', week[5], '11:00', 'home', { mins: 60 });
  add('Family dinner', week[6], '19:00', 'people', { mins: 120 });

  const goals = [['Launch my own app', 'work'], ['Run a 10K', 'body'], ['Read 24 books', 'growth'],
    ['Save for a house', 'money'], ['Call my parents every week', 'people'], ['Post 100 reels', 'fun']];
  s.goals = goals.map(([title, area], i) => ({ id: newId(), title, area, done: i === 5 }));
  s.notes = [
    { id: newId(), text: 'Reel idea: the planner that plans itself', day: today },
    { id: newId(), text: 'The blue mug is still at the office', day: yesterday },
    { id: newId(), text: 'Ask Sam about the camera lens', day: yesterday },
  ];
  s.areas = { body: 7, mind: 6, growth: 8, work: 9, money: 5, home: 6, people: 7, fun: 8 };
  s.logs = exampleLogs(today);
  s.example = true;
  return s;
}
