// Everything that moves is a function of the shared clock and of desktop coordinates,
// so each monitor can draw its own part and the picture still lines up.

export const clock = () => performance.timeOrigin + performance.now();
export const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

export const VIEW_TIME = 1100;
/** How far down the main screen the horizon sits in each view. */
export const HORIZON = { today: 0.6, week: 0.17, year: 0.8, notes: 0.17 };

export const paneOf = (world, role) => world.find((p) => p.role === role);

/** The unit every size is built from: 16 px on a 2048 by 1152 main screen. */
export const unitFor = (role, w, h) => {
  if (role === 'main') return Math.max(7, Math.min(w / 128, h / 72));
  if (role === 'day') return Math.max(9.5, Math.min(w / 60, h / 112));
  return Math.max(8, Math.min(w / 44, h / 130));
};

/** The day screen is on the right of the main one, so mirror the layout: the sun sits nearest the day. */
export const isFlipped = (world) => {
  const main = paneOf(world, 'main');
  const day = paneOf(world, 'day');
  return Boolean(main && day && day.x >= main.x + main.w / 2);
};

export function horizonAt(live, now) {
  const t = ease((now - live.viewAt) / VIEW_TIME);
  return mix(HORIZON[live.viewFrom] ?? HORIZON.today, HORIZON[live.view], t);
}

const SUN_X = { today: 0.3, week: 0.3, year: 0.37, notes: 0.3 };

export function sunAt(world, live, now) {
  const main = paneOf(world, 'main') ?? world[0];
  const u = unitFor('main', main.w, main.h);
  const t = ease((now - live.viewAt) / VIEW_TIME);
  let fx = mix(SUN_X[live.viewFrom] ?? 0.3, SUN_X[live.view], t);
  if (isFlipped(world)) fx = 1 - fx;
  const rise = ease((now - live.launched) / 2600);
  const lift = live.listening ? ease((now - live.listeningAt) / 900) : 1 - ease((now - live.listeningAt) / 900);
  const y = main.y + main.h * horizonAt(live, now) - u * (1.5 + 7 * lift) + (1 - rise) * u * 16;
  return { x: main.x + main.w * fx, y, r: u * 8.4, u };
}

/** The two places the flock likes to be, as centre and reach. */
export function roosts(world) {
  const main = paneOf(world, 'main') ?? world[0];
  const day = paneOf(world, 'day') ?? main;
  return {
    a: [main.x + main.w * (isFlipped(world) ? 0.6 : 0.4), main.y + main.h * 0.27, main.w * 0.36, main.h * 0.17],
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
