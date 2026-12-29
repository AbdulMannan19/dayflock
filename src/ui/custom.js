// Cards that you or your AI add: trackers drawn here, and coded widgets that run in a sealed frame.
import { html, useEffect, useRef, useState, Icon, Ring, WeekBars } from './ui.js';
import { allTrackers, valueOn, valuesOf, widgetData } from '../shared/widgets.mjs';
import { addDays, daysBetween } from '../shared/dates.mjs';
import { Steppers } from './instruments.js';
import * as sound from './sound.js';

const show = (n) => (n === null ? '–' : n.toLocaleString('en-GB', { maximumFractionDigits: Math.abs(n) < 1000 ? 2 : 0 }));

/** A trend over the last weeks, with the goal as a dashed line. */
function Line({ values, today, goal, start, label }) {
  const days = Object.keys(values).filter((d) => d <= today).sort();
  const first = days.find((d) => daysBetween(d, today) <= 60);
  const points = days.filter((d) => d >= first).map((d) => [d, values[d]]);
  if (!points.length) return html`<div class="trend is-empty"><p class="hint">Say it, or press +</p></div>`;
  const all = [...points.map((p) => p[1]), goal, start].filter((n) => n !== null && n !== undefined);
  const spread = Math.max(...all) - Math.min(...all) || Math.abs(all[0]) * 0.1 || 1;
  const low = Math.min(...all) - spread * 0.12;
  const high = Math.max(...all) + spread * 0.12;
  const span = Math.max(1, daysBetween(first, today));
  const x = (d) => (points.length === 1 ? 50 : (daysBetween(first, d) / span) * 96);
  const y = (n) => 100 - ((n - low) / (high - low)) * 100;
  const path = points.map(([d, n], i) => `${i ? 'L' : 'M'}${x(d).toFixed(2)} ${y(n).toFixed(2)}`).join(' ');
  const [lastDay, last] = points.at(-1);
  return html`<div class="trend" role="img" aria-label=${label}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${goal !== null && html`<path class="trend-goal" d=${`M0 ${y(goal)} H100`} />`}
      ${points.length > 1 && html`<path class="trend-fill" d=${`${path} L${x(lastDay)} 100 L0 100 Z`} /><path class="trend-line" d=${path} />`}
    </svg>
    <i style=${`left:${x(lastDay)}%;top:${y(last)}%`}></i>
    ${goal !== null && html`<b class=${y(goal) < 14 ? 'is-under' : ''} style=${`top:${y(goal)}%`}>goal ${show(goal)}</b>`}
  </div>`;
}

const streakOf = (values, today) => {
  let day = values[today] ? today : addDays(today, -1);
  let n = 0;
  while (values[day]) { n++; day = addDays(day, -1); }
  return n;
};

export function TrackerCard({ ctx, card }) {
  const { state, today } = ctx;
  const values = valuesOf(state, card.id);
  const now = valueOn(state, card, today);
  const { goal, unit, look } = card;
  const set = (value, how) => { sound.tap(); ctx.act({ type: 'track', id: card.id, day: today, value, how }); };
  const step = (n) => {
    const next = Math.max(card.keeps === 'total' ? 0 : -1e7, (now ?? card.start ?? 0) + n * card.step);
    set(next, 'set');
  };
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const part = goal ? Math.max(0, Math.min(1, (now ?? 0) / goal)) : 0;

  let tab = null;
  if (look === 'habit') {
    const n = streakOf(values, today);
    tab = n > 1 ? `${n} days in a row` : values[today] ? 'done today' : 'not yet';
  } else if (card.keeps === 'latest') {
    const from = card.start ?? values[Object.keys(values).sort()[0]];
    if (now !== null && from !== undefined && now !== from) tab = `${now > from ? '+' : '−'}${show(Math.abs(now - from))} ${unit}`;
  } else if (goal) tab = now >= goal ? 'done' : `${Math.round(part * 100)}%`;

  const figure = show(now);
  const big = html`<p class=${`big ${figure.length > 4 ? 'is-long' : ''}`}><b>${figure}</b><span>${goal !== null && look !== 'line' ? html`of ${show(goal)}<br/>` : ''}${unit}</span></p>`;
  return html`
    <section class=${`card look-${look}`} data-glass="pane" data-perch=${`tracker:${card.id}`} data-card=${card.id} style=${card.colour ? `--accent:${card.colour}` : ''}>
      <header><h2>${card.name}</h2>${tab && html`<span class="tab">${tab}</span>`}</header>
      ${look === 'habit' ? html`
        <button class="habit" aria-pressed=${Boolean(values[today])} aria-label=${`${card.name} today`} onClick=${() => set(values[today] ? 0 : 1, 'set')}><${Icon} name="check" /></button>
        <div class="month" role="img" aria-label="The last four weeks">${Array.from({ length: 28 }, (_, i) => addDays(today, i - 27)).map((d) => html`<i class=${`${values[d] ? 'on' : ''} ${d === today ? 'is-now' : ''}`}></i>`)}</div>`
    : look === 'ring' ? html`
        <div class="ring-wrap"><${Ring} part=${goal ? part : 1}><b>${figure}</b><span>${goal !== null ? `of ${show(goal)} ` : ''}${unit}</span><//></div>
        <${Steppers} what=${`${card.step} ${unit}`} onStep=${step} />`
    : html`${big}<${Steppers} what=${`${card.step} ${unit}`} onStep=${step} />
        ${look === 'line' ? html`<${Line} values=${values} today=${today} goal=${goal} start=${card.start} label=${`${card.name} over time`} />`
    : html`<${WeekBars} days=${days} target=${goal || Math.max(1, ...days.map((d) => values[d] ?? 0))} value=${(d) => values[d] ?? 0} label=${`${card.name} over the last seven days`} />`}`}
    </section>`;
}

