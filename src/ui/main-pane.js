// The wide screen: sky, sun and the ground with your instruments.
import { html, useEffect, useRef, useState, Bird, Icon, COLOURS } from './ui.js';
import { Instruments } from './instruments.js';
import { Notes, Week, Year, planYear } from './views.js';
import { ChatPage } from './chat.js';
import { Projects } from './projects.js';
import { Settings } from './settings.js';
import { nextSky, SKIES } from './skies.js';
import { isDone, itemsOn } from '../shared/state.mjs';
import { DAY_NAMES, MONTH_NAMES, addDays, niceTime, toMinutes } from '../shared/dates.mjs';
import * as sound from './sound.js';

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

const sizeFor = (text) => `font-size:${text.length < 40 ? 6 : text.length < 100 ? 4.2 : text.length < 200 ? 3.2 : text.length < 330 ? 2.65 : 2.1}rem`;

/** The largest text that fits between the top bar and the cards, going by a rough count of lines. */
const answerSize = (text) => {
  const lines = (rem) => text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil((l.length * rem * 0.53) / 47)), 0);
  return `font-size:${[4.2, 3.2, 2.65, 2.1, 1.8].find((rem) => lines(rem) * rem * 1.24 <= 14.6) ?? 1.55}rem`;
};

function Hero({ ctx }) {
  const { live, dump } = ctx;
  const [text, setText] = useState('');
  const box = useRef();
  useEffect(() => { ctx.focusBox.current = () => box.current?.focus(); }, []);
  const send = (e) => { e.preventDefault(); if (text.trim()) { ctx.dumpText(text.trim()); setText(''); box.current?.blur(); } };
  if (ctx.chat && !live.listening && !ctx.reading) {
    const { said, step, answer } = ctx.chat;
    return html`<div class="hero is-talk is-chat">
      <p class="chat-said">${said}</p>
      ${answer ? html`<p class="said chat-answer" role="status" style=${answerSize(answer)}>${answer}</p><p class="said-hint">Press space to reply, or <button class="plain" onClick=${ctx.clearDump}>close</button>. <button class="plain" onClick=${() => window.dayflock.send('view', 'chat')}>See the whole chat</button></p>`
    : html`<p class="said-hint chat-step" role="status">${step}<i></i><i></i><i></i></p>`}
    </div>`;
  }
  if (live.listening || dump || ctx.reading) {
    return html`<div class="hero is-talk">
      ${ctx.reading && !dump ? html`<div><p class="said" style=${sizeFor(ctx.words)}>${ctx.words}</p><p class="said-hint">${ctx.state.settings.ai === 'claude' ? 'Passing it to Claude' : 'Sorting it out'}</p></div>` : html`<${Transcript} ctx=${ctx} />`}
    </div>`;
  }
  return html`
    <div class="hero">
      <p class="date">${DAY_NAMES[ctx.now.getDay()]} ${ctx.now.getDate()} ${MONTH_NAMES[ctx.now.getMonth()]}</p>
      <h1>Say it all<br/>out loud</h1>
      <p class="lead">${ctx.state.settings.ai === 'claude' ? 'Press space and talk to Claude.' : 'Press space and talk. Each thought flies to its place.'}</p>
      <form class="type" data-glass="thin" onSubmit=${send}>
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
      <div class="sheet menu" role="menu">
        <button role="menuitem" onClick=${run(() => window.dayflock.send('fullscreen'))}>${fullscreen ? 'Leave full screen' : 'Go full screen'}<kbd>F11</kbd></button>
        ${screens > 2 && html`<button role="menuitem" onClick=${run(() => ctx.act({ type: 'settings', change: { third: !state.settings.third } }))}>${state.settings.third ? 'Turn off the extra screen' : 'Use the extra screen too'}</button>`}
        ${screens > 1 && html`<button role="menuitem" onClick=${run(() => ctx.act({ type: 'settings', change: { screens: state.settings.screens === 'auto' ? 'tall' : 'auto' } }))}>${state.settings.screens === 'auto' ? 'Use only the vertical monitor' : 'Use both monitors'}</button>`}
        <button role="menuitem" onClick=${run(() => ctx.openSettings())}>Settings</button>
        <button role="menuitem" onClick=${run(() => ctx.act({ type: 'settings', change: { ai: state.settings.ai === 'off' ? 'claude' : 'off' } }))}>${state.settings.ai === 'off' ? 'Talk to Claude' : 'Stop talking to Claude'}</button>
        ${state.settings.ai === 'off' && html`<button role="menuitem" onClick=${run(() => window.dayflock.send('connect'))}>Connect your AI</button>`}
        <button role="menuitem" onClick=${run(() => ctx.act({ type: 'example' }))}>Load the example day</button>
        <button role="menuitem" onClick=${run(() => ctx.act({ type: 'fresh' }))}>Clear everything</button>
        <button role="menuitem" onClick=${run(() => window.dayflock.send('quit'))}>Quit Dayflock<kbd>Ctrl Q</kbd></button>
      </div>
    </div>`;
}

const until = (mins) => (mins <= 0 ? 'now' : mins < 60 ? `in ${mins} min` : `in ${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ''}`);

