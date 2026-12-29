// Dragging a plan, including off the edge of one monitor and onto the other.
import { niceTime, toMinutes, toTime } from '../shared/dates.mjs';

let active = null;

export function startDrag(e, item, from, onClick) {
  if (e.button !== 0) return;
  e.preventDefault();
  const el = e.currentTarget;
  const x0 = e.clientX;
  const y0 = e.clientY;
  el.setPointerCapture(e.pointerId);
  const send = (phase, ev) => window.dayflock.send('drag', { phase, id: item.id, title: item.title, area: item.area, from,
    x: window.paneOrigin().x + ev.clientX, y: window.paneOrigin().y + ev.clientY });
  const move = (ev) => {
    if (!active && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 7) { active = item.id; send('start', ev); } else if (active && window.dayflockTest) send('move', ev);
  };
  const done = (phase) => (ev) => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', cancel);
    if (active) { active = null; send(phase, ev); } else if (phase === 'end') onClick?.(ev);
  };
  const up = done('end');
  const cancel = done('cancel');
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
}

/** What a drop at this point would mean, or null if nothing here takes it. */
export function dropAt(x, y) {
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
  const el = document.elementsFromPoint(x, y).find((n) => n.dataset?.drop);
  if (!el) return null;
  const { drop: date, h0, h1, untimed } = el.dataset;
  if (untimed) return { date, time: null, label: 'Any time' };
  if (h0 === undefined) return { date, label: 'This day, same time' };
  const r = el.getBoundingClientRect();
  const mins = Math.round((Number(h0) * 60 + ((y - r.top) / r.height) * (h1 - h0) * 60) / 15) * 15;
  const time = toTime(Math.max(h0 * 60, Math.min(h1 * 60 - 15, mins)));
  return { date, time, label: niceTime(time) };
}

export const endOf = (item) => toMinutes(item.time) + Math.max(item.mins ?? 45, 55);
