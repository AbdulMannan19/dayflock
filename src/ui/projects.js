// Projects: bubbles on the Today page, and each project's page with its tasks and a chat. Notes, folder and model live in the chat's menu.
import { html, useEffect, useRef, useState, Icon } from './ui.js';
import { Chat, ChatMenu } from './chat.js';
import { newId } from '../shared/state.mjs';
import * as sound from './sound.js';

const { send } = window.dayflock;
const open = (id) => send('project', id);

const home = () => { open(null); send('view', 'today'); };

function One({ ctx, project }) {
  const act = (type, more) => ctx.act({ type, id: project.id, ...more });
  const tasks = [...project.tasks].sort((a, b) => a.done - b.done);
  return html`<div class="page project-page">
    <header class="project-head"><button class="round" onClick=${home} aria-label="Back to Today"><${Icon} name="back" /></button><h1>${project.name}</h1></header>
    <section class="card" data-glass="pane"><header><h2>Tasks</h2><span class="tab">${project.tasks.filter((t) => !t.done).length} open</span></header>
      <ul class="tasks">${tasks.map((t) => html`<li key=${t.id} class=${t.done ? 'is-done' : ''}><button class="tick-box" style="--c:var(--accent)" aria-pressed=${t.done} aria-label=${`Done: ${t.text}`} onClick=${() => { sound.tap(); act('project/tick', { task: t.id }); }}>${t.done && html`<${Icon} name="check" />`}</button><span>${t.text}</span>
        <button class="goal-x" onClick=${() => act('project/untask', { task: t.id })} aria-label=${`Delete ${t.text}`}><${Icon} name="close" /></button></li>`)}
        ${!tasks.length && html`<li class="hint">Nothing to do yet.</li>`}</ul></section>
    <${Chat} ctx=${ctx} thread=${project.id} hint="Tell Claude what to do here. It works in this project’s folder and asks you before it does anything your Claude settings don’t already allow.">
      <header><${ChatMenu} ctx=${ctx} thread=${project.id} project=${project} /></header><//>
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

/** One short line from a project: what Claude is doing, what it needs, or the gist of its newest answer. */
function lineOf(ctx, p) {
  const now = ctx.doing[p.id];
  if (now?.asks?.length) return { text: `Needs your OK: ${now.asks[0].title ?? 'a question for you'}`, kind: 'ask' };
  if (now?.step && now.step !== 'Thinking') return { text: now.step, kind: 'working' };
  if (now) return { text: 'Thinking it over', kind: 'working' };
  if (!ctx.live.news.includes(p.id)) return null;
  const last = [...(ctx.chats[p.id] ?? [])].reverse().find((m) => m.who === 'ai');
  if (!last?.text) return null;
  const plain = last.text.replace(/\*\*|`|^#+\s*|^\s*[-*•]\s+/gm, '').replace(/\s+/g, ' ').trim();
  const first = plain.match(/^.{12,}?[.!?](?=\s|$)/)?.[0] ?? plain;
  return { text: first.length > 110 ? `${first.slice(0, 107).trimEnd()}…` : first, kind: last.bad ? 'ask' : 'news' };
}

/** A small + bubble. Pressed, it asks for a name and makes the project. It can be dragged like the others. */
function NewBubble({ x, y, onMake, onDrag }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const done = () => { setNaming(false); setName(''); };
  const press = useRef();
  useEffect(() => { const el = press.current; const on = () => setNaming(true); el?.addEventListener('press', on); return () => el?.removeEventListener('press', on); }, [naming]);
  if (naming) {
    return html`<form class="bubble bubble-new is-naming" style=${`left:${x}rem;top:${y}rem`} onSubmit=${(e) => { e.preventDefault(); if (name.trim()) { onMake(name.trim()); done(); } }}>
      <input value=${name} placeholder="Name" aria-label="New project name" onInput=${(e) => setName(e.target.value)}
        onKeyDown=${(e) => e.key === 'Escape' && (e.stopPropagation(), done())} onBlur=${() => !name.trim() && done()} ref=${(el) => el && !el.dataset.on && (el.dataset.on = 1, el.focus())} /></form>`;
  }
  return html`<button ref=${press} class="bubble bubble-new" data-glass="thin" style=${`left:${x}rem;top:${y}rem`} aria-label="New project" title="New project (drag to move)"
    onPointerDown=${onDrag} onClick=${(e) => e.detail === 0 && setNaming(true)}><${Icon} name="plus" /></button>`;
}

/** The projects as round glass bubbles drifting on the Today page. Press one to open it, or drag it to move it. */
export function ProjectBubbles({ ctx }) {
  const { projects } = ctx.state;
  const [spots, setSpots] = useState(placed);
  const go = (id) => { open(id); send('view', 'projects'); };
  const drag = (e, p, x, y, quiet = false) => {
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
      if (!moved) { if (quiet) el.dispatchEvent(new CustomEvent('press')); else go(p.id); return; }
      const next = { ...placed(), [p.id]: at.map((v) => Math.round(v * 10) / 10) };
      localStorage.setItem(KEY, JSON.stringify(next));
      setSpots(next);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const make = (name) => { const id = newId(); ctx.act({ type: 'project/save', project: { id, name } }); go(id); };
  const [nx, ny] = spots.new ?? [60, 6];
  return html`<div class="bubbles">
    <${NewBubble} x=${nx} y=${ny} onMake=${make} onDrag=${(e) => drag(e, { id: 'new' }, nx, ny, true)} />
    ${projects.map((p, i) => {
    const left = p.tasks.filter((t) => !t.done).length;
    const now = ctx.doing[p.id];
    const fresh = now?.asks?.length ? 'Needs your OK' : now ? 'Working' : ctx.live.news.includes(p.id) ? 'New answer' : null;
    const line = lineOf(ctx, p);
    const ring = Math.floor(i / SPOTS.length) * 4;
    const [x, y] = spots[p.id] ?? SPOTS[i % SPOTS.length].map((v) => v + ring);
    return html`<button key=${p.id} class=${`bubble ${fresh ? 'is-new' : ''}`} data-glass="thin" title="Press to open, drag to move"
        onPointerDown=${(e) => drag(e, p, x, y)} onClick=${(e) => e.detail === 0 && go(p.id)} aria-label=${`Open ${p.name}${fresh ? `, ${fresh.toLowerCase()}` : ''}`}
        style=${`left:${x}rem;top:${y}rem;--drift:${17 + (i * 5) % 9}s;--delay:${-i * 3.7}s;--dx:${i % 2 ? -1 : 1}`}>
        <b>${p.name}</b><span>${fresh ?? (left ? `${left} to do` : '')}</span>
        ${line && html`<q class=${`says is-${line.kind} ${x > 70 ? 'is-left' : ''}`} key=${line.text}>${line.text}</q>`}</button>`;
  })}</div>`;
}

/** A project's page. There is no list of projects any more: they are bubbles on Today, so without one open this goes back there. */
export function Projects({ ctx }) {
  const project = ctx.state.projects.find((p) => p.id === ctx.live.project);
  useEffect(() => { if (!project) send('view', 'today'); }, [project]);
  return project ? html`<${One} key=${project.id} ctx=${ctx} project=${project} />` : null;
}
