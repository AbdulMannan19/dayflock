// The project hub: every project as a card, and inside each one its tasks, plans, notes, files and a chat.
import { html, useEffect, useState, Icon, Ring, COLOURS } from './ui.js';
import { Chat } from './chat.js';
import { happensOn, isDone, newId } from '../shared/state.mjs';
import { addDays, fromIso, niceTime, MONTH_NAMES } from '../shared/dates.mjs';
import * as sound from './sound.js';

const { ask, send } = window.dayflock;
const open = (id) => send('project', id);

/** Plans linked to a project, or that say its name, for the next month. */
function plansOf(state, project, today) {
  const name = project.name.toLowerCase();
  const mine = state.items.filter((i) => i.project === project.id || (name.length > 2 && i.title.toLowerCase().includes(name)));
  const out = [];
  for (let k = 0; k < 31 && out.length < 12; k++) { const day = addDays(today, k); for (const i of mine) if (happensOn(i, day)) out.push({ ...i, day, off: isDone(i, day) }); }
  return out;
}
const dayName = (day, today) => (day === today ? 'Today' : day === addDays(today, 1) ? 'Tomorrow' : `${fromIso(day).getDate()} ${MONTH_NAMES[fromIso(day).getMonth()].slice(0, 3)}`);

/** One line to type in. */
function Add({ label, onAdd }) {
  const [text, setText] = useState('');
  const go = (e) => { e.preventDefault(); if (text.trim()) { onAdd(text.trim()); setText(''); } };
  return html`<form class="add-line" onSubmit=${go}><input value=${text} onInput=${(e) => setText(e.target.value)} placeholder=${label} aria-label=${label} /><button aria-label="Add"><${Icon} name="plus" /></button></form>`;
}

/** The tile after the last project: a plus, which turns into a name box when pressed. */
function NewProject({ onMake }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const done = () => { setNaming(false); setName(''); };
  const go = (e) => { e.preventDefault(); if (name.trim()) { onMake(name.trim()); done(); } };
  if (!naming) return html`<button class="project project-new" onClick=${() => setNaming(true)} aria-label="New project"><${Icon} name="plus" /></button>`;
  return html`<form class="project project-new is-naming" onSubmit=${go}>
    <input autofocus value=${name} placeholder="Name the project" aria-label="Project name" onInput=${(e) => setName(e.target.value)}
      onKeyDown=${(e) => e.key === 'Escape' && (e.stopPropagation(), done())} onBlur=${() => !name.trim() && done()} ref=${(el) => el && !el.dataset.on && (el.dataset.on = 1, el.focus())} />
    <span class="hint">Press Enter to make it</span></form>`;
}

