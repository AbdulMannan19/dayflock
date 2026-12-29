// The wide screen: sky, sun and the ground with your instruments.
import { html, useEffect, useRef, useState, Bird, Hills, Icon, COLOURS } from './ui.js';
import { Instruments } from './instruments.js';
import { Notes, Rays, Week, Year, planYear } from './views.js';
import { HORIZON } from './geometry.js';
import { SKIES } from './skies.js';

const TRY = [
  'Dentist Tuesday at 4pm',
  'I drank two glasses of water',
];
export const LONG_TRY = 'Okay so tomorrow I have the dentist at 4pm and dinner with Sam at 8. Remind me to film the new reel today at 5. '
  + 'Gym every Friday at 6pm. I drank two glasses of water and I slept seven and a half hours. This year I want to run a marathon. Buy milk and eggs.';

function Transcript({ ctx }) {
  const { dump, words, live } = ctx;
  if (dump) {
    // Mark the words each bird came from, in the order they were said.
    let at = 0;
    const out = [];
    dump.results.forEach((r, i) => {
      const k = dump.text.indexOf(r.source, at);
      if (k < 0) return;
      if (k > at) out.push(dump.text.slice(at, k));
      out.push(html`<mark data-seg=${i} class=${ctx.lifted.has(i) ? 'is-gone' : ''} style=${`--c:${COLOURS[dump.arrivals?.[i]?.area]}`}>${r.source}</mark>`);
      at = k + r.source.length;
    });
    out.push(dump.text.slice(at));
    return html`<p class="said" style=${sizeFor(dump.text)}>${out}</p>`;
  }
  const loading = live.voice.status === 'loading';
  return html`<div>
    <p class=${`said ${words ? '' : 'is-waiting'}`} style=${sizeFor(words)} aria-live="polite">${words || 'I’m listening'}</p>
    <p class="said-hint">${loading ? `Getting your voice ready, ${Math.round(live.voice.progress * 100)}%. Keep talking, nothing is lost.` : 'Press space when you’re done'}</p>
  </div>`;
}

const sizeFor = (text) => `font-size:${text.length < 40 ? 6.4 : text.length < 100 ? 4.8 : text.length < 200 ? 3.7 : text.length < 330 ? 3 : 2.4}rem`;

function Hero({ ctx }) {
  const { live, dump } = ctx;
  const [text, setText] = useState('');
  const box = useRef();
  useEffect(() => { ctx.focusBox.current = () => box.current?.focus(); }, []);
  const send = (e) => { e.preventDefault(); if (text.trim()) { ctx.dumpText(text.trim()); setText(''); box.current?.blur(); } };
  if (live.listening || dump || ctx.reading) {
    return html`<div class="hero is-talk">
      ${ctx.reading && !dump ? html`<div><p class="said" style=${sizeFor(ctx.words)}>${ctx.words}</p><p class="said-hint">Sorting it out</p></div>` : html`<${Transcript} ctx=${ctx} />`}
    </div>`;
  }
  return html`
    <div class="hero">
      <h1>Say it all<br/>out loud</h1>
      <p class="lead">Press space and talk. Each thing you say flies to its place.</p>
      <form class="type" onSubmit=${send}>
        <input ref=${box} value=${text} onInput=${(e) => setText(e.target.value)} placeholder="Or type it here" aria-label="Type your plans" />
        <button aria-label="Add"><${Icon} name="plus" /></button>
      </form>
      <div class="tries">
        ${TRY.map((t) => html`<button key=${t} onClick=${() => ctx.perform(t)}>${t}</button>`)}
        <button onClick=${() => ctx.perform(LONG_TRY)}>A whole ramble</button>
      </div>
    </div>`;
}

