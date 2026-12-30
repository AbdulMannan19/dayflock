// The row of cards, each on its own pane of glass: five built-in ones, and any you or your AI add.
import { html, useRef, WeekBars } from './ui.js';
import { CodedCard, TrackerCard } from './custom.js';
import { HubCard } from './projects.js';
import { columnsOf, pagesOf } from '../shared/widgets.mjs';
import { logFor } from '../shared/state.mjs';
import { addDays } from '../shared/dates.mjs';
import * as sound from './sound.js';

const press = (fn) => {
  // Hold to repeat, getting faster.
  let timer;
  const stop = () => { clearTimeout(timer); removeEventListener('pointerup', stop); };
  return {
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      fn();
      let wait = 420;
      const again = () => { fn(); wait = Math.max(45, wait * 0.72); timer = setTimeout(again, wait); };
      timer = setTimeout(again, wait);
      addEventListener('pointerup', stop);
    },
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); fn(); } },
  };
};

const Step = ({ label, onStep, children }) => html`<button class="step" aria-label=${label} ...${press(onStep)}>${children}</button>`;
export const Steppers = ({ what, onStep }) => html`<div class="steps"><${Step} label=${`${what} less`} onStep=${() => onStep(-1)}>−<//><${Step} label=${`${what} more`} onStep=${() => onStep(1)}>+<//></div>`;

const WAVE = 'M-120 6 Q-105 0 -90 6 T-60 6 T-30 6 T0 6 T30 6 T60 6 T90 6 T120 6 T150 6 T180 6 T210 6 T240 6 T270 6 T300 6 T330 6 T360 6 V20 H-120 Z';
function Water({ log, target, add }) {
  const level = Math.min(1, log.water / target);
  const drink = (n) => { if (n > 0) sound.pour(); add({ kind: 'water', amount: n }); };
  // The pane itself is the glass, and it fills with water.
  return html`
    <section class="card water-card" data-glass="pane" data-perch="log:water" data-card="water">
      <button class="tool-art tank" onClick=${() => drink(1)} aria-label="Add a glass of water">
        <span class="water" style=${`height:${level * 74}%`}>
          <svg viewBox="0 0 240 12" preserveAspectRatio="none" aria-hidden="true"><path class="water-b" d=${WAVE} /><path class="water-a" d=${WAVE} /></svg></span>
        ${Array.from({ length: target }, (_, i) => html`<i class="mark" style=${`bottom:${((i + 1) / target) * 74}%`}></i>`)}
      </button>
      <header><h2>Water</h2><span class="tab">${Math.round(level * 100)}%</span></header>
      <p class="big"><b>${log.water}</b><span>of ${target}<br/>glasses</span></p>
      <${Steppers} what="One glass" onStep=${drink} />
    </section>`;
}

function Sleep({ log, target, add, days, logs }) {
  const ref = useRef();
  const MAX = 12;
  const at = (h, r) => { const a = Math.PI * (1 - h / MAX); return [100 + Math.cos(a) * r, 104 - Math.sin(a) * r]; };
  const set = (e) => {
    const r = ref.current.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 200 - 100;
    const y = 104 - ((e.clientY - r.top) / r.height) * 118;
    const h = (1 - Math.atan2(Math.max(0, y), x) / Math.PI) * MAX;
    add({ kind: 'sleep', amount: Math.round(h * 4) / 4 });
  };
  const nudge = (e) => {
    const by = { ArrowRight: 0.25, ArrowUp: 0.25, ArrowLeft: -0.25, ArrowDown: -0.25 }[e.key];
    if (by) { e.preventDefault(); e.stopPropagation(); add({ kind: 'sleep', amount: log.sleep + by }); }
  };
  const [mx, my] = at(Math.min(MAX, log.sleep), 82);
  const h = Math.floor(log.sleep);
  const m = Math.round((log.sleep - h) * 60);
  return html`
    <section class="card" data-glass="pane" data-perch="log:sleep" data-card="sleep">
      <header><h2>Sleep</h2><span class="tab">aim ${target}h</span></header>
      <svg ref=${ref} class="tool-art dial" viewBox="0 0 200 118" tabindex="0" role="slider" aria-label="Hours slept. Drag the moon to change it" aria-valuemin="0" aria-valuemax=${MAX} aria-valuenow=${log.sleep}
        onKeyDown=${nudge} onPointerDown=${(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
        onPointerMove=${(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e)}>
        ${Array.from({ length: 73 }, (_, i) => {
    const hr = i / 6;
    const [x1, y1] = at(hr, i % 6 ? 87 : 92);
    const [x2, y2] = at(hr, 76);
    return html`<path class=${`tick ${hr <= log.sleep ? 'on' : ''} ${hr === target ? 'goal' : ''}`} d=${`M${x1} ${y1} L${x2} ${y2}`} />`;
  })}
        <g class="moon" style=${`transform:translate(${mx}px,${my}px)`}><circle r="12" /><path d="M3.6 -7.6 A8.4 8.4 0 1 0 7.7 4 A6.8 6.8 0 0 1 3.6 -7.6 Z" /></g>
        <text x="100" y="98" class="dial-num">${h}<tspan class="dial-unit">h</tspan>${m ? html` ${m}<tspan class="dial-unit">m</tspan>` : ''}</text>
      </svg>
      <${WeekBars} days=${days} target=${target} value=${(d) => logs[d]?.sleep ?? 0} label="Sleep over the last seven days" />
    </section>`;
}

