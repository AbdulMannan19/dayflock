// The main screen's other pages: the week, the year and loose notes.
import { html, useState, useRef, COLOURS, Bird, Icon } from './ui.js';
import { startDrag, endOf } from './drag.js';
import { Editor } from './editor.js';
import { AREAS, isDone, itemsOn } from '../shared/state.mjs';
import { DAY_NAMES, MONTH_NAMES, addDays, fromIso, niceTime, toMinutes, weekOf, weekday } from '../shared/dates.mjs';
import * as sound from './sound.js';

/** Side-by-side lanes for plans that overlap. */
function lanes(items) {
  const out = [];
  let group = [];
  let until = -1;
  const flush = () => { const n = Math.max(1, ...group.map((g) => g.lane + 1)); group.forEach((g) => { g.of = n; }); group = []; };
  for (const item of items) {
    const start = toMinutes(item.time);
    if (start >= until) { flush(); until = -1; }
    const busy = new Set(group.filter((g) => endOf(g.item) > start).map((g) => g.lane));
    let lane = 0;
    while (busy.has(lane)) lane++;
    const entry = { item, lane, of: 1 };
    group.push(entry);
    out.push(entry);
    until = Math.max(until, endOf(item));
  }
  flush();
  return out;
}

export function Week({ ctx }) {
  const { state, today, live, now } = ctx;
  const [editing, setEditing] = useState(null);
  const day = live.day ?? today;
  const days = weekOf(day);
  const all = days.map((d) => itemsOn(state, d));
  const hrs = all.flat().filter((i) => i.time).map((i) => Math.floor(toMinutes(i.time) / 60));
  const h0 = Math.min(7, ...hrs);
  const h1 = Math.max(22, ...hrs) + 1;
  const span = (h1 - h0) * 60;
  const a = fromIso(days[0]);
  const b = fromIso(days[6]);
  const range = `${a.getDate()} ${a.getMonth() === b.getMonth() ? '' : MONTH_NAMES[a.getMonth()]} to ${b.getDate()} ${MONTH_NAMES[b.getMonth()]}`.replace(/\s+/g, ' ');
  const go = (d) => window.dayflock.send('day', d === today ? null : d);
  return html`
    <div class="week">
      <div class="week-title"><h1>${range}</h1>
        <button class="round" onClick=${() => go(addDays(day, -7))} aria-label="Week before"><${Icon} name="back" /></button>
        <button class="round" onClick=${() => go(addDays(day, 7))} aria-label="Week after"><${Icon} name="next" /></button>
        ${!days.includes(today) && html`<button class="plain" onClick=${() => go(today)}>Back to this week</button>`}
      </div>
      <div class="week-grid">
        <div class="week-hours">${Array.from({ length: h1 - h0 }, (_, i) => html`<span>${(h0 + i) % 12 || 12}${h0 + i < 12 ? 'am' : 'pm'}</span>`)}</div>
        ${days.map((d, i) => html`
          <div class=${`week-day ${d === day ? 'is-on' : ''} ${d === today ? 'is-today' : ''}`} key=${d}>
            <button class="week-head" data-drop=${d} onClick=${() => go(d)}><span>${DAY_NAMES[weekday(d)].slice(0, 3)}</span><b>${fromIso(d).getDate()}</b></button>
            <div class="week-loose" data-drop=${d} data-untimed="1">${all[i].filter((x) => !x.time).slice(0, 2).map((x) => html`<button class=${`mini ${isDone(x, d) ? 'is-done' : ''}`} style=${`--c:${COLOURS[x.area]}`}
              onPointerDown=${(e) => startDrag(e, x, d, () => setEditing([x, d]))}>${x.title}</button>`)}</div>
            <div class="week-col" data-drop=${d} data-h0=${h0} data-h1=${h1} style=${`--hours:${h1 - h0}`}>
              ${lanes(all[i].filter((x) => x.time)).map(({ item, lane, of }) => {
    const top = ((toMinutes(item.time) - h0 * 60) / span) * 100;
    const tall = Math.max(item.mins ?? 45, 50) / span * 100;
    return html`<button key=${item.id} class=${`block ${(item.mins ?? 45) < 60 ? 'is-short' : ''} ${isDone(item, d) ? 'is-done' : ''} ${ctx.incoming.has(item.id) ? 'is-coming' : ''}`} style=${`--c:${COLOURS[item.area]};top:${top}%;height:${tall}%;left:${(lane / of) * 100}%;width:${100 / of}%`}
                  onPointerDown=${(e) => startDrag(e, item, d, () => setEditing([item, d]))} onKeyDown=${(e) => e.key === 'Enter' && setEditing([item, d])}>
                  <b>${item.title}</b><span>${niceTime(item.time)}</span></button>`;
  })}
              ${d === today && now.getHours() >= h0 && html`<i class="week-now" style=${`top:${((now.getHours() * 60 + now.getMinutes() - h0 * 60) / span) * 100}%`}></i>`}
            </div>
          </div>`)}
      </div>
      ${editing && html`<${Editor} item=${editing[0]} day=${editing[1]} act=${ctx.act} close=${() => setEditing(null)} />`}
    </div>`;
}

