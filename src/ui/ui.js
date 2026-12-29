export { html, render, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../../node_modules/htm/preact/standalone.module.js';
import { html } from '../../node_modules/htm/preact/standalone.module.js';

export const COLOURS = {
  body: '#ff9d7e', mind: '#c4b6ff', growth: '#86ccff', work: '#ffd983', money: '#74dfc0', home: '#b9e283', people: '#ff9bb8', fun: '#f0aef2',
};

/** A small bird sitting still, seen from the side. Its feet touch the bottom edge. */
export const Bird = ({ area, class: cls = '' }) => html`
  <svg class=${`bird ${cls}`} viewBox="0 0 44 38" aria-hidden="true">
    <path class="bird-legs" d="M20 28 L19 38 M25 27.5 L25 38" />
    <path class="bird-body" d="M4 24 C8 14 16 9 23 9.5 C24 5 28 2.6 32.5 3.4 C36 4 38 6.4 38.4 9.2 L43.6 11 L38.2 13 C37.6 21 31 29 20.5 29.4 C15 29.6 12 28.6 9 30.4 L0.6 36.4 Z" />
    <path fill=${COLOURS[area] ?? '#ffd166'} d="M37 13.6 C36 21 30 27.4 21.6 28 C25 24 26.4 17.6 28.6 13.4 C31 14.8 34.4 14.8 37 13.6 Z" />
    <path class="bird-wing" d="M23.5 12.4 C25 19 19 25.4 5.6 28 C9 21 14 14.6 23.5 12.4 Z" />
    <circle cx="33.4" cy="8.4" r="1.35" fill="#fff4dd" />
  </svg>`;

/** Bold single-weight icons drawn for Dayflock. */
const PATHS = {
  mic: 'M12 3.2a3.3 3.3 0 0 1 3.3 3.3v5a3.3 3.3 0 0 1-6.6 0v-5A3.3 3.3 0 0 1 12 3.2ZM5.6 11.2a6.4 6.4 0 0 0 12.8 0M12 17.8V21',
  stop: 'M7.5 7.5h9v9h-9Z',
  sky: 'M4 5.5h16v13H4ZM4.5 16l4.6-5 3.6 3.8 2.6-2.4 4.2 4M15.6 9.2h.01',
  loud: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5ZM15.5 9.2a4 4 0 0 1 0 5.6M18 6.8a7.4 7.4 0 0 1 0 10.4',
  quiet: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5ZM16 9.8l4.4 4.4M20.4 9.8 16 14.2',
  menu: 'M4 7h16M4 12h16M4 17h10',
  plus: 'M12 5.5v13M5.5 12h13',
  minus: 'M5.5 12h13',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  back: 'M14.5 5.5 8 12l6.5 6.5',
  next: 'M9.5 5.5 16 12l-6.5 6.5',
  check: 'M5.5 12.6l4.4 4.4 8.8-9.6',
};
export const Icon = ({ name }) => html`<svg class=${`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;

/** The last seven days as small bars. Today is the bright one. */
export const WeekBars = ({ days, value, target, label }) => {
  const top = Math.max(target * 1.15, ...days.map(value));
  return html`<div class="bars" role="img" aria-label=${label}>${days.map((d, i) => html`
    <span class=${i === days.length - 1 ? 'is-now' : ''}><i style=${`height:calc((100% - var(--foot)) * ${Math.max(0.03, value(d) / top)})`}></i><b>${'SMTWTFS'[new Date(`${d}T12:00`).getDay()]}</b></span>`)}
    <em style=${`bottom:calc(var(--foot) + (100% - var(--foot)) * ${target / top})`}></em></div>`;
};

/** A full circle that fills up. */
export const Ring = ({ part, children }) => html`<div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true">
  <circle cx="50" cy="50" r="44" /><circle class="ring-on" cx="50" cy="50" r="44" pathLength="100" style=${`stroke-dasharray:${part * 100} 100`} /></svg><div>${children}</div></div>`;
