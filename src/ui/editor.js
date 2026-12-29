import { html, useEffect, useRef, useState, COLOURS, Icon } from './ui.js';
import { AREAS } from '../shared/state.mjs';

const REPEATS = [['', 'Does not repeat'], ['daily', 'Every day'], ['weekdays', 'Every weekday'], ['weekly', 'Every week']];

/** Change or delete one plan. Saves as you go through the Save button only. */
export function Editor({ item, day, act, close }) {
  const [draft, setDraft] = useState({ title: item.title, date: item.repeat ? item.date : day, time: item.time ?? '', repeat: item.repeat ?? '', area: item.area });
  const first = useRef();
  useEffect(() => { first.current?.focus(); first.current?.select(); }, []);
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value });
  const save = (e) => {
    e.preventDefault();
    if (!draft.title.trim() || !draft.date) return;
    act({ type: 'item/edit', id: item.id, change: { ...draft, title: draft.title.trim(), time: draft.time || null, repeat: draft.repeat || null } });
    close();
  };
  return html`
    <div class="veil" onPointerDown=${(e) => e.target === e.currentTarget && close()}>
      <form class="sheet editor" onSubmit=${save} role="dialog" aria-label="Edit plan">
        <button type="button" class="slip-close" onClick=${close} aria-label="Close"><${Icon} name="close" /></button>
        <input ref=${first} class="editor-title" value=${draft.title} onInput=${set('title')} aria-label="What" />
        <div class="editor-row">
          <label>Day<input type="date" value=${draft.date} onInput=${set('date')} required /></label>
          <label>Time<input type="time" value=${draft.time} onInput=${set('time')} /></label>
        </div>
        <label>Repeat<select value=${draft.repeat} onChange=${set('repeat')}>${REPEATS.map(([v, n]) => html`<option value=${v}>${n}</option>`)}</select></label>
        <div class="editor-areas" role="radiogroup" aria-label="Part of life">
          ${AREAS.map((a) => html`<button type="button" role="radio" aria-checked=${draft.area === a.id} style=${`--c:${COLOURS[a.id]}`}
            onClick=${() => setDraft({ ...draft, area: a.id })}>${a.name}</button>`)}
        </div>
        <div class="editor-end">
          <button type="button" class="plain" onClick=${() => { act({ type: 'item/remove', id: item.id }); close(); }}>Delete${item.repeat ? ' all repeats' : ''}</button>
          <button class="solid">Save</button>
        </div>
      </form>
    </div>`;
}
