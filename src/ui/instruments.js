// The five things you track every day. Each one is drawn as the object itself.
import { html, useRef } from './ui.js';
import { logFor } from '../shared/state.mjs';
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

function Water({ log, target, add }) {
  const level = Math.min(1, log.water / target);
  const drink = (n) => () => { if (n > 0) sound.pour(); add({ kind: 'water', amount: n }); };
  const top = 128 - level * 104;
  return html`
    <section class="tool" data-perch="log:water">
      <button class="tool-art" onClick=${drink(1)} aria-label="Add a glass of water">
        <svg viewBox="0 0 120 140">
          <defs><clipPath id="glass"><path d="M22 12 H98 L89 124 Q88 132 80 132 H40 Q32 132 31 124 Z" /></clipPath></defs>
          <path class="glass-back" d="M22 12 H98 L89 124 Q88 132 80 132 H40 Q32 132 31 124 Z" />
          <g clip-path="url(#glass)">
            <g class="water" style=${`transform:translateY(${top}px)`}>
              <path class="water-b" d="M-120 4 Q-105 -4 -90 4 T-60 4 T-30 4 T0 4 T30 4 T60 4 T90 4 T120 4 T150 4 T180 4 T210 4 T240 4 V160 H-120 Z" />
              <path class="water-a" d="M-120 7 Q-105 1 -90 7 T-60 7 T-30 7 T0 7 T30 7 T60 7 T90 7 T120 7 T150 7 T180 7 T210 7 T240 7 V160 H-120 Z" />
            </g>
            <path class="shine" d="M34 20 L41 118" />
          </g>
          <path class="rim" d="M22 12 H98 L89 124 Q88 132 80 132 H40 Q32 132 31 124 Z" />
        </svg>
      </button>
      <div class="tool-text"><h2>Water</h2><p><b>${log.water}</b> of ${target} glasses</p>
        <div class="steps"><${Step} label="One glass less" onStep=${drink(-1)}>−<//><${Step} label="One glass more" onStep=${drink(1)}>+<//></div></div>
    </section>`;
}

function Sleep({ log, target, add }) {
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
  const [mx, my] = at(log.sleep, 82);
  const h = Math.floor(log.sleep);
  const m = Math.round((log.sleep - h) * 60);
  return html`
    <section class="tool" data-perch="log:sleep">
      <svg ref=${ref} class="tool-art dial" viewBox="0 0 200 118" tabindex="0" role="slider" aria-label="Hours slept" aria-valuemin="0" aria-valuemax=${MAX} aria-valuenow=${log.sleep}
        onKeyDown=${nudge} onPointerDown=${(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }}
        onPointerMove=${(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e)}>
        ${Array.from({ length: 49 }, (_, i) => {
    const hr = i / 4;
    const [x1, y1] = at(hr, i % 4 ? 88 : 92);
    const [x2, y2] = at(hr, 72);
    return html`<path class=${`tick ${hr <= log.sleep ? 'on' : ''} ${hr === target ? 'goal' : ''}`} d=${`M${x1} ${y1} L${x2} ${y2}`} />`;
  })}
        <g class="moon" style=${`transform:translate(${mx}px,${my}px)`}><circle r="13" /><path d="M4 -8.5 A9.4 9.4 0 1 0 8.6 4.4 A7.6 7.6 0 0 1 4 -8.5 Z" /></g>
        <text x="100" y="98" class="dial-num">${h}<tspan class="dial-unit">h</tspan> ${m ? html`${m}<tspan class="dial-unit">m</tspan>` : ''}</text>
      </svg>
      <div class="tool-text"><h2>Sleep</h2><p>${log.sleep ? `Drag the moon. Aim for ${target}h` : 'Drag the moon to log last night'}</p></div>
    </section>`;
}

const PILLS = [['#ffb74d', '#fff1cf'], ['#8fb7ff', '#eef4ff'], ['#ff8fa8', '#ffe6ec'], ['#8fd6a4', '#ecfaef']];
function Supplements({ log, names, add }) {
  const taken = names.filter((n) => log.supplements[n]).length;
  return html`
    <section class="tool" data-perch="log:supplement">
      <div class="tool-art pills">
        ${names.map((n, i) => {
    const on = Boolean(log.supplements[n]);
    const [a, b] = PILLS[i % PILLS.length];
    return html`<button class=${`pill ${on ? 'is-taken' : ''}`} aria-pressed=${on} onClick=${() => { sound.tap(); add({ kind: 'supplement', names: [n], value: !on }); }}>
            <svg viewBox="0 0 60 110" aria-hidden="true">
              <path class="pill-slot" d="M10 30 a20 20 0 0 1 40 0 V80 a20 20 0 0 1 -40 0 Z" />
              <g class="pill-body"><path d="M10 55 V30 a20 20 0 0 1 40 0 V55 Z" fill=${a} /><path d="M10 55 V80 a20 20 0 0 0 40 0 V55 Z" fill=${b} />
                <path d="M18 32 a12 12 0 0 1 6 -10" class="pill-shine" /></g>
              <path class="pill-tick" d="M20 56 l8 8 l14 -17" />
            </svg><span>${n}</span></button>`;
  })}
      </div>
      <div class="tool-text"><h2>Supplements</h2><p>${taken === names.length ? 'All taken' : html`<b>${taken}</b> of ${names.length} taken`}</p></div>
    </section>`;
}

