// What each connector tool does to the planner. Runs inside the app when it is open, and on the saved file when it is not.
import { AREAS, happensOn, isDone, itemsOn, logFor, newId, reduce } from '../shared/state.mjs';
import { BUILTIN, allTrackers, cardsOf, isBuiltin, valueOn, valuesOf } from '../shared/widgets.mjs';
import { addDays } from '../shared/dates.mjs';
import { guessArea } from '../shared/parse.mjs';

const fail = (message) => { throw new Error(message); };
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const list = (items) => [...items].map((i) => `"${i}"`).join(', ');
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

const find = (all, id, what) => all.find((x) => x.id === id) ?? fail(`There is no ${what} with the id "${id}". Call get_planner to see the ids.`);

/** Finds a tracker by id or by name, so "Weight" works as well as "weight". */
const trackerFor = (state, said) => {
  const all = allTrackers(state);
  const key = said.toLowerCase();
  return all.find((t) => t.id === key) ?? all.find((t) => t.name.toLowerCase() === key || t.id === slug(said));
};

const ours = (item) => { if (item.from) fail(`"${item.title}" comes from ${item.from === 'google' ? 'Google Calendar' : 'Microsoft To Do'}. It can only be changed or removed there. It can be finished here.`); };

const planOut = (state, day) => (i) => defined({ id: i.id, title: i.title, date: day ?? i.date, time: i.time ?? undefined, minutes: i.mins ?? undefined, repeat: i.repeat ?? undefined, area: i.area, project: i.project, from: { google: 'Google Calendar', todo: 'Microsoft To Do' }[i.from], done: day ? isDone(i, day) : undefined });

const recent = (values, from) => Object.fromEntries(Object.entries(values).filter(([d]) => d >= from).sort());

function cardOut(state, card) {
  if (card.kind === 'coded') return { id: card.id, kind: 'coded', name: card.name, size: card.size };
  return { id: card.id, kind: card.kind, name: card.name, ...(card.look && { look: card.look }), size: card.size };
}

