// Everything that moves is a function of the shared clock and of desktop coordinates,
// so each monitor can draw its own part and the picture still lines up.

export const clock = () => performance.timeOrigin + performance.now();
export const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

export const VIEW_TIME = 1100;
export const paneOf = (world, role) => world.find((p) => p.role === role);

/** The unit every size is built from: 16 px on a 2048 by 1152 main screen. */
export const unitFor = (role, w, h) => {
  if (role === 'main') return Math.max(7, Math.min(w / 128, h / 72));
  if (role === 'day') return Math.max(9.5, Math.min(w / 60, h / 112));
  return Math.max(8, Math.min(w / 44, h / 130));
};

/** True when the day screen is to the right of the main one. */
export const isFlipped = (world) => {
  const main = paneOf(world, 'main');
  const day = paneOf(world, 'day');
  return Boolean(main && day && day.x >= main.x + main.w / 2);
};

/** The glass orb you talk to: docked at the top centre on pages without their own mic, and gone on Today and in chats. */
export function orbAt(world, live, now) {
  const main = paneOf(world, 'main') ?? world[0];
  const u = unitFor('main', main.w, main.h);
  // Pages with a chat have their own mic in the chat box, so there the orb shrinks away at the top centre.
  const chat = (view) => view === 'chat' || (view === 'projects' && live.project);
  const spot = (view) => (view === 'today'
    ? { x: main.w * 0.57, y: 8 * u + (main.h - 39 * u) / 2, r: 0 } // no orb on Today: space starts talking
    : { x: main.w / 2, y: 4.8 * u, r: chat(view) ? 0 : 2.5 * u });
  const a = spot(live.viewFrom);
  const b = spot(live.view);
  const t = ease((now - live.viewAt) / VIEW_TIME);
  const talk = live.listening ? ease((now - live.listeningAt) / 900) : 1 - ease((now - live.listeningAt) / 900);
  return { x: main.x + mix(a.x, b.x, t), y: main.y + mix(a.y, b.y, t), r: mix(a.r, b.r, t) * (1 + 0.12 * talk), u };
}

/** Where the photo sits, in desktop coordinates: it fills each screen, framed around the scene's focus. */
export function wallFor(pane, aspect, focus) {
  const w = Math.max(pane.w, pane.h * aspect);
  const h = w / aspect;
  return [pane.x - (w - pane.w) * focus[0], pane.y - (h - pane.h) * focus[1], w, h];
}

/** The two places the flock likes to be, as centre and reach. */
export function roosts(world) {
  const main = paneOf(world, 'main') ?? world[0];
  const day = paneOf(world, 'day') ?? main;
  return {
    a: [main.x + main.w * 0.52, main.y + main.h * 0.3, main.w * 0.36, main.h * 0.16],
    b: [day.x + day.w * 0.5, day.y + day.h * 0.42, day.w * 0.3, day.h * 0.3],
    start: [day.x + (isFlipped(world) ? day.w * 1.5 : -day.w * 0.5), day.y + day.h * 1.15],
  };
}

export const FLOCK_CYCLE = 46;

/** Centre of the flock. The same path is written in GLSL in sky.js. */
export function flockCentre(world, t) {
  const { a, b, start } = roosts(world);
  const ax = a[0] + a[2] * (Math.sin(t * 0.23 + 0.6) * 0.8 + Math.sin(t * 0.51) * 0.2);
  const ay = a[1] + a[3] * (Math.sin(t * 0.37) * 0.7 + Math.sin(t * 0.19 + 2) * 0.3);
  const bx = b[0] + b[2] * Math.sin(t * 0.31);
  const by = b[1] + b[3] * Math.sin(t * 0.21 + 1);
  const ph = (t / FLOCK_CYCLE) % 1;
  const w = smooth(0.5, 0.62, ph) - smooth(0.84, 0.96, ph);
  const i = smooth(0, 4.6, t);
  return { x: mix(start[0], mix(ax, bx, w), i), y: mix(start[1], mix(ay, by, w), i) };
}