function Reading({ log, target, add }) {
  const p = Math.min(1, log.pages / target);
  const read = (n) => () => { sound.tap(); add({ kind: 'pages', amount: n }); };
  // Pages move from the right stack to the left one as you read.
  const left = 4 + p * 16;
  const right = 20 - p * 16;
  return html`
    <section class="tool" data-perch="log:pages">
      <button class="tool-art" onClick=${read(1)} aria-label="Add a page">
        <svg viewBox="0 0 200 140">
          <path class="cover" d="M14 ${46 - 4} Q58 ${34} 100 50 Q142 34 186 42 V122 Q142 114 100 130 Q58 114 14 122 Z" />
          ${Array.from({ length: 6 }, (_, i) => html`<path class="leaf" d=${`M22 ${44 - (left * i) / 6} Q60 ${34 - (left * i) / 6} 100 ${48 - i * 0.6} V122 Q60 ${108 - i} 22 ${116 - i * 0.8} Z`} />
            <path class="leaf" d=${`M178 ${44 - (right * i) / 6} Q140 ${34 - (right * i) / 6} 100 ${48 - i * 0.6} V122 Q140 ${108 - i} 178 ${116 - i * 0.8} Z`} />`)}
          <g class="lines">${[0, 1, 2, 3].map((i) => html`<path d=${`M34 ${58 - left * 0.8 + i * 13} Q62 ${50 - left * 0.8 + i * 13} 90 ${60 - left * 0.3 + i * 13}`} /><path d=${`M166 ${58 - right * 0.8 + i * 13} Q138 ${50 - right * 0.8 + i * 13} 110 ${60 - right * 0.3 + i * 13}`} />`)}</g>
          <path class="ribbon" d="M96 46 h8 V136 l-4 -7 l-4 7 Z" />
        </svg>
      </button>
      <div class="tool-text"><h2>Reading</h2><p><b>${log.pages}</b> of ${target} pages</p>
        <div class="steps"><${Step} label="One page less" onStep=${read(-1)}>−<//><${Step} label="One page more" onStep=${read(1)}>+<//></div></div>
    </section>`;
}

function Steps({ log, target, add }) {
  const p = Math.min(1, log.steps / target);
  const trail = 'M10 116 C34 116 40 88 66 86 S96 64 118 58 S144 30 160 20';
  return html`
    <section class="tool" data-perch="log:steps">
      <button class="tool-art" onClick=${() => { sound.tap(); add({ kind: 'steps', amount: 500 }); }} aria-label="Add 500 steps">
        <svg viewBox="0 0 200 140">
          <path class="mount far" d="M12 130 L62 58 L96 104 L146 46 L200 130 Z" />
          <path class="mount" d="M0 130 C36 122 42 94 68 92 S98 70 120 64 S150 34 161 25 C174 40 178 104 200 130 Z" />
          <path class="trail" pathLength="100" d=${trail} />
          <path class="trail on" pathLength="100" d=${trail} style=${`stroke-dasharray:${p * 100} 100`} />
          <g class="walker" style=${`offset-path:path('${trail}');offset-distance:${p * 100}%`}><circle r="7.5" /></g>
          <path class="flag" d="M160 20 V-4 L180 3 L160 11" />
        </svg>
      </button>
      <div class="tool-text"><h2>Steps</h2><p><b>${log.steps.toLocaleString('en-GB')}</b> of ${target.toLocaleString('en-GB')}</p>
        <div class="steps"><${Step} label="500 steps less" onStep=${() => add({ kind: 'steps', amount: -500 })}>−<//><${Step} label="500 steps more" onStep=${() => add({ kind: 'steps', amount: 500 })}>+<//></div></div>
    </section>`;
}

export function Instruments({ ctx }) {
  const { state, today } = ctx;
  const log = logFor(state, today);
  const add = (entry) => ctx.act({ type: 'log', day: today, entry });
  const t = state.targets;
  return html`<div class="tools">
    <${Water} log=${log} target=${t.water} add=${add} />
    <${Sleep} log=${log} target=${t.sleep} add=${add} />
    <${Supplements} log=${log} names=${state.supplements} add=${add} />
    <${Reading} log=${log} target=${t.pages} add=${add} />
    <${Steps} log=${log} target=${t.steps} add=${add} />
  </div>`;
}
