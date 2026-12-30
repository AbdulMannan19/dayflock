// The row of glass cards at the bottom of the main screen, and the numbers they show.
// A card is built in, a tracker (a number per day, drawn by Dayflock) or coded (its own HTML, usually written by an AI).
import { addDays } from './dates.mjs';

export const BUILTIN = [
  { id: 'water', name: 'Water', unit: 'glasses', keeps: 'total', size: 'small' },
  { id: 'sleep', name: 'Sleep', unit: 'hours', keeps: 'latest', size: 'medium' },
  { id: 'supplements', name: 'Supplements', size: 'medium' },
  { id: 'pages', name: 'Reading', unit: 'pages', keeps: 'total', size: 'medium' },
  { id: 'steps', name: 'Steps', unit: 'steps', keeps: 'total', size: 'large' },
  { id: 'hub', name: 'Projects', size: 'wide' },
];
/** The cards a new planner starts with. */
export const DECK = ['water', 'sleep', 'supplements', 'pages', 'steps'];
export const LOOKS = ['line', 'bars', 'ring', 'habit'];
export const SIZES = { small: 0.82, medium: 1.08, large: 1.3, wide: 2.2 };
const PAGE = 5.45;

export const isBuiltin = (id) => BUILTIN.some((b) => b.id === id);

/** The cards on show, in order, each with everything needed to draw it. */
export const cardsOf = (state) => state.deck.flatMap((id) => {
  const builtin = BUILTIN.find((b) => b.id === id);
  if (builtin) return [{ kind: 'builtin', ...builtin }];
  const tracker = state.trackers.find((t) => t.id === id);
  if (tracker) return [{ kind: 'tracker', ...tracker }];
  const coded = state.coded.find((c) => c.id === id);
  return coded ? [{ kind: 'coded', ...coded }] : [];
});

/** Splits the cards into pages that fit side by side. */
export function pagesOf(state) {
  const pages = [];
  let room = 0;
  for (const card of cardsOf(state)) {
    const width = SIZES[card.size] ?? SIZES.medium;
    if (!pages.length || width > room + 0.001) { pages.push([]); room = PAGE; }
    pages.at(-1).push(card);
    room -= width;
  }
  return pages;
}

export const pageWith = (state, id) => pagesOf(state).findIndex((page) => page.some((c) => c.id === id));

/** Column widths for one page. A page that is mostly empty keeps its cards a sensible size. */
export const columnsOf = (page) => {
  const widths = page.map((c) => SIZES[c.size] ?? SIZES.medium);
  const spare = PAGE - widths.reduce((a, b) => a + b, 0);
  return [...widths, ...(spare > 1.6 ? [spare] : [])].map((w) => `minmax(0, ${w.toFixed(2)}fr)`).join(' ');
};

const LOGGED = ['water', 'sleep', 'pages', 'steps'];

/** One tracker's values by day, whether it is built in or added later. */
export const valuesOf = (state, id) => (LOGGED.includes(id)
  ? Object.fromEntries(Object.entries(state.logs).filter(([, l]) => l[id]).map(([day, l]) => [day, l[id]]))
  : state.entries[id] ?? {});

/** The value on a day. Things that keep their latest value, such as weight, carry it forward. */
export function valueOn(state, tracker, day) {
  const values = valuesOf(state, tracker.id);
  if (day in values) return values[day];
  if (tracker.keeps !== 'latest' || isBuiltin(tracker.id)) return tracker.keeps === 'latest' ? null : 0;
  const last = Object.keys(values).filter((d) => d < day).sort().at(-1);
  return last ? values[last] : null;
}

/** Every tracker in one shape. This is what the connector reports and what coded widgets receive. */
export const allTrackers = (state) => [
  ...BUILTIN.filter((b) => b.keeps).map(({ size, ...b }) => ({ ...b, goal: state.targets[b.id] })),
  ...state.trackers,
];

/** What a coded widget may see. Notes stay out of it. */
export function widgetData(state, card, today) {
  const from = addDays(today, -400);
  const soon = addDays(today, 14);
  return {
    today,
    trackers: Object.fromEntries(allTrackers(state).map((t) => [t.id, {
      name: t.name, unit: t.unit ?? '', goal: t.goal ?? null, start: t.start ?? null, keeps: t.keeps,
      now: valueOn(state, t, today),
      days: Object.fromEntries(Object.entries(valuesOf(state, t.id)).filter(([d]) => d >= from)),
    }])),
    supplements: { names: state.supplements, taken: state.logs[today]?.supplements ?? {} },
    goals: state.goals.map(({ title, area, done }) => ({ title, area, done })),
    plans: state.items.filter((i) => i.repeat || (i.date >= today && i.date <= soon))
      .map(({ title, date, time, mins, repeat, area, done }) => ({ title, date, time, mins, repeat, area, done: Object.keys(done ?? {}) })),
    saved: card.saved ?? null,
  };
}
