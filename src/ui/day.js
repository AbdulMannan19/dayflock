// The tall screen: one day as telegraph wires on glass. Each wire is an hour, each bird is something you said.
import { html, useState, Bird, Icon, COLOURS, Ring } from './ui.js';
import { startDrag } from './drag.js';
import { Editor } from './editor.js';
import { clock, flockCentre } from './geometry.js';
import { happensOn, isDone, itemsOn } from '../shared/state.mjs';
import { DAY_NAMES, MONTH_NAMES, addDays, fromIso, niceTime, toMinutes, weekOf, weekday } from '../shared/dates.mjs';

const hourName = (h) => `${h % 12 || 12} ${h < 12 || h === 24 ? 'am' : 'pm'}`;

/** Sends a finished plan's bird up to join the flock. */
export function joinFlock(el, item, ctx) {
  const r = el.getBoundingClientRect();
  const o = window.paneOrigin();
  const t = (clock() + 1700 - ctx.live.launched) / 1000;
  window.dayflock.send('fly', { id: `${item.id}:join`, area: item.area, join: true, dur: 1900,
    from: { x: o.x + r.x + r.width / 2, y: o.y + r.y + r.height / 2 }, to: flockCentre(ctx.world, t) });
}

export function Plan({ item, day, ctx, open }) {
  const done = isDone(item, day);
  const hidden = ctx.incoming.has(item.id);
  const toggle = (e) => {
    if (!done) joinFlock(e.currentTarget, item, ctx);
    ctx.act({ type: 'item/toggle', id: item.id, day });
  };
  return html`
    <div class=${`plan ${done ? 'is-done' : ''} ${hidden ? 'is-coming' : ''} ${ctx.landed.has(item.id) ? 'is-landing' : ''}`} style=${`--c:${COLOURS[item.area]}`}>
      <button class="plan-bird" data-perch=${`item:${item.id}:${day}`} onClick=${toggle} aria-pressed=${done}
        aria-label=${done ? `Bring back ${item.title}` : `Finish ${item.title}`}>
        ${done ? html`<${Icon} name="check" />` : html`<${Bird} area=${item.area} />`}
      </button>
      <button class="tag" onPointerDown=${(e) => startDrag(e, item, day, () => open(item))}
        onKeyDown=${(e) => (e.key === 'Enter') && open(item)}>
        <span class="tag-title">${item.title}</span>
        ${item.time && html`<span class="tag-time">${niceTime(item.time)}</span>`}
      </button>
    </div>`;
}

const byTime = (a, b) => (a.time ?? '99') < (b.time ?? '99') ? -1 : 1;
const MODES = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']];

/** Day, Week or Month. Remembered on this computer. */
function Modes({ mode, set }) {
  return html`<nav class="modes" data-glass="thin" aria-label="Calendar view">${MODES.map(([id, name]) => html`<button key=${id} aria-current=${mode === id ? 'page' : undefined} onClick=${() => set(id)}>${name}</button>`)}</nav>`;
}

/** The week as seven rows, one per day, each with its plans in time order. */
function WeekList({ ctx, day, pick }) {
  const { state, today } = ctx;
  return html`<div class="week-list" data-glass="pane">${weekOf(day).map((d) => {
    const list = [...itemsOn(state, d)].sort(byTime);
    return html`<button key=${d} class=${`week-row ${d === today ? 'is-today' : ''} ${d === day ? 'is-on' : ''}`} data-perch=${`day:${d}`} onClick=${() => pick(d)}>
      <span class="week-row-date"><span>${DAY_NAMES[weekday(d)].slice(0, 3)}</span><b>${fromIso(d).getDate()}</b></span>
      <span class="week-row-plans">${list.length ? list.map((i) => html`<span key=${i.id} class=${`row-plan ${isDone(i, d) ? 'is-done' : ''}`} style=${`--c:${COLOURS[i.area]}`}><i></i><em>${i.time ? niceTime(i.time) : 'Any time'}</em><span>${i.title}</span></span>`)
    : html`<span class="hint">Nothing planned</span>`}</span>
    </button>`;
  })}</div>`;
}