const PILLS = [['#ffc46b', '#fff3d6'], ['#8fbcff', '#eef5ff'], ['#ff9db0', '#ffe9ee'], ['#8fdcae', '#ecfaef']];
function Supplements({ log, names, add, days, logs }) {
  const taken = names.filter((n) => log.supplements[n]).length;
  return html`
    <section class="card" data-glass="pane" data-perch="log:supplement" data-card="supplements">
      <header><h2>Supplements</h2><span class="tab">${taken === names.length ? 'all taken' : `${taken} of ${names.length}`}</span></header>
      <div class="tool-art pills">
        ${names.map((n, i) => {
    const on = Boolean(log.supplements[n]);
    const [a, b] = PILLS[i % PILLS.length];
    return html`<button class=${`pill ${on ? 'is-taken' : ''}`} aria-pressed=${on} onClick=${() => { sound.tap(); add({ kind: 'supplement', names: [n], value: !on }); }}>
            <svg viewBox="0 0 60 110" aria-hidden="true">
              <path class="pill-slot" d="M10 30 a20 20 0 0 1 40 0 V80 a20 20 0 0 1 -40 0 Z" />
              <g class="pill-body"><path d="M10 55 V30 a20 20 0 0 1 40 0 V55 Z" fill=${a} /><path d="M10 55 V80 a20 20 0 0 0 40 0 V55 Z" fill=${b} />
                <path d="M17.5 76 V30 a12 12 0 0 1 6 -10" class="pill-shine" /></g>
              <path class="pill-tick" d="M20 56 l8 8 l14 -17" />
            </svg><span>${n}</span></button>`;
  })}
      </div>
      <div class="dots" role="img" aria-label="Taken over the last seven days">${names.map((n, i) => days.map((d) => html`<i class=${logs[d]?.supplements?.[n] ? 'on' : ''} style=${`--c:${PILLS[i % PILLS.length][0]}`}></i>`))}</div>
    </section>`;
}

function Reading({ log, target, add, days, logs }) {
  const read = (n) => { sound.tap(); add({ kind: 'pages', amount: n }); };
  // Seen from the side: every page is one edge, and the read ones light up.
  const edges = Math.max(target, 20);
  return html`
    <section class="card" data-glass="pane" data-perch="log:pages" data-card="pages">
      <header><h2>Reading</h2><span class="tab">${log.pages >= target ? 'done' : `${target - log.pages} to go`}</span></header>
      <p class="big"><b>${log.pages}</b><span>of ${target}<br/>pages</span></p>
      <button class="tool-art edges" onClick=${() => read(1)} aria-label="Add a page">
        ${Array.from({ length: edges }, (_, i) => html`<i class=${i < (log.pages / target) * edges ? 'on' : ''} style=${`height:${72 + 28 * Math.sin(i * 1.9) * Math.sin(i * 0.7)}%`}></i>`)}
      </button>
      <${WeekBars} days=${days} target=${target} value=${(d) => logs[d]?.pages ?? 0} label="Pages over the last seven days" />
      <${Steppers} what="One page" onStep=${read} />
    </section>`;
}

