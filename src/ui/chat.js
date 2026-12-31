// A conversation with your AI, with pictures and files. Used for the Chat page and inside each project.
import { html, useEffect, useLayoutEffect, useRef, useState, Icon } from './ui.js';

const { ask, send, pathOf } = window.dayflock;

/** Just enough formatting to read well: bold, `names` and lists. Everything stays plain text to the browser. */
function Words({ text }) {
  const inline = (line) => line.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).map((bit) => (/^\*\*.+\*\*$/.test(bit) ? html`<b>${bit.slice(2, -2)}</b>` : /^`.+`$/.test(bit) ? html`<code>${bit.slice(1, -1)}</code>` : bit));
  return text.split('\n').map((line) => {
    const item = line.match(/^\s*([-*•]|\d+[.)])\s+(.*)/);
    if (item) return html`<p class="is-item"><i>${/\d/.test(item[1]) ? item[1] : '•'}</i><span>${inline(item[2])}</span></p>`;
    return line.trim() ? html`<p>${inline(line.replace(/^#+\s*/, ''))}</p>` : html`<br/>`;
  });
}

const Attached = ({ files, drop }) => files.length > 0 && html`<div class="attached">${files.map((f, i) => html`<span class=${f.kind === 'image' ? 'is-picture' : ''} title=${f.name}>
  ${f.kind === 'image' ? html`<img src=${`app://dayflock/kept/${encodeURIComponent(f.id)}`} alt=${f.name} />` : html`<${Icon} name="file" /><b>${f.name}</b>`}
  ${drop && html`<button onClick=${() => drop(i)} aria-label=${`Take off ${f.name}`}><${Icon} name="close" /></button>`}</span>`)}</div>`;

/** The files Claude made or changed while answering. Press one to open it. */
const Made = ({ files }) => files?.length > 0 && html`<div class="made"><p>${files.length === 1 ? 'File it worked on' : `${files.length} files it worked on`}</p>
  ${files.map((f) => html`<span class="made-file" key=${f.path}><button title=${f.path} onClick=${() => send('open', f.path)}><${Icon} name="file" /><b>${f.name}</b><em>Open</em></button>
    <button class="made-where" title="Show in its folder" aria-label=${`Show ${f.name} in its folder`} onClick=${() => send('reveal', f.path)}><${Icon} name="folder" /></button></span>`)}</div>`;

const MODELS = [['opus', 'Opus', 'Strongest'], ['sonnet', 'Sonnet', 'Quicker'], ['haiku', 'Haiku', 'Quickest']];

/** The button at the top of a chat: which model, a fresh start, and for a project its notes, CLAUDE.md, folder and removal. */
export function ChatMenu({ ctx, thread, project }) {
  const [at, setAt] = useState(null); // where the menu opens, or null when closed
  const [sure, setSure] = useState(null); // 'forget' or 'remove' while waiting for a second press
  const [notes, setNotes] = useState(false);
  const model = ctx.state.settings.model ?? 'opus';
  const close = () => { setAt(null); setSure(null); };
  const run = (fn) => () => { fn(); close(); };
  const twice = (what, fn) => () => (sure === what ? run(fn)() : setSure(what));
  const name = MODELS.find((m) => m[0] === model)?.[1] ?? 'Opus';
  return html`<button class="chat-menu-button" aria-label="Chat options" aria-expanded=${Boolean(at)} onClick=${(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt({ x: r.left, y: r.bottom + 6 }); }}>
      <${Icon} name="menu" /><span>${name}</span></button>
    ${at && html`<div class="veil is-clear chat-menu-veil" style=${`padding:${at.y}px 0 0 ${at.x}px`} onPointerDown=${(e) => e.target === e.currentTarget && close()}>
      <div class="sheet menu chat-menu" role="menu">
        <p class="menu-label">Model</p>
        <div class="menu-models">${MODELS.map(([id, label, about]) => html`<button role="menuitemradio" aria-checked=${model === id} onClick=${() => ctx.act({ type: 'settings', change: { model: id } })}><b>${label}</b><span>${about}</span></button>`)}</div>
        <hr />
        ${project && html`<button role="menuitem" onClick=${run(() => setNotes(true))}>Project notes</button>
          <button role="menuitem" onClick=${run(() => send('brief', project.id))}>Open CLAUDE.md</button>
          <button role="menuitem" title=${project.folder ?? ''} onClick=${run(() => ask('folder', project.id).catch((err) => ctx.say(err.message)))}>${project.folder ? 'Change its folder' : 'Choose its folder'}</button>`}
        <button role="menuitem" class=${sure === 'forget' ? 'is-sure' : ''} onClick=${twice('forget', () => send('forget', thread))}>${sure === 'forget' ? 'Yes, clear the conversation' : 'Start afresh'}</button>
        ${project && html`<button role="menuitem" class=${sure === 'remove' ? 'is-sure' : ''} onClick=${twice('remove', () => ctx.act({ type: 'project/remove', id: project.id }))}>${sure === 'remove' ? 'Yes, remove the project' : 'Remove project'}</button>`}
      </div></div>`}
    ${notes && html`<${Notes} ctx=${ctx} project=${project} close=${() => setNotes(false)} />`}`;
}

/** The project's notes: what Claude is told about it each time a conversation opens. */
function Notes({ ctx, project, close }) {
  const [text, setText] = useState(project.note);
  const done = () => { if (text !== project.note) ctx.act({ type: 'project/save', project: { id: project.id, note: text } }); close(); };
  useEffect(() => { const esc = (e) => e.key === 'Escape' && done(); addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); });
  return html`<div class="veil" onPointerDown=${(e) => e.target === e.currentTarget && done()}><div class="sheet notes-sheet" role="dialog" aria-label=${`Notes for ${project.name}`}>
    <button class="slip-close" onClick=${done} aria-label="Close"><${Icon} name="close" /></button><h1>${project.name} notes</h1>
    <p class="hint">Claude reads these each time a conversation here starts.</p>
    <textarea value=${text} onInput=${(e) => setText(e.target.value)} placeholder="Ideas, links, decisions" aria-label="Notes"></textarea></div></div>`;
}

