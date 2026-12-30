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
  const picker = useRef();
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
  const shot = async () => { try { const got = await ask('screenshot'); setFiles((now) => [...now, got]); } catch (err) { ctx.say(err.message); } };
  const go = () => {
    if (!text.trim() && !files.length) return;
    near.current = true;
    send('talk', { thread, text: text.trim(), files });
    setText('');
    setFiles([]);
  };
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
      ${hearing ? html`<p class="compose-words">${ctx.words || 'I’m listening'}</p>`
    : html`<textarea ref=${box} rows="1" value=${text} onInput=${(e) => setText(e.target.value)} onKeyDown=${keys} onPaste=${paste} placeholder="Press space and talk, or type here" aria-label="Message"></textarea>`}
      <div class="compose-end">
        <button class="round" title="Add files" aria-label="Add files" onClick=${() => picker.current.click()}><${Icon} name="clip" /></button>
        <button class="round" title="Take a screenshot of what is behind Dayflock" aria-label="Take a screenshot" onClick=${shot}><${Icon} name="shot" /></button>
        <input ref=${picker} type="file" multiple hidden onChange=${(e) => { take(e.target.files); e.target.value = ''; }} />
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
    <header><h2>Claude</h2>${(ctx.chats.main ?? []).length > 0 && html`<button class="tab" onClick=${() => send('forget', 'main')}>Start afresh</button>`}</header><//></div>`;
}