function Menu({ ctx, close }) {
  const { state, fullscreen, screens } = ctx;
  const run = (fn) => () => { fn(); close(); };
  return html`
    <div class="veil is-clear" onPointerDown=${(e) => e.target === e.currentTarget && close()}>
      <div class="slip menu" role="menu">
        <button role="menuitem" onClick=${run(() => window.dayflock.send('fullscreen'))}>${fullscreen ? 'Leave full screen' : 'Go full screen'}<kbd>F11</kbd></button>
        ${screens > 2 && html`<button role="menuitem" onClick=${run(() => ctx.act({ type: 'settings', change: { third: !state.settings.third } }))}>${state.settings.third ? 'Turn off the extra screen' : 'Use the extra screen too'}</button>`}
        <button role="menuitem" onClick=${run(() => ctx.act({ type: 'example' }))}>Load the example day</button>
        <button role="menuitem" onClick=${run(() => ctx.act({ type: 'fresh' }))}>Clear everything</button>
        <button role="menuitem" onClick=${run(() => window.dayflock.send('quit'))}>Quit Dayflock<kbd>Ctrl Q</kbd></button>
      </div>
    </div>`;
}

export function MainPane({ ctx }) {
  const { state, live, now, toast } = ctx;
  const [menu, setMenu] = useState(false);
  const view = live.view;
  const tabs = [['today', 'Today'], ['week', 'Week'], ['year', String(planYear(now))], ['notes', 'Notes']];
  const settings = (change) => ctx.act({ type: 'settings', change });
  const names = Object.keys(SKIES);
  const nextSky = names[(names.indexOf(state.settings.sky) + 1) % names.length];
  return html`
    <main class=${`wide view-${view} ${live.listening ? 'is-listening' : ''}`} style=${`--horizon:${HORIZON[view] * 100}%`}>
      ${view === 'year' && html`<${Rays} ctx=${ctx} />`}
      ${view === 'today' && html`<${Hero} ctx=${ctx} />`}
      ${view === 'year' && html`<${Year} ctx=${ctx} />`}
      <div class="ground"><${Hills} seed=${2} /><div class="ground-in">
        ${view === 'today' && html`<${Instruments} ctx=${ctx} />`}
        ${view === 'week' && html`<${Week} ctx=${ctx} />`}
        ${view === 'notes' && html`<${Notes} ctx=${ctx} />`}
        ${view === 'year' && html`<p class="ground-line">Drag a ray to show how that part of life is going.</p>`}
      </div></div>
      <button class="sun" onClick=${ctx.talk} aria-pressed=${live.listening} aria-label=${live.listening ? 'Stop listening' : 'Start talking'}><${Icon} name=${live.listening ? 'stop' : 'mic'} /></button>
      <header class="bar">
        <div class="brand"><${Bird} area="work" /><span>Dayflock</span>
          ${state.example && view === 'today' && html`<p class="example">Example day. <button class="plain" onClick=${() => ctx.act({ type: 'fresh' })}>Start empty</button></p>`}</div>
        <nav>${tabs.map(([id, name]) => html`<button key=${id} data-perch=${`tab:${id}`} aria-current=${view === id ? 'page' : undefined} onClick=${() => window.dayflock.send('view', id)}>${name}</button>`)}</nav>
        <div class="bar-end">
          <button class="round" title="Change the sky (T)" aria-label=${`Change the sky to ${nextSky}`} onClick=${() => settings({ sky: nextSky })}><${Icon} name="sky" /></button>
          <button class="round" title="Sound (M)" aria-label=${state.settings.sound ? 'Turn sound off' : 'Turn sound on'} onClick=${() => settings({ sound: !state.settings.sound })}><${Icon} name=${state.settings.sound ? 'loud' : 'quiet'} /></button>
          <button class="round" title="Menu" aria-label="Menu" onClick=${() => setMenu(true)}><${Icon} name="menu" /></button>
        </div>
      </header>
      ${menu && html`<${Menu} ctx=${ctx} close=${() => setMenu(false)} />`}
      ${toast && html`<div class="toast" role="status"><span>${toast.text}</span>${toast.undo && html`<button onClick=${() => window.dayflock.send('undo')}>Undo</button>`}</div>`}
    </main>`;
}