/** Claude wants to do something on this computer. It waits until you answer. */
function Approval({ item }) {
  const answer = (value) => send('approve', { id: item.id, ...value });
  const [picked, setPicked] = useState({});
  if (item.questions) {
    const ready = item.questions.every((q) => picked[q.question]);
    const pick = (q, label) => setPicked({ ...picked, [q.question]: q.multiSelect && picked[q.question] ? (picked[q.question].split(', ').includes(label) ? picked[q.question].split(', ').filter((l) => l !== label).join(', ') : `${picked[q.question]}, ${label}`) : label });
    return html`<div class="approval">${item.questions.map((q) => html`<p class="approval-title">${q.question}</p>
      <div class="choices">${q.options.map((o) => html`<button aria-pressed=${(picked[q.question] ?? '').split(', ').includes(o.label)} onClick=${() => pick(q, o.label)}><b>${o.label}</b>${o.description && html`<span>${o.description}</span>`}</button>`)}</div>`)}
      <div class="approval-end"><button class="solid" disabled=${!ready} onClick=${() => answer({ answers: picked })}>Send</button><button class="plain" onClick=${() => answer({ ok: false, why: 'The person would rather say it in their own words.' })}>Skip</button></div></div>`;
  }
  return html`<div class="approval" role="alertdialog" aria-label=${item.title}>
    <p class="approval-title">${item.title}</p>${item.why && html`<p>${item.why}</p>`}
    <pre>${item.detail}</pre>
    <div class="approval-end"><button class="solid" onClick=${() => answer({ ok: true })}>Allow</button>
      <button class="chip" title="Commands, edits and everything else in this project, until Dayflock closes" onClick=${() => answer({ ok: true, everything: true })}>Allow all</button>
      ${item.edits && html`<button class="plain" onClick=${() => answer({ ok: true, always: true })}>Allow all edits only</button>`}
      <button class="plain" onClick=${() => answer({ ok: false })}>No</button></div></div>`;
}