function Next({ ctx }) {
  const { state, today, now } = ctx;
  const mins = now.getHours() * 60 + now.getMinutes();
  const left = itemsOn(state, today).filter((i) => i.time && !isDone(i, today) && toMinutes(i.time) >= mins - 15).map((i) => ({ ...i, on: 'today', wait: until(toMinutes(i.time) - mins) }));
  const later = itemsOn(state, addDays(today, 1)).filter((i) => i.time).map((i) => ({ ...i, on: 'tomorrow', wait: 'tomorrow' }));
  const [first, ...rest] = [...left, ...later].slice(0, 4);
  return html`<section class="card next" data-glass="pane">
    <header><h2>Next up</h2>${first && html`<span class="tab">${first.wait}</span>`}</header>
    ${first ? html`<p class="next-first" style=${`--c:${COLOURS[first.area]}`}><b>${first.title}</b><span>${niceTime(first.time)}</span></p>
      <ul>${rest.map((i) => html`<li style=${`--c:${COLOURS[i.area]}`}><i></i><b>${i.title}</b><span>${i.on === 'tomorrow' ? 'tomorrow, ' : ''}${niceTime(i.time)}</span></li>`)}</ul>`
    : html`<p class="hint">Nothing planned. Say what is coming up.</p>`}
  </section>`;
}

function Aims({ ctx }) {
  const { state, now } = ctx;
  const done = state.goals.filter((g) => g.done).length;
  const list = [...state.goals].reverse().sort((a, b) => a.done - b.done).slice(0, 3);
  return html`<section class="card aims" data-glass="pane">
    <header><h2>${planYear(now)}</h2>${state.goals.length > 0 && html`<span class="tab">${done} of ${state.goals.length} reached</span>`}</header>
    <ul>${list.map((g) => html`<li key=${g.id} data-perch=${`goal:${g.id}`} class=${`${g.done ? 'is-done' : ''} ${ctx.incoming.has(g.id) ? 'is-coming' : ''}`} style=${`--c:${COLOURS[g.area]}`}>
      <button class="tick-box" aria-pressed=${g.done} aria-label=${`Reached: ${g.title}`} onClick=${() => { sound.tap(); ctx.act({ type: 'goal/toggle', id: g.id }); }}>${g.done && html`<${Icon} name="check" />`}</button>
      <b>${g.title}</b></li>`)}
      ${!list.length && html`<li class="hint">Say “this year I want to…”</li>`}</ul>
  </section>`;
}

export function MainPane({ ctx }) {
  const { state, live, now, toast } = ctx;
  const [menu, setMenu] = useState(false);
  const [settingsOpen, setSettings] = useState(false);
  ctx.openSettings = () => setSettings(true);
  const marked = { chat: live.news.includes('main'), projects: live.news.some((t) => t !== 'main') || state.projects.some((p) => ctx.doing[p.id]?.asks?.length) };
  const view = live.view;
  const tabs = [['today', 'Today'], ['week', 'Week'], ['year', String(planYear(now))], ['notes', 'Notes'], ['projects', 'Projects'], ['chat', 'Chat']];
  const settings = (change) => ctx.act({ type: 'settings', change });
  const after = nextSky(ctx.sky);
  return html`
    <main class=${`wide view-${view} ${live.listening ? 'is-listening' : ''}`}>
      <header class="bar">
        <div class="brand"><${Bird} area="growth" /><span>Dayflock</span>
          ${state.example && view === 'today' && html`<p class="example">Example day. <button class="plain" onClick=${() => ctx.act({ type: 'fresh' })}>Start empty</button></p>`}</div>
        <nav data-glass="thin">${tabs.map(([id, name]) => html`<button key=${id} data-perch=${`tab:${id}`} aria-current=${view === id ? 'page' : undefined} onClick=${() => { if (id === 'projects' && view === id) window.dayflock.send('project', null); window.dayflock.send('view', id); }}>${name}${marked[id] && html`<i class="mark-new"></i>`}</button>`)}</nav>
        <div class="bar-end" data-glass="thin">
          <button class="round" title="Change the wallpaper (T)" aria-label=${`Change the wallpaper to ${SKIES[after].name}`} onClick=${() => settings({ sky: after })}><${Icon} name="sky" /></button>
          <button class="round" title="Sound (M)" aria-label=${state.settings.sound ? 'Turn sound off' : 'Turn sound on'} onClick=${() => settings({ sound: !state.settings.sound })}><${Icon} name=${state.settings.sound ? 'loud' : 'quiet'} /></button>
          <button class="round" title="Menu" aria-label="Menu" onClick=${() => setMenu(true)}><${Icon} name="menu" /></button>
        </div>
      </header>
      ${view === 'today' && html`<${Hero} ctx=${ctx} />
        <aside class="side"><${Next} ctx=${ctx} /><${Aims} ctx=${ctx} /></aside>
        <${Instruments} ctx=${ctx} />`}
      ${view === 'week' && html`<${Week} ctx=${ctx} />`}
      ${view === 'year' && html`<${Year} ctx=${ctx} />`}
      ${view === 'notes' && html`<${Notes} ctx=${ctx} />`}
      ${view === 'projects' && html`<${Projects} ctx=${ctx} />`}
      ${view === 'chat' && html`<${ChatPage} ctx=${ctx} />`}
      <button class="orb" onClick=${ctx.talk} aria-pressed=${live.listening} aria-label=${live.listening ? 'Stop listening' : 'Start talking'}><${Icon} name=${live.listening ? 'stop' : 'mic'} /></button>
      ${menu && html`<${Menu} ctx=${ctx} close=${() => setMenu(false)} />`}
      ${settingsOpen && html`<${Settings} ctx=${ctx} close=${() => setSettings(false)} />`}
      ${toast && html`<div class="toast" role="status"><span>${toast.text}</span>${toast.undo && html`<button onClick=${() => window.dayflock.send('undo')}>Undo</button>`}</div>`}
    </main>`;
}
