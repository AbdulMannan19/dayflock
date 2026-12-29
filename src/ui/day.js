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

export function DayPane({ ctx }) {
  const { state, live, today, now } = ctx;
  const day = live.day ?? today;
  const [editing, setEditing] = useState(null);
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

  return html`
    <main class="day">
      <header class="day-head">
        <div class="day-title">
          <h1>${DAY_NAMES[weekday(day)]}</h1>
          <p>${date.getDate()} ${MONTH_NAMES[date.getMonth()]}${near ? `, ${near.toLowerCase()}` : ''}</p>
        </div>
        <div class="day-score">
          ${items.length ? html`<${Ring} part=${finished / items.length}><b>${finished}</b><span>of ${items.length}</span><//>` : null}
        </div>
      </header>
      <nav class="strip" data-glass="pane" aria-label="Days of this week">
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
      </nav>
      <div class="timeline" data-glass="pane"><section class="wires" data-drop=${day} data-h0=${h0} data-h1=${h1} style=${`--rows:${rows.length}`} aria-label="Hours">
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
      </section>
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