export function Chat({ ctx, thread, hint, children }) {
  const list = ctx.chats[thread] ?? [];
  const doing = ctx.doing[thread];
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const [over, setOver] = useState(false);
  const box = useRef();
  const roll = useRef();
  useEffect(() => { ctx.focusBox.current = () => box.current?.focus(); }, []);
  // Follow the newest message, unless the person has scrolled up to read.
  const near = useRef(true);
  useLayoutEffect(() => { if (near.current && roll.current) roll.current.scrollTop = roll.current.scrollHeight; }, [list.length, doing?.step, doing?.asks?.length, ctx.words]);
  useLayoutEffect(() => { near.current = true; if (roll.current) roll.current.scrollTop = roll.current.scrollHeight; }, [thread]);
  useLayoutEffect(() => { const b = box.current; if (b) { b.style.height = 'auto'; b.style.height = `${b.scrollHeight}px`; } }, [text]);

  const add = async (wanted) => {
    try { const got = await ask('attach', wanted); setFiles((now) => [...now, ...got].slice(0, 10)); } catch (err) { ctx.say(err.message); }
  };
  const take = async (picked) => add(await Promise.all([...picked].map(async (f) => { const path = pathOf(f); return path ? { path } : { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }; })));
  const go = () => {
    if (!text.trim() && !files.length) return;
    near.current = true;
    send('talk', { thread, text: text.trim(), files });
    setText('');
    setFiles([]);
  };
  // Spoken words land here while this chat is open, and leave with the typed text and the pictures.
  const latest = useRef();
  latest.current = (spoken) => {
    const all = `${text.trim()} ${spoken}`.trim();
    if (!all && !files.length) return;
    near.current = true;
    send('talk', { thread, text: all, files });
    setText('');
    setFiles([]);
  };
  useEffect(() => {
    const mine = (spoken) => latest.current(spoken);
    ctx.chatSend = mine;
    return () => { if (ctx.chatSend === mine) ctx.chatSend = null; };
  }, [thread]);
  const keys = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } };
  const paste = (e) => { if (e.clipboardData.files.length) { e.preventDefault(); take(e.clipboardData.files); } };
  const drop = (e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); };
  const hearing = ctx.live.listening || ctx.reading;

  return html`<section class=${`card chat ${over ? 'is-over' : ''}`} data-glass="pane" onDragOver=${(e) => { e.preventDefault(); setOver(true); }} onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }} onDrop=${drop}>
    ${children}
    <div class="chat-roll" ref=${roll} onScroll=${(e) => { const r = e.currentTarget; near.current = r.scrollHeight - r.scrollTop - r.clientHeight < 60; }} aria-live="polite">
      ${!list.length && !doing && html`<p class="hint chat-empty">${hint}</p>`}
      ${list.map((m) => html`<div key=${m.id} class=${`message is-${m.who} ${m.bad ? 'is-bad' : ''}`}>
        <${Attached} files=${m.files ?? []} />${m.text && (m.who === 'you' ? html`<p>${m.text}</p>` : html`<${Words} text=${m.text} />`)}<${Made} files=${m.made} /></div>`)}
      ${(doing?.asks ?? []).map((item) => html`<${Approval} key=${item.id} item=${item} />`)}
      ${doing && !doing.asks?.length && html`<p class="chat-step">${doing.step}<i></i><i></i><i></i></p>`}
    </div>
    <div class="compose">
      <${Attached} files=${files} drop=${(i) => setFiles(files.filter((_, k) => k !== i))} />
      <div class="compose-line">
      <button class=${`round compose-mic ${ctx.live.listening ? 'is-on' : ''}`} onClick=${ctx.talk} aria-pressed=${ctx.live.listening} aria-label=${ctx.live.listening ? 'Stop listening' : 'Talk'} title=${ctx.live.listening ? 'Stop listening (space)' : 'Talk (space)'}><${Icon} name=${ctx.live.listening ? 'stop' : 'mic'} /></button>
      ${hearing ? html`<p class="compose-words">${ctx.words || 'I’m listening'}</p>`
    : html`<textarea ref=${box} rows="1" value=${text} onInput=${(e) => setText(e.target.value)} onKeyDown=${keys} onPaste=${paste} placeholder="Talk, type, or paste text and pictures" aria-label="Message"></textarea>`}
      </div>
      <div class="compose-end">
        ${doing && html`<button class="chip" onClick=${() => send('stop', thread)}>Stop</button>`}
        <button class="round is-send" aria-label="Send" disabled=${!text.trim() && !files.length} onClick=${go}><${Icon} name="up" /></button>
      </div>
    </div>
  </section>`;
}

export function ChatPage({ ctx }) {
  if (ctx.state.settings.ai === 'off') return html`<div class="page chat-page"><section class="card chat-choose" data-glass="pane">
    <h1>Talk to Claude</h1><p>Right now Dayflock sorts what you say with its own rules. With Claude you can talk things through here, with pictures and files. It uses Claude Code on this computer.</p>
    <div><button class="solid" onClick=${() => ctx.act({ type: 'settings', change: { ai: 'claude' } })}>Use my Claude</button></div></section></div>`;
  return html`<div class="page chat-page"><${Chat} ctx=${ctx} thread="main" hint="Ask anything about your days, or tell it what to change. Paste a screenshot, or drop a file here.">
    <header><${ChatMenu} ctx=${ctx} thread="main" /></header><//></div>`;
}