/** The month as a grid of days, Monday first, with the first few plans in each. */
function MonthGrid({ ctx, day, pick }) {
  const { state, today } = ctx;
  const date = fromIso(day);
  const first = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
  const start = addDays(first, -((weekday(first) + 6) % 7));
  const weeks = Math.ceil((((weekday(first) + 6) % 7) + new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  return html`<div class="month-grid" data-glass="pane" style=${`--weeks:${weeks}`}>
    ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => html`<span class="month-name">${n}</span>`)}
    ${days.map((d) => {
    const list = [...itemsOn(state, d)].sort(byTime);
    const out = fromIso(d).getMonth() !== date.getMonth();
    return html`<button key=${d} class=${`month-day ${out ? 'is-out' : ''} ${d === today ? 'is-today' : ''} ${d === day ? 'is-on' : ''}`} data-perch=${out ? undefined : `day:${d}`} onClick=${() => pick(d)}
        aria-label=${`${DAY_NAMES[weekday(d)]} ${fromIso(d).getDate()}, ${list.length} planned`}>
        <b>${fromIso(d).getDate()}</b>
        ${list.slice(0, 3).map((i) => html`<span class=${`month-plan ${isDone(i, d) ? 'is-done' : ''}`} style=${`--c:${COLOURS[i.area]}`}>${i.title}</span>`)}
        ${list.length > 3 && html`<em>+${list.length - 3} more</em>`}
      </button>`;
  })}</div>`;
}

export function DayPane({ ctx }) {
  const { state, live, today, now } = ctx;
  const day = live.day ?? today;
  const [editing, setEditing] = useState(null);
  const [mode, setModeNow] = useState(() => localStorage.getItem('dayflock.calendar') || 'day');
  const setMode = (m) => { localStorage.setItem('dayflock.calendar', m); setModeNow(m); };
  const items = itemsOn(state, day);
  const timed = items.filter((i) => i.time);
  const loose = items.filter((i) => !i.time);
  const hours = timed.map((i) => Math.floor(toMinutes(i.time) / 60));
  const h0 = Math.min(7, ...hours);
  const h1 = Math.max(22, ...hours) + 1;
  const rows = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  const date = fromIso(day);
  const finished = items.filter((i) => isDone(i, day)).length;
  const go = (d) => window.dayflock.send('day', d === today ? null : d);
  const nowAt = (now.getHours() + now.getMinutes() / 60 - h0) / (h1 - h0);
  const near = { [today]: 'Today', [addDays(today, 1)]: 'Tomorrow', [addDays(today, -1)]: 'Yesterday' }[day];

  const pick = (d) => { go(d); setMode('day'); };
  const week = weekOf(day);
  const short = (d) => `${fromIso(d).getDate()} ${MONTH_NAMES[fromIso(d).getMonth()].slice(0, 3)}`;
  // Moving a month keeps the same date where it can, so the week and day views follow along.
  const shiftMonth = (n) => { const d = new Date(date.getFullYear(), date.getMonth() + n, 1); d.setDate(Math.min(date.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); go(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); };
  const title = mode === 'week' ? ['Week', `${short(week[0])} to ${short(week[6])}${week.includes(today) ? ', this week' : ''}`]
    : mode === 'month' ? [MONTH_NAMES[date.getMonth()], String(date.getFullYear())]
      : [DAY_NAMES[weekday(day)], `${date.getDate()} ${MONTH_NAMES[date.getMonth()]}${near ? `, ${near.toLowerCase()}` : ''}`];

  return html`
    <main class=${`day is-${mode}`}>
      <${Modes} mode=${mode} set=${setMode} />
      <header class="day-head">
        <div class="day-title">
          <h1>${title[0]}</h1>
          <p>${title[1]}</p>
        </div>
        <div class="day-score">
          ${mode === 'day' && items.length ? html`<${Ring} part=${finished / items.length}><b>${finished}</b><span>of ${items.length}</span><//>` : null}
          ${mode === 'month' && html`<div class="month-steps">
            <button class="round" onClick=${() => shiftMonth(-1)} aria-label="Month before"><${Icon} name="back" /></button>
            ${(date.getMonth() !== fromIso(today).getMonth() || date.getFullYear() !== fromIso(today).getFullYear()) && html`<button class="plain" onClick=${() => go(today)}>This month</button>`}
            <button class="round" onClick=${() => shiftMonth(1)} aria-label="Month after"><${Icon} name="next" /></button></div>`}
        </div>
      </header>
      ${mode === 'month' && html`<${MonthGrid} ctx=${ctx} day=${day} pick=${pick} />`}
      ${mode !== 'month' && html`<nav class="strip" data-glass="pane" aria-label="Days of this week">
        <button class="strip-step" onClick=${() => go(addDays(day, -7))} aria-label="Week before"><${Icon} name="back" /></button>
        ${weekOf(day).map((d) => {
    const list = state.items.filter((i) => happensOn(i, d) && !isDone(i, d));
    return html`<button class=${`strip-day ${d === day ? 'is-on' : ''} ${d === today ? 'is-today' : ''}`} data-perch=${`day:${d}`} data-drop=${d} onClick=${() => go(d)}
            aria-label=${`${DAY_NAMES[weekday(d)]} ${fromIso(d).getDate()}`}>
            <span>${DAY_NAMES[weekday(d)].slice(0, 3)}</span><b>${fromIso(d).getDate()}</b>
            <i>${list.slice(0, 5).map((i) => html`<em style=${`background:${COLOURS[i.area]}`}></em>`)}</i>
          </button>`;
  })}
        <button class="strip-step" data-perch="later" onClick=${() => go(addDays(day, 7))} aria-label="Week after"><${Icon} name="next" /></button>
      </nav>`}
      ${mode === 'week' && html`<${WeekList} ctx=${ctx} day=${day} pick=${pick} />`}
      ${mode === 'day' && html`<div class="timeline" data-glass="pane"><section class="wires" data-drop=${day} data-h0=${h0} data-h1=${h1} style=${`--rows:${rows.length}`} aria-label="Hours">
        ${day === today && nowAt > 0 && nowAt < 1 && html`<div class="now" style=${`top:${nowAt * 100}%`}><b></b></div>`}
        ${rows.map((h) => {
    const here = timed.filter((i) => Math.floor(toMinutes(i.time) / 60) === h);
    const shaken = here.some((i) => ctx.landed.has(i.id));
    return html`<div class=${`wire ${shaken ? 'is-shaken' : ''}`} key=${h}>
            <time>${hourName(h)}</time>
            <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 1 Q50 11 100 3" /></svg>
            <div class="wire-plans">${here.map((i) => html`<${Plan} key=${i.id} item=${i} day=${day} ctx=${ctx} open=${setEditing} />`)}</div>
          </div>`;
  })}
      </section></div>
      <section class="loose" data-glass="pane" data-drop=${day} data-untimed="1" data-perch="ground">
        <div class="loose-in">
          <h2>Any time</h2>
          <div class="loose-plans">
            ${loose.map((i) => html`<${Plan} key=${i.id} item=${i} day=${day} ctx=${ctx} open=${setEditing} />`)}
            ${!loose.length && html`<p class="hint">${items.length ? 'Drop something here if it has no set time.' : 'Nothing planned yet. Press space and say what is on your mind.'}</p>`}
          </div>
        </div>
      </section>`}
      ${editing && html`<${Editor} item=${editing} day=${day} act=${ctx.act} close=${() => setEditing(null)} />`}
    </main>`;
}

/** A narrow extra screen, such as a display built into the PC case. */
export function ThirdPane({ ctx }) {
  const { state, today, now } = ctx;
  const mins = now.getHours() * 60 + now.getMinutes();
  const next = itemsOn(state, today).filter((i) => i.time && !isDone(i, today) && toMinutes(i.time) >= mins - 10).slice(0, 3);
  return html`
    <main class="third">
      <div class="third-clock"><span>${now.getHours() % 12 || 12}</span><span>${String(now.getMinutes()).padStart(2, '0')}</span></div>
      <p class="third-date">${DAY_NAMES[now.getDay()]} ${now.getDate()} ${MONTH_NAMES[now.getMonth()]}</p>
      <section class="third-next" data-glass="pane">
        <div class="third-list">
          ${next.length ? next.map((i) => html`<div class="third-item"><${Bird} area=${i.area} /><div><b>${i.title}</b><span>${niceTime(i.time)}</span></div></div>`)
    : html`<p class="hint">Nothing else today.</p>`}
        </div>
      </section>
    </main>`;
}
