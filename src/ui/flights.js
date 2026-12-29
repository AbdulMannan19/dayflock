// The birds that carry your thoughts: they lift off from your words and cross to the other monitor.
import { clock, ease } from './geometry.js';


/** A wing-beating bird, drawn at (0, 0) and facing along `angle`. */
function drawBird(g, x, y, angle, size, flap, colour, ink) {
  g.save();
  g.translate(x, y);
  const left = Math.cos(angle) < 0;
  g.scale(left ? -1 : 1, 1);
  g.rotate((left ? Math.PI - angle : angle) * 0.55);
  g.scale(size, size);
  g.lineJoin = 'round';
  const wing = (k, fill) => {
    const tip = -flap * 0.95 * k;
    g.beginPath();
    g.moveTo(0.3, -0.05);
    g.quadraticCurveTo(0.12, tip * 0.75 - 0.1, -0.42, tip);
    g.quadraticCurveTo(-0.2, tip * 0.35, -0.32, 0.06);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  wing(0.8, ink);
  g.beginPath(); // body, head, beak and tail in one shape
  g.moveTo(0.92, -0.06);
  g.lineTo(0.7, -0.15);
  g.quadraticCurveTo(0.5, -0.3, 0.3, -0.16);
  g.quadraticCurveTo(-0.2, -0.16, -0.55, 0);
  g.lineTo(-1.05, 0.05);
  g.lineTo(-0.95, 0.2);
  g.quadraticCurveTo(-0.3, 0.26, 0.1, 0.2);
  g.quadraticCurveTo(0.55, 0.16, 0.7, -0.01);
  g.closePath();
  g.fillStyle = colour;
  g.fill();
  wing(1, ink);
  g.restore();
}

export function flightPoint(f, now) {
  const p = (now - f.t0) / f.dur;
  const t = ease(p);
  const dx = f.to.x - f.from.x;
  const dy = f.to.y - f.from.y;
  const far = Math.hypot(dx, dy);
  const lift = Math.min(320, 60 + far * 0.22);
  const c1 = { x: f.from.x + dx * 0.18 + f.side * lift * 0.35, y: f.from.y - lift };
  const c2 = { x: f.from.x + dx * 0.78, y: f.to.y - lift * 0.8 };
  const q = 1 - t;
  const at = (k) => q ** 3 * f.from[k] + 3 * q * q * t * c1[k] + 3 * q * t * t * c2[k] + t ** 3 * f.to[k];
  return { x: at('x'), y: at('y') + Math.sin(p * 9) * 5 * (1 - p), p };
}

export function startFlights(canvas, { pane, colours, ink, onLift, onLand }) {
  const g = canvas.getContext('2d');
  let flights = [];
  let puffs = [];
  let blank = true;

  function frame() {
    requestAnimationFrame(frame);
    const here = pane();
    if (!here || (!flights.length && !puffs.length && blank)) return;
    const dpr = devicePixelRatio;
    const W = Math.round(innerWidth * dpr);
    const H = Math.round(innerHeight * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, innerWidth, innerHeight);
    const now = clock();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);

    for (const f of flights) {
      if (now < f.t0) continue;
      if (!f.lifted) { f.lifted = true; onLift?.(f); }
      const colour = colours[f.area] ?? '#ffd166';
      const at = flightPoint(f, now);
      if (at.p >= 1) {
        f.over = true;
        onLand?.(f);
        if (!f.join) puffs.push({ x: f.to.x, y: f.to.y, colour, at: now });
        continue;
      }
      for (let i = 14; i > 0; i--) {
        const b = flightPoint(f, now - i * 26);
        if (b.p <= 0) continue;
        g.globalAlpha = (1 - i / 15) * 0.55;
        g.fillStyle = colour;
        g.beginPath();
        g.arc(b.x - here.x, b.y - here.y, rem * 0.5 * (1 - i / 16), 0, 7);
        g.fill();
      }
      const ahead = flightPoint(f, now + 16);
      const gone = f.join ? 1 - Math.max(0, at.p - 0.55) / 0.45 : 1;
      g.globalAlpha = Math.min(1, gone * 1.6);
      const grow = 0.55 + 0.45 * Math.min(1, at.p * 5);
      drawBird(g, at.x - here.x, at.y - here.y, Math.atan2(ahead.y - at.y, ahead.x - at.x), rem * 3.1 * grow * (0.35 + 0.65 * gone),
        Math.sin((now - f.t0) / (at.p > 0.85 ? 24 : 38)), colour, ink());
      g.globalAlpha = 1;
    }
    for (const p of puffs) {
      const k = (now - p.at) / 520;
      if (k > 1) { p.over = true; continue; }
      g.globalAlpha = 1 - k;
      g.fillStyle = p.colour;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.3;
        const r = rem * (1 + 2.6 * Math.sqrt(k));
        g.beginPath();
        g.arc(p.x - here.x + Math.cos(a) * r, p.y - here.y + Math.sin(a) * r * 0.75, rem * 0.24 * (1 - k), 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    blank = !flights.length && !puffs.length;
    flights = flights.filter((f) => !f.over);
    puffs = puffs.filter((p) => !p.over);
  }
  requestAnimationFrame(frame);
  return { add: (list) => { flights.push(...list); blank = false; } };
}
