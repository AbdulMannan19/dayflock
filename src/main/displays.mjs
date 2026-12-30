// Decides what goes on which screen. Pure functions, so any monitor setup can be tested.

const aspect = (d) => d.bounds.width / d.bounds.height;
const area = (d) => d.bounds.width * d.bounds.height;

/** Screens narrower than about 1:2.4 are strips (case displays), not real second monitors. */
const isStrip = (d) => aspect(d) < 0.42 || aspect(d) > 3.8;

/**
 * main: landscape layout. day: tall layout for the portrait monitor. third: small extra screen, opt-in.
 * @returns {Array<{display: object, panes: Array<{role: string, rect: {x:number,y:number,width:number,height:number}}>}>}
 * screens: "auto" spreads over two monitors; "tall" or "wide" keeps everything on that one.
 */
export function planWindows(displays, { primaryId, third = false, screens = 'auto' } = {}) {
  const full = (d) => ({ x: 0, y: 0, width: d.bounds.width, height: d.bounds.height });
  const strips = displays.filter(isStrip);
  const usable = displays.filter((d) => !isStrip(d));
  const pool = usable.length ? usable : displays;

  const landscape = pool.filter((d) => aspect(d) >= 1);
  const portrait = pool.filter((d) => aspect(d) < 1).sort((a, b) => area(b) - area(a));
  const main = landscape.find((d) => d.id === primaryId)
    ?? landscape.sort((a, b) => area(b) - area(a))[0]
    ?? pool.find((d) => d.id === primaryId) ?? pool[0];
  const alone = screens === 'tall' ? portrait[0] : screens === 'wide' ? landscape.find((d) => d.id === main.id) : null;
  if (alone) return [{ display: alone, panes: [...splitPanes(alone.bounds.width, alone.bounds.height)] }];
  const day = portrait.find((d) => d.id !== main.id) ?? landscape.find((d) => d.id !== main.id);

  const windows = day
    ? [{ display: main, panes: [{ role: 'main', rect: full(main) }] }, { display: day, panes: [{ role: 'day', rect: full(day) }] }]
    : [{ display: main, panes: splitPanes(main.bounds.width, main.bounds.height) }];

  if (third) {
    const taken = new Set(windows.map((w) => w.display.id));
    const extra = strips.find((d) => !taken.has(d.id)) ?? displays.find((d) => !taken.has(d.id));
    if (extra) windows.push({ display: extra, panes: [{ role: 'third', rect: full(extra) }] });
  }
  return windows;
}

/** One screen shows both layouts: side by side when wide, stacked when tall. */
export function splitPanes(width, height) {
  if (width >= height) {
    const dayWidth = Math.round(Math.max(Math.min(width * 0.29, 620), Math.min(360, width / 2)));
    return [
      { role: 'day', rect: { x: 0, y: 0, width: dayWidth, height } },
      { role: 'main', rect: { x: dayWidth, y: 0, width: width - dayWidth, height } },
    ];
  }
  const mainHeight = Math.round(height * 0.4);
  return [
    { role: 'main', rect: { x: 0, y: 0, width, height: mainHeight } },
    { role: 'day', rect: { x: 0, y: mainHeight, width, height: height - mainHeight } },
  ];
}