const TRAIL = 'M0 92 C22 90 30 70 52 72 S84 80 104 58 S136 50 152 44 S182 30 200 14 S228 8 240 6';
function Steps({ log, target, add, days, logs }) {
  const p = Math.min(1, log.steps / target);
  const walk = (n) => { sound.tap(); add({ kind: 'steps', amount: n * 500 }); };
  return html`
    <section class="card" data-glass="pane" data-perch="log:steps" data-card="steps">
      <header><h2>Steps</h2><span class="tab">${Math.round(p * 100)}%</span></header>
      <p class="big"><b>${log.steps.toLocaleString('en-GB')}</b><span>of<br/>${target.toLocaleString('en-GB')}</span></p>
      <button class="tool-art" onClick=${() => walk(1)} aria-label="Add 500 steps">
        <svg class="climb" viewBox="0 0 240 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="climb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".55" /><stop offset="1" stop-color="var(--accent)" stop-opacity="0" /></linearGradient>
            <clipPath id="walked"><rect class="walked" x="0" y="-10" width="240" height="120" style=${`transform:scaleX(${p})`} /></clipPath></defs>
          <path class="trail" d=${TRAIL} />
          <g clip-path="url(#walked)"><path d=${`${TRAIL} V100 H0 Z`} fill="url(#climb)" /><path class="trail on" d=${TRAIL} /></g>
        </svg>
      </button>
      <${WeekBars} days=${days} target=${target} value=${(d) => logs[d]?.steps ?? 0} label="Steps over the last seven days" />
      <${Steppers} what="500 steps" onStep=${walk} />
    </section>`;
}

export function Instruments({ ctx }) {
  const { state, today } = ctx;
  const t = state.targets;
  const all = { log: logFor(state, today), logs: state.logs, add: (entry) => ctx.act({ type: 'log', day: today, entry }),
    days: Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)) };
  const builtin = {
    water: () => html`<${Water} ...${all} target=${t.water} />`,
    sleep: () => html`<${Sleep} ...${all} target=${t.sleep} />`,
    supplements: () => html`<${Supplements} ...${all} names=${state.supplements} />`,
    pages: () => html`<${Reading} ...${all} target=${t.pages} />`,
    steps: () => html`<${Steps} ...${all} target=${t.steps} />`,
  };
  const pages = pagesOf(state);
  const at = Math.max(0, Math.min(ctx.deckPage, pages.length - 1));
  const page = pages[at] ?? [];
  const turned = useRef(0);
  const turn = (e) => {
    if (pages.length < 2 || Date.now() - turned.current < 450 || Math.abs(e.deltaY + e.deltaX) < 8) return;
    turned.current = Date.now();
    ctx.turnDeck(Math.max(0, Math.min(pages.length - 1, at + Math.sign(e.deltaY + e.deltaX))));
  };
  return html`<div class="deck" key=${at} style=${`grid-template-columns:${columnsOf(page)}`} onWheel=${turn}>
      ${page.map((card) => html`<${Slot} key=${card.kind === 'coded' ? `${card.id}.${card.version}` : card.id} ctx=${ctx} card=${card} builtin=${builtin} />`)}
      ${!page.length && html`<p class="hint deck-empty">No cards here. Ask your AI to add some.</p>`}
    </div>
    ${pages.length > 1 && html`<nav class="deck-pages" aria-label="More cards">${pages.map((cards, i) => html`<button key=${i} aria-current=${i === at ? 'page' : undefined} aria-label=${cards.map((c) => c.name).join(', ')} onClick=${() => ctx.turnDeck(i)}></button>`)}</nav>`}`;
}

const Slot = ({ ctx, card, builtin }) => {
  if (card.kind === 'tracker') return html`<${TrackerCard} ctx=${ctx} card=${card} />`;
  if (card.id === 'hub') return html`<${HubCard} ctx=${ctx} />`;
  if (card.kind === 'coded') return html`<${CodedCard} ctx=${ctx} card=${card} />`;
  return builtin[card.id]();
};