function All({ ctx }) {
  const { state } = ctx;
  const make = (name) => { const id = newId(); ctx.act({ type: 'project/save', project: { id, name } }); open(id); };
  return html`<div class="page projects"><header class="projects-head"><h1>Projects</h1></header>
    <div class="projects-list">${state.projects.map((p) => {
    const done = p.tasks.filter((t) => t.done).length;
    const now = ctx.doing[p.id];
    const last = (ctx.chats[p.id] ?? []).at(-1);
    const next = p.tasks.filter((t) => !t.done);
    return html`<button class="project" key=${p.id} onClick=${() => open(p.id)}>
        <span class="project-top"><b>${p.name}</b>${p.tasks.length > 0 && html`<${Ring} part=${done / p.tasks.length}><b>${done}</b><span>of ${p.tasks.length}</span><//>`}</span>
        <span class="project-next">${next.slice(0, 3).map((t) => html`<span>${t.text}</span>`)}${!next.length && html`<span class="hint">${p.tasks.length ? 'Everything is done' : 'No tasks yet'}</span>`}</span>
        <span class=${`project-foot ${now?.asks?.length || ctx.live.news.includes(p.id) ? 'is-new' : ''}`}>${now?.asks?.length ? 'Needs your OK' : now ? now.step : ctx.live.news.includes(p.id) ? 'New answer' : last ? last.text.replace(/[*`#]/g, '') : p.folder ?? ''}</span></button>`;
  })}
    <${NewProject} onMake=${make} />
    ${!state.projects.length && html`<p class="hint big-hint">Name something you’re working on. Its tasks, notes, files and plans will live together here, and your AI can work on it with you.</p>`}</div></div>`;
}

function One({ ctx, project }) {
  const { state, today } = ctx;
  const act = (type, more) => ctx.act({ type, id: project.id, ...more });
  const [note, setNote] = useState(project.note);
  const [typing, setTyping] = useState(false);
  const [recent, setRecent] = useState([]);
  const [sure, setSure] = useState(false);
  const working = Boolean(ctx.doing[project.id]);
  useEffect(() => { if (!typing) setNote(project.note); }, [project.note, typing]);
  useEffect(() => { let on = true; ask('recent', project.id).then((list) => on && setRecent(list), () => {}); return () => { on = false; }; }, [project.id, project.folder, working]);
  const plans = plansOf(state, project, today);
  const pin = async (e) => { for (const f of e.target.files) act('project/file', { file: { path: window.dayflock.pathOf(f), name: f.name } }); e.target.value = ''; };
  const pinned = new Set(project.files.map((f) => f.path));
  const tasks = [...project.tasks].sort((a, b) => a.done - b.done);
  return html`<div class="page project-page">
    <header class="project-head"><button class="round" onClick=${() => open(null)} aria-label="All projects"><${Icon} name="back" /></button><h1>${project.name}</h1>
      <button class="chip" title=${project.folder ?? ''} onClick=${() => ask('folder', project.id).catch((err) => ctx.say(err.message))}><${Icon} name="folder" /><span>${project.folder ? project.folder.split(/[\\/]/).filter(Boolean).at(-1) : 'Choose its folder'}</span></button>
      ${sure ? html`<button class="chip is-sure" onClick=${() => act('project/remove')}>Yes, remove it</button><button class="plain" onClick=${() => setSure(false)}>Keep it</button>` : html`<button class="plain" onClick=${() => setSure(true)}>Remove</button>`}</header>
    <section class="card" data-glass="pane"><header><h2>Tasks</h2><span class="tab">${project.tasks.filter((t) => !t.done).length} open</span></header>
      <ul class="tasks">${tasks.map((t) => html`<li key=${t.id} class=${t.done ? 'is-done' : ''}><button class="tick-box" style="--c:var(--accent)" aria-pressed=${t.done} aria-label=${`Done: ${t.text}`} onClick=${() => { sound.tap(); act('project/tick', { task: t.id }); }}>${t.done && html`<${Icon} name="check" />`}</button><span>${t.text}</span>
        <button class="goal-x" onClick=${() => act('project/untask', { task: t.id })} aria-label=${`Delete ${t.text}`}><${Icon} name="close" /></button></li>`)}
        ${!tasks.length && html`<li class="hint">Nothing to do yet.</li>`}</ul>
      <${Add} label="Add a task" onAdd=${(text) => act('project/task', { text })} /></section>
    <section class="card" data-glass="pane"><header><h2>Notes</h2></header>
      <textarea class="project-note" value=${note} placeholder="Ideas, links, decisions" aria-label="Notes" onFocus=${() => setTyping(true)} onInput=${(e) => setNote(e.target.value)} onBlur=${() => { setTyping(false); if (note !== project.note) ctx.act({ type: 'project/save', project: { id: project.id, note } }); }}></textarea></section>
    <section class="card" data-glass="pane"><header><h2>Plans</h2></header>
      <ul class="project-plans">${plans.map((i) => html`<li key=${`${i.id}${i.day}`} class=${i.off ? 'is-done' : ''} style=${`--c:${COLOURS[i.area]}`}><i></i><span>${i.title}</span><em>${dayName(i.day, today)}${i.time ? `, ${niceTime(i.time)}` : ''}</em></li>`)}
        ${!plans.length && html`<li class="hint">Nothing dated in the next month. Say “work on ${project.name} Friday at 10”.</li>`}</ul></section>
    <section class="card" data-glass="pane"><header><h2>Files</h2><label class="tab is-button">Add<input type="file" multiple hidden onChange=${pin} /></label></header>
      <ul class="project-files">${project.files.map((f) => html`<li key=${f.path}><button title=${f.path} onClick=${() => send('reveal', f.path)}><${Icon} name="file" />${f.name}</button><button class="goal-x" onClick=${() => act('project/unfile', { path: f.path })} aria-label=${`Take off ${f.name}`}><${Icon} name="close" /></button></li>`)}
        ${recent.filter((f) => !pinned.has(f.path)).map((f) => html`<li key=${f.path} class="is-recent"><button title=${f.path} onClick=${() => send('reveal', f.path)}><${Icon} name=${f.folder ? 'folder' : 'file'} />${f.name}</button></li>`)}
        ${!project.files.length && !recent.length && html`<li class="hint">Choose the project’s folder, or add single files.</li>`}</ul></section>
    <${Chat} ctx=${ctx} thread=${project.id} hint="Tell Claude what to do here. It works in this project’s folder and asks you before it does anything your Claude settings don’t already allow.">
      <header><h2>Claude</h2>${(ctx.chats[project.id] ?? []).length > 0 && html`<button class="tab" onClick=${() => send('forget', project.id)}>Start afresh</button>`}</header><//>
  </div>`;
}

// Where each bubble rests on the main screen, in rem from the top left, until the person drags it somewhere else.
// They start left of the orb and above the cards.
// The top middle is kept clear for messages, which would cover a bubble there.
const SPOTS = [[6, 5], [30, 4], [48, 16], [13, 23], [33, 27], [56, 30]];
const SIZE = 12; // rem, as in the CSS
const KEY = 'dayflock.bubbles';
const placed = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/** The projects as round glass bubbles drifting on the Today page. Press one to open it, or drag it to move it. */
export function ProjectBubbles({ ctx }) {
  const { projects } = ctx.state;
  const [spots, setSpots] = useState(placed);
  const go = (id) => { open(id); send('view', 'projects'); };
  const drag = (e, p, x, y) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    const rem = remPx();
    const from = { x: e.clientX, y: e.clientY };
    let moved = false;
    let at = [x, y];
    el.setPointerCapture(e.pointerId);
    const move = (m) => {
      const dx = m.clientX - from.x;
      const dy = m.clientY - from.y;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      el.classList.add('is-dragging');
      at = [Math.max(0, Math.min(innerWidth / rem - SIZE, x + dx / rem)), Math.max(0, Math.min(innerHeight / rem - SIZE, y + dy / rem))];
      el.style.left = `${at[0]}rem`;
      el.style.top = `${at[1]}rem`;
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.classList.remove('is-dragging');
      if (!moved) { go(p.id); return; }
      const next = { ...placed(), [p.id]: at.map((v) => Math.round(v * 10) / 10) };
      localStorage.setItem(KEY, JSON.stringify(next));
      setSpots(next);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return html`<div class="bubbles">${projects.map((p, i) => {
    const left = p.tasks.filter((t) => !t.done).length;
    const now = ctx.doing[p.id];
    const fresh = now?.asks?.length ? 'Needs your OK' : now ? 'Working' : ctx.live.news.includes(p.id) ? 'New answer' : null;
    const ring = Math.floor(i / SPOTS.length) * 4;
    const [x, y] = spots[p.id] ?? SPOTS[i % SPOTS.length].map((v) => v + ring);
    return html`<button key=${p.id} class=${`bubble ${fresh ? 'is-new' : ''}`} data-glass="thin" title="Press to open, drag to move"
        onPointerDown=${(e) => drag(e, p, x, y)} onClick=${(e) => e.detail === 0 && go(p.id)} aria-label=${`Open ${p.name}${fresh ? `, ${fresh.toLowerCase()}` : ''}`}
        style=${`left:${x}rem;top:${y}rem;--drift:${17 + (i * 5) % 9}s;--delay:${-i * 3.7}s;--dx:${i % 2 ? -1 : 1}`}>
        <b>${p.name}</b><span>${fresh ?? (left ? `${left} to do` : '')}</span></button>`;
  })}</div>`;
}

export function Projects({ ctx }) {
  const project = ctx.state.projects.find((p) => p.id === ctx.live.project);
  return project ? html`<${One} key=${project.id} ctx=${ctx} project=${project} />` : html`<${All} ctx=${ctx} />`;
}