const THEME = ['--accent', '--ink', '--white', '--soft', '--faint', '--hair', '--fill'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function CodedCard({ ctx, card }) {
  const frame = useRef();
  const [tab, setTab] = useState('');
  const [broken, setBroken] = useState(false);
  const latest = useRef();
  latest.current = { ctx, card };

  const give = () => {
    const { ctx: c, card: k } = latest.current;
    const style = getComputedStyle(document.documentElement);
    const theme = Object.fromEntries(THEME.map((key) => [key, style.getPropertyValue(key)]));
    theme['--unit'] = style.fontSize;
    frame.current?.contentWindow?.postMessage({ dayflock: { data: widgetData(c.state, k, c.today), theme } }, '*');
  };

  useEffect(() => {
    let recent = [];
    const hear = (e) => {
      if (!frame.current || e.source !== frame.current.contentWindow || typeof e.data?.dayflock !== 'string') return;
      const { ctx: c, card: k } = latest.current;
      const { dayflock: kind, value } = e.data;
      const problem = (message) => { setBroken(true); window.dayflock.send('problem', { id: k.id, version: k.version, message }); };
      if (kind === 'ready') give();
      else if (kind === 'tab') setTab(String(value).slice(0, 24));
      else if (kind === 'blur') { frame.current.blur(); window.focus(); }
      else if (kind === 'problem') problem(String(value).slice(0, 400));
      else if (kind === 'log' || kind === 'save') {
        // A widget that writes every time it hears of a change would never stop.
        recent = recent.filter((t) => Date.now() - t < 10000);
        if (recent.length >= 40) { problem('Too many changes at once. Do not call log or save from onChange.'); return; }
        recent.push(Date.now());
        if (kind === 'save') {
          if (JSON.stringify(value ?? null).length > 50000) problem('save() holds up to 50 KB.');
          else c.act({ type: 'coded/keep', id: k.id, saved: value ?? null });
          return;
        }
        const { tracker, value: n, day = c.today, how } = value ?? {};
        if (!allTrackers(c.state).some((t) => t.id === tracker)) problem(`log: there is no tracker "${tracker}".`);
        else if (!Number.isFinite(n) || !DAY.test(day) || day > c.today || ![undefined, 'add', 'set'].includes(how)) problem('log: use log(tracker, number, { day: "YYYY-MM-DD", how: "add" or "set" }), and no future days.');
        else c.act({ type: 'track', id: tracker, day, value: n, how });
      }
    };
    addEventListener('message', hear);
    return () => removeEventListener('message', hear);
  }, []);
  useEffect(give, [ctx.state, ctx.today, ctx.sky, document.documentElement.style.fontSize]);

  return html`
    <section class=${`card coded ${card.full ? 'is-full' : ''}`} data-glass="pane" data-card=${card.id} data-perch=${`widget:${card.id}`}>
      ${!card.full && html`<header><h2>${card.name}</h2>${(broken || tab) && html`<span class="tab" title=${broken ? 'Ask your AI to fix it' : ''}>${broken ? 'needs a fix' : tab}</span>`}</header>`}
      <iframe ref=${frame} title=${card.name} sandbox="allow-scripts" src=${`app://dayflock/widget/${card.id}?v=${card.version}`}></iframe>
    </section>`;
}