/** Each returns { state, text or data, say (for the person), arrivals (things that birds fly to) }. */
const TOOLS = {
  get_planner(state, { day, days = 7 }, { today }) {
    const first = day ?? today;
    const from = addDays(today, -(days - 1));
    const onShow = cardsOf(state);
    const hidden = [...BUILTIN, ...state.trackers, ...state.coded].filter((c) => !state.deck.includes(c.id)).map((c) => c.id);
    return { data: {
      today,
      ...(state.example && { example: 'The plans, goals, notes and built-in numbers are a made-up example day. Offer to call start_empty before adding real things.' }),
      plans: Object.fromEntries(Array.from({ length: days }, (_, i) => addDays(first, i)).map((d) => [d, itemsOn(state, d).map(planOut(state, d))]).filter(([, l]) => l.length)),
      goals: state.goals, notes: state.notes,
      projects: state.projects.map(({ id, name, note, folder, tasks, files }) => ({ id, name, note: note.slice(0, 1500), folder: folder ?? undefined, tasks, files: files.map((f) => f.path) })),
      trackers: allTrackers(state).map((t) => ({ ...t, today: valueOn(state, t, today), recent: recent(valuesOf(state, t.id), from) })),
      supplements: { names: state.supplements, taken_today: Object.keys(logFor(state, today).supplements).filter((n) => logFor(state, today).supplements[n]) },
      life_areas: state.areas,
      widgets: { on_show: onShow.map((c) => cardOut(state, c)), hidden },
      settings: { wallpaper: state.settings.sky, sound: state.settings.sound },
    } };
  },

  add_plans(state, { plans }, { today }) {
    const arrivals = [];
    let next = state;
    for (const p of plans) {
      const id = newId();
      const item = { id, title: p.title, date: p.date ?? today, time: p.time ?? null, mins: p.minutes ?? null, repeat: p.repeat ?? null, area: p.area ?? guessArea(p.title), project: p.project && find(state.projects, p.project, 'project').id };
      next = reduce(next, { type: 'item/add', item });
      arrivals.push({ id, area: item.area, perches: [`item:${id}:${item.date}`, `day:${item.date}`, 'later', 'ground'] });
    }
    return { state: next, arrivals, data: { added: next.items.slice(-plans.length).map(planOut(next)) }, say: plans.length === 1 ? `added “${plans[0].title}”` : `added ${plans.length} plans` };
  },

  change_plan(state, { id, on, title, date, time, minutes, repeat, area, project }) {
    const item = find(state.items, id, 'plan');
    ours(item);
    if (project) find(state.projects, project, 'project');
    let next = state;
    if (on && item.repeat) {
      if (!happensOn(item, on)) fail(`"${item.title}" does not happen on ${on}.`);
      // One day of a repeating plan leaves the series and becomes a plan of its own.
      next = reduce(next, { type: 'item/edit', id, change: { skip: [...(item.skip ?? []), on] } });
      id = newId();
      next = reduce(next, { type: 'item/add', item: { ...item, id, date: on, repeat: null, done: {}, skip: undefined } });
    }
    next = reduce(next, { type: 'item/edit', id, change: defined({ title, date, time, mins: minutes, area, project, repeat: on ? undefined : repeat }) });
    const now = find(next.items, id, 'plan');
    return { state: next, data: { plan: planOut(next)(now) }, say: `changed “${now.title}”`,
      arrivals: [{ id: now.id, area: now.area, perches: [`item:${now.id}:${now.date}`, `day:${now.date}`, 'later'] }] };
  },

  finish_plan(state, { id, day, done = true }, { today }) {
    const item = find(state.items, id, 'plan');
    const when = day ?? (item.repeat ? today : item.date);
    if (!happensOn(item, when)) fail(`"${item.title}" does not happen on ${when}.`);
    if (isDone(item, when) === done) return { state, text: `"${item.title}" was already ${done ? 'done' : 'not done'} on ${when}.` };
    return { state: reduce(state, { type: 'item/toggle', id, day: when }), text: `"${item.title}" on ${when} is ${done ? 'done' : 'not done'}.`, say: `${done ? 'finished' : 'reopened'} “${item.title}”` };
  },

  save_goal(state, { id, title, area, done }) {
    if (id) {
      const goal = { ...find(state.goals, id, 'goal'), ...defined({ title, area, done }) };
      return { state: { ...state, goals: state.goals.map((g) => (g.id === id ? goal : g)) }, data: { goal }, say: done ? `reached “${goal.title}”` : `changed the goal “${goal.title}”` };
    }
    if (!title) fail('A new goal needs a title.');
    const goal = { id: newId(), title, area: area ?? guessArea(title), done: done ?? false };
    return { state: reduce(state, { type: 'goal/add', goal }), data: { goal }, say: `added the goal “${title}”`, arrivals: [{ id: goal.id, area: goal.area, perches: [`goal:${goal.id}`, 'tab:year'] }] };
  },

  add_note(state, { text }, { today }) {
    const note = { id: newId(), text, day: today };
    return { state: reduce(state, { type: 'note/add', note }), data: { note }, say: 'added a note', arrivals: [{ id: note.id, area: 'mind', perches: [`note:${note.id}`, 'tab:notes'] }] };
  },

  save_project(state, { id, name, note, add_tasks = [], finish_tasks = [], reopen_tasks = [], remove_tasks = [] }) {
    const known = id ? find(state.projects, id, 'project') : state.projects.find((p) => p.name.toLowerCase() === name?.toLowerCase());
    if (!known && !name) fail('A new project needs a name.');
    if (!known && state.projects.length >= 60) fail('That is too many projects. Remove one first.');
    for (const t of [...finish_tasks, ...reopen_tasks, ...remove_tasks]) find(known?.tasks ?? [], t, 'task');
    const tasks = [...(known?.tasks ?? []), ...add_tasks.map((text) => ({ id: newId(), text, done: false }))]
      .filter((t) => !remove_tasks.includes(t.id)).map((t) => (finish_tasks.includes(t.id) ? { ...t, done: true } : reopen_tasks.includes(t.id) ? { ...t, done: false } : t));
    const key = known?.id ?? newId();
    const next = reduce(state, { type: 'project/save', project: defined({ id: key, name, note, tasks }) });
    const project = find(next.projects, key, 'project');
    return { state: next, data: { project: { id: key, name: project.name, note: project.note, tasks: project.tasks } }, say: known ? `updated “${project.name}”` : `made the project “${project.name}”` };
  },

  log(state, { entries }, { today }) {
    let next = state;
    const out = [];
    const arrivals = [];
    for (const { tracker, value, day = today, how } of entries) {
      const pill = state.supplements.find((s) => s.toLowerCase() === tracker.toLowerCase());
      const t = trackerFor(state, tracker);
      if (!t && !pill) fail(`Nothing is called "${tracker}". Trackers: ${list(allTrackers(state).map((x) => x.id))}. Supplements: ${list(state.supplements)}. Use save_tracker to make a new one. Nothing was logged.`);
      if (day > today) fail(`${day} is in the future. Nothing was logged.`);
      if (pill && !t) {
        next = reduce(next, { type: 'log', day, entry: { kind: 'supplement', names: [pill], value: value !== 0 } });
        out.push({ supplement: pill, day, taken: value !== 0 });
        arrivals.push({ id: newId(), area: 'body', perches: ['log:supplement'] });
        continue;
      }
      next = reduce(next, { type: 'track', id: t.id, day, value, how });
      out.push(defined({ tracker: t.id, day, now: valueOn(next, t, day), unit: t.unit || undefined, goal: t.goal ?? undefined }));
      if (day === today) arrivals.push({ id: newId(), area: { water: 'growth', sleep: 'mind', pages: 'work' }[t.id] ?? 'body', perches: [isBuiltin(t.id) ? `log:${t.id}` : `tracker:${t.id}`] });
    }
    const names = out.map((o) => (o.supplement ? o.supplement : (allTrackers(next).find((t) => t.id === o.tracker).name.toLowerCase())));
    return { state: next, data: { logged: out }, arrivals, say: `logged ${[...new Set(names)].slice(0, 3).join(', ')}` };
  },

  save_tracker(state, { id, clear_day, ...rest }) {
    const known = state.trackers.find((t) => t.id === (id ?? slug(rest.name ?? '')));
    const key = known?.id ?? id ?? slug(rest.name ?? '');
    if (!key) fail('A new tracker needs a name.');
    if (isBuiltin(key)) fail(`${key} is built in. Use change_settings for its goal, or pick another name.`);
    if (state.coded.some((c) => c.id === key)) fail(`A widget already uses the id "${key}".`);
    if (!known && !rest.name) fail('A new tracker needs a name.');
    if (!known && state.trackers.length >= 60) fail('That is too many trackers. Remove one first.');
    const tracker = { unit: '', goal: null, start: null, step: 1, keeps: 'total', look: 'bars', size: 'medium', colour: null, words: [], ...known, ...defined(rest), id: key };
    if (tracker.look === 'habit') Object.assign(tracker, { keeps: 'total', goal: 1, step: 1, unit: '' });
    let next = reduce(state, { type: 'tracker/save', tracker });
    if (clear_day) next = reduce(next, { type: 'track/clear', id: key, day: clear_day });
    return { state: next, data: { tracker }, say: `${known ? 'changed' : 'added'} the “${tracker.name}” card`, show: key };
  },

  save_widget(state, { id, name, html, size, full, saved }) {
    const known = state.coded.find((c) => c.id === (id ?? slug(name ?? '')));
    const key = known?.id ?? id ?? slug(name ?? '');
    if (!known && (!name || !html)) fail('A new widget needs a name and html.');
    if (isBuiltin(key) || state.trackers.some((t) => t.id === key)) fail(`The id "${key}" is taken by a tracker. Pick another, such as "${key}-card".`);
    if (!known && state.coded.length >= 40) fail('That is too many widgets. Remove one first.');
    const widget = { size: 'medium', full: false, saved: null, ...known, ...defined({ name, html, size, full, saved }), id: key, version: (known?.version ?? 0) + 1 };
    return { state: reduce(state, { type: 'coded/save', widget }), data: { id: key, size: widget.size, version: widget.version }, say: `${known ? 'changed' : 'made'} the “${widget.name}” card`, show: key };
  },

  get_widget(state, { id }, { problems }) {
    const widget = state.coded.find((c) => c.id === id);
    if (widget) return { data: { ...widget, problems: problems?.(id) ?? [] } };
    return { data: state.trackers.find((t) => t.id === id) ?? BUILTIN.find((b) => b.id === id) ?? fail(`There is no widget "${id}".`) };
  },

  arrange_widgets(state, { ids }) {
    const known = new Set([...BUILTIN, ...state.trackers, ...state.coded].map((c) => c.id));
    const wrong = ids.filter((id) => !known.has(id));
    if (wrong.length) fail(`There is no widget ${list(wrong)}. There are: ${list(known)}.`);
    const next = reduce(state, { type: 'deck', ids });
    return { state: next, data: { on_show: next.deck, hidden: [...known].filter((id) => !next.deck.includes(id)) }, say: 'rearranged your cards', show: ids[0] };
  },

  remove(state, { what, id, on }) {
    if (what === 'plan') ours(find(state.items, id, 'plan'));
    if (what === 'plan' && on) {
      const item = find(state.items, id, 'plan');
      if (!happensOn(item, on)) fail(`"${item.title}" does not happen on ${on}.`);
      if (item.repeat) return { state: reduce(state, { type: 'item/edit', id, change: { skip: [...(item.skip ?? []), on] } }), text: `"${item.title}" is off on ${on}. The other days stay.`, say: `cancelled “${item.title}” for one day` };
    }
    if (what === 'widget') {
      const card = [...BUILTIN, ...state.trackers, ...state.coded].find((c) => c.id === id) ?? fail(`There is no widget "${id}".`);
      return { state: reduce(state, { type: 'widget/remove', id }), say: `removed the “${card.name}” card`,
        text: isBuiltin(id) ? `${card.name} is hidden. arrange_widgets can bring it back.` : `${card.name} and everything it kept are gone. undo can bring it back.` };
    }
    const thing = find(state[{ plan: 'items', goal: 'goals', note: 'notes', project: 'projects' }[what]], id, what);
    return { state: reduce(state, { type: `${what === 'plan' ? 'item' : what}/remove`, id }), text: `Removed the ${what} "${thing.title ?? thing.text ?? thing.name}".`, say: `removed “${(thing.title ?? thing.text ?? thing.name).slice(0, 40)}”` };
  },

  change_settings(state, { goals, supplements, life_areas, wallpaper, sound }) {
    let next = state;
    if (goals) next = reduce(next, { type: 'targets', change: goals });
    if (supplements) next = reduce(next, { type: 'supplements', names: [...new Set(supplements)] });
    for (const [area, score] of Object.entries(life_areas ?? {})) if (AREAS.some((a) => a.id === area)) next = reduce(next, { type: 'area/set', area, score });
    const change = defined({ sky: wallpaper, sound });
    if (Object.keys(change).length) next = reduce(next, { type: 'settings', change });
    return { state: next, data: { goals: next.targets, supplements: next.supplements, life_areas: next.areas, wallpaper: next.settings.sky, sound: next.settings.sound }, say: 'changed your settings' };
  },

  start_empty(state) {
    if (!state.example) fail('This is the person’s real planner, not the example day, so it was left alone.');
    return { state: reduce(state, { type: 'fresh' }), text: 'The example day is gone. What the person added themselves was kept.', say: 'cleared the example day' };
  },
};

export function runTool(name, args, state, env) {
  if (!Object.hasOwn(TOOLS, name)) fail(`Unknown tool "${name}".`);
  return { state, ...TOOLS[name](state, args ?? {}, env) };
}
