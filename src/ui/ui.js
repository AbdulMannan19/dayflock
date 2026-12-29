export { html, render, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../../node_modules/htm/preact/standalone.module.js';
import { html } from '../../node_modules/htm/preact/standalone.module.js';

export const COLOURS = {
  body: '#ff8f63', mind: '#b9a2ff', growth: '#74bdf5', work: '#ffd062', money: '#6fd6b4', home: '#a8d672', people: '#ff86a6', fun: '#f3a0f0',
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
  sky: 'M3 18h18M6 18a6 6 0 0 1 12 0M12 5v3M4.8 8.6l2 2M19.2 8.6l-2 2',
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

/** Rolling hills as one flat paper-cut layer. */
function hill(seed, base, height, points) {
  const y = (i) => base - height * (0.5 + 0.5 * Math.sin(seed * 7.3 + i * 1.7) * Math.cos(seed * 2.1 + i * 0.9));
  let d = `M0 100 L0 ${y(0)}`;
  for (let i = 0; i < points; i++) {
    const x0 = (i / points) * 100;
    const x1 = ((i + 1) / points) * 100;
    const m = (x0 + x1) / 2;
    d += ` C${m} ${y(i)} ${m} ${y(i + 1)} ${x1} ${y(i + 1)}`;
  }
  return `${d} L100 100 Z`;
}

export const Hills = ({ seed = 1, wide = 2 }) => html`
  <div class="hills" aria-hidden="true">
    ${[1, 2, 3, 4].map((n) => html`<svg class=${`hill hill-${n}`} viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d=${hill(seed + n * 3.1, 92, 88, 3 + n * wide)} /></svg>`)}
  </div>`;