export const planYear = (now) => now.getFullYear() + (now.getMonth() === 11 ? 1 : 0);

/** Eight rays from the sun, one for each part of life. Drag a ray to say how it is going. */
export function Rays({ ctx }) {
  const ref = useRef();
  const { state } = ctx;
  const R0 = 13;
  const RMAX = 37;
  const from = 6;
  const wide = (180 - from * 2) / AREAS.length;
  const p = (deg, r) => { const a = (deg * Math.PI) / 180; return `${(-Math.cos(a) * r).toFixed(2)} ${(-Math.sin(a) * r).toFixed(2)}`; };
  const wedge = (a0, a1, r0, r1) => `M${p(a0, r0)} L${p(a0, r1)} A${r1} ${r1} 0 0 1 ${p(a1, r1)} L${p(a1, r0)} A${r0} ${r0} 0 0 0 ${p(a0, r0)} Z`;
  const set = (area) => (e) => {
    const box = ref.current.getBoundingClientRect();
    const scale = 88 / box.width;
    const r = Math.hypot((e.clientX - box.left - box.width / 2) * scale, (box.bottom - e.clientY) * scale);
    const score = Math.max(1, Math.min(10, Math.ceil(((r - R0) / (RMAX - R0)) * 10)));
    if (score !== state.areas[area]) { sound.tap(); ctx.act({ type: 'area/set', area, score }); }
  };
  return html`
    <svg ref=${ref} class="rays" viewBox="-44 -44 88 44" aria-label="How each part of life is going">
      ${AREAS.map((a, i) => {
    const a0 = from + i * wide + 1;
    const a1 = a0 + wide - 2;
    const mid = (a0 + a1) / 2;
    const score = state.areas[a.id];
    const [lx, ly] = p(mid, RMAX + 3.4).split(' ');
    return html`<g class="ray" key=${a.id} tabindex="0" role="slider" aria-label=${a.name} aria-valuemin="1" aria-valuemax="10" aria-valuenow=${score}
          onKeyDown=${(e) => { const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); ctx.act({ type: 'area/set', area: a.id, score: score + by }); } }}
          onPointerDown=${(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(a.id)(e); }}
          onPointerMove=${(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(a.id)(e)}>
          <path class="ray-track" d=${wedge(a0, a1, R0, RMAX)} />
          ${Array.from({ length: 10 }, (_, k) => {
    const s = (RMAX - R0) / 10;
    return html`<path class=${`ray-step ${k < score ? 'on' : ''}`} style=${`fill:${COLOURS[a.id]};transition-delay:${k * 22}ms`} d=${wedge(a0, a1, R0 + k * s + 0.12, R0 + (k + 1) * s - 0.12)} />`;
  })}
          <text x=${lx} y=${ly} text-anchor=${mid < 60 ? 'end' : mid > 120 ? 'start' : 'middle'}>${a.name}</text>
        </g>`;
  })}
    </svg>`;
}

export function Year({ ctx }) {
  const { state, now } = ctx;
  const goals = [...state.goals].sort((a, b) => a.done - b.done);
  return html`
    <div class="year">
      <h1>${planYear(now)}</h1>
      <ul class="goals">
        ${goals.slice(0, 9).map((g) => html`<li key=${g.id} class=${`${g.done ? 'is-done' : ''} ${ctx.incoming.has(g.id) ? 'is-coming' : ''}`}>
          <button class="goal-tick" data-perch=${`goal:${g.id}`} aria-pressed=${g.done} aria-label=${`Reached: ${g.title}`} onClick=${() => { sound.tap(); ctx.act({ type: 'goal/toggle', id: g.id }); }}>
            ${g.done ? html`<${Icon} name="check" />` : html`<${Bird} area=${g.area} />`}</button>
          <span>${g.title}</span>
          <button class="goal-x" onClick=${() => ctx.act({ type: 'goal/remove', id: g.id })} aria-label=${`Delete ${g.title}`}><${Icon} name="close" /></button>
        </li>`)}
        ${!goals.length && html`<li class="hint">Say “this year I want to…” and your goals will gather here.</li>`}
      </ul>
    </div>`;
}

export function Notes({ ctx }) {
  const { state } = ctx;
  return html`
    <div class="notes">
      <h1>Notes</h1>
      ${state.notes.length ? html`<div class="notes-list">${state.notes.map((n) => {
    const d = fromIso(n.day);
    return html`<article class=${`slip note ${ctx.incoming.has(n.id) ? 'is-coming' : ''}`} key=${n.id} data-perch=${`note:${n.id}`}>
          <p>${n.text}</p><time>${d.getDate()} ${MONTH_NAMES[d.getMonth()]}</time>
          <button class="slip-close" onClick=${() => ctx.act({ type: 'note/remove', id: n.id })} aria-label="Delete note"><${Icon} name="close" /></button>
        </article>`;
  })}</div>` : html`<p class="hint big">Say “note to self” or “idea” and it will be kept here.</p>`}
    </div>`;
}
