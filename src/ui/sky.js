// The sky on every screen: sun, voice rings, stars and the flock, drawn with WebGL.
import { SKIES } from './skies.js';
import { VIEW_TIME, clock, ease, isFlipped, paneOf, roosts, smooth, sunAt } from './geometry.js';

const HISTORY = 64;
const STEP = 1 / 30;
const BIRDS = 9000;

const SKY_VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

const SKY_FRAG = `#version 300 es
precision highp float;
uniform vec4 uPane; uniform float uDpr, uT, uU, uFront, uNightA, uNightB, uSpeed;
uniform vec3 uSun; uniform vec3 uFrom[10]; uniform vec3 uTo[10]; uniform float uLevel[${HISTORY}];
out vec4 o;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float level(float ago){ float f = clamp(ago/${STEP.toFixed(5)}, 0., ${HISTORY - 2}.); int i = int(f); return mix(uLevel[i], uLevel[i+1], fract(f)); }
const float R[9] = float[9](11.6, 16., 22., 30.5, 41.5, 56., 76., 103., 138.);
void main(){
  vec2 px = vec2(gl_FragCoord.x, uPane.w*uDpr - gl_FragCoord.y)/uDpr + uPane.xy;
  vec2 v = px - uSun.xy; float d = length(v); float a = atan(v.y, v.x);
  float voice = level(d/uSpeed);
  float wob = sin(a*5. + uT*1.4)*.5 + sin(a*9. - uT*2.1)*.3;
  float push = voice*uU*(3.2 + 2.2*wob)*smoothstep(uSun.z*.8, uSun.z*2.2, d);
  float breath = sin(uT*.7 - d*.006)*uU*.22;
  float q = d - push - breath;
  float aa = .75/uDpr;
  int idx = 0; float edge = uSun.z; float inner = 0.; float outer = uSun.z;
  vec3 A = uFrom[0], B = uTo[0];
  float sunEdge = smoothstep(uSun.z-aa, uSun.z+aa, d - voice*uU*.8);
  A = mix(A, uFrom[1], sunEdge); B = mix(B, uTo[1], sunEdge);
  inner = mix(0., uSun.z, sunEdge); outer = mix(uSun.z, R[0]*uU, sunEdge);
  for (int i = 0; i < 9; i++) {
    float r = R[i]*uU; float e = smoothstep(r-aa, r+aa, q);
    int n = min(i+2, 9);
    A = mix(A, uFrom[n], e); B = mix(B, uTo[n], e);
    if (q > r) { inner = r; outer = i < 8 ? R[i+1]*uU : r*1.3; }
  }
  // The new sky spreads outward from the sun.
  float m = smoothstep(-90., 90., uFront - d);
  vec3 c = mix(A, B, m);
  // Each band is a touch lighter where it meets the one inside it, like a layered print.
  float band = clamp((q - inner)/max(outer - inner, 1.), 0., 1.);
  c *= mix(1.045, .985, band);
  float night = mix(uNightA, uNightB, m);
  if (night > 0.) {
    vec2 g = floor(px/7.); float h = hash(g);
    vec2 f = (px/7. - g - .5) - (vec2(hash(g+7.1), hash(g+3.7)) - .5)*.6;
    float tw = .55 + .45*sin(uT*(1.+h*2.) + h*90.);
    c += night*step(.988, h)*smoothstep(.22, .02, length(f))*tw*smoothstep(uU*18., uU*60., d)*vec3(.85,.9,1.);
  }
  c += (hash(gl_FragCoord.xy + fract(uT)) - .5)*.012;
  o = vec4(c, 1.);
}`;

const FLOCK_VERT = `#version 300 es
precision highp float;
in vec2 shape; in vec4 seed;
uniform vec4 uPane, uA, uB; uniform vec2 uStart; uniform vec3 uSun; uniform float uT, uU, uGather, uLevel0, uCount;
uniform vec2 uCursor; uniform float uScare; uniform vec4 uKeep; uniform float uKeepOn;
out float vShade; out float vFade;
mat2 rot(float a){ float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }
vec2 centre(float t){
  vec2 a = uA.xy + uA.zw*vec2(sin(t*.23+.6)*.8 + sin(t*.51)*.2, sin(t*.37)*.7 + sin(t*.19+2.)*.3);
  vec2 b = uB.xy + uB.zw*vec2(sin(t*.31), sin(t*.21+1.));
  float ph = fract(t/46.);
  float w = smoothstep(.5,.62,ph) - smoothstep(.84,.96,ph);
  return mix(uStart, mix(a, b, w), smoothstep(0., 4.6, t));
}
vec2 place(float t){
  vec3 p = seed.xyz;
  vec2 c = centre(max(t - seed.w*3.4, 0.));
  // Shear and fold the ball of birds: this is what makes it read as a murmuration.
  p.xy = rot(t*.42 + p.z*2.3*sin(t*.27))*p.xy;
  p.x *= 1.9 + .8*sin(t*.33);
  p.y *= .55 + .34*sin(t*.61 + p.x*2.2);
  p.y += .34*sin(p.x*1.9 + t*.8);
  p.xy = rot(sin(t*.17)*1.1)*p.xy;
  p.xy += .1*vec2(sin(t*1.3 + seed.w*40. + p.y*5.), cos(t*1.1 + seed.w*31. + p.x*4.));
  vec2 free = c + p.xy*uU*15.;
  // While you talk they circle the sun and swell with your voice.
  float an = seed.w*6.2831853*3. + t*(.55 + .25*seed.x);
  float rr = uU*(14.5 + seed.y*4.5 + sin(an*3. + t*1.7)*1.2 + uLevel0*(3.5 + 4.*seed.z));
  vec2 ring = uSun.xy + vec2(cos(an)*1.12, sin(an))*rr;
  float g = smoothstep(seed.w*.45, .55 + seed.w*.45, uGather);
  vec2 at = mix(free, ring, g);
  vec2 away = at - uCursor; float dist = length(away);
  at += normalize(away + .001)*uScare*uU*7.*exp(-dist*dist/(uU*uU*90.));
  // The flock parts around the headline so it stays easy to read.
  vec2 k = (at - uKeep.xy)/uKeep.zw; float kl = length(k);
  float open = pow(max(kl, .001), .28);
  float stay = uKeepOn*(1. - g);
  at = kl < 1. ? mix(at, uKeep.xy + k/max(kl, .001)*open*uKeep.zw, stay) : at;
  return at;
}
void main(){
  if (float(gl_InstanceID) >= uCount) { gl_Position = vec4(2.); return; }
  vec2 at = place(uT); vec2 dir = place(uT + .05) - at;
  dir = length(dir) > .001 ? normalize(dir) : vec2(1., 0.);
  vec2 side = vec2(-dir.y, dir.x);
  float depth = .62 + .5*(seed.z*.5 + .5);
  float near = length((at - uKeep.xy)/uKeep.zw);
  vFade = mix(1., smoothstep(.62, .98, near), uKeepOn*(1. - uGather));
  float size = uU*.62*depth;
  float flap = sin(uT*(13. + seed.w*5.) + seed.w*60.);
  float tip = abs(shape.y);
  vec2 local = dir*(shape.x - tip*.28*flap) + side*shape.y*(1. - .28*abs(flap)) + vec2(0., -1.)*tip*flap*.62;
  vec2 px = at + local*size - uPane.xy;
  vShade = depth;
  gl_Position = vec4(px.x/uPane.z*2. - 1., 1. - px.y/uPane.w*2., 0., 1.);
}`;

const FLOCK_FRAG = `#version 300 es
precision mediump float; uniform vec3 uBird; in float vShade; in float vFade; out vec4 o;
void main(){ float a = clamp(.35 + vShade*.62, 0., 1.)*vFade; o = vec4(uBird*a, a); }`;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function build(gl, vert, frag) {
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const at = {};
  for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(prog, i);
    at[name.replace('[0]', '')] = gl.getUniformLocation(prog, name);
  }
  return { prog, at };
}

// The same birds on every screen: a small fixed random generator.
function seeds() {
  let s = 20270101;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const out = new Float32Array(BIRDS * 4);
  for (let i = 0; i < BIRDS; i++) {
    const u = rnd() * 2 - 1;
    const th = rnd() * Math.PI * 2;
    const r = rnd() ** 0.55;
    const k = Math.sqrt(1 - u * u);
    out.set([r * k * Math.cos(th), r * k * Math.sin(th), r * u, rnd()], i * 4);
  }
  return out;
}

/** @param {() => {world, live, pane, sky: string, finished: number}} read */
export function startSky(canvas, read) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('This computer cannot draw the sky (WebGL 2 is missing).');
  const sky = build(gl, SKY_VERT, SKY_FRAG);
  const flock = build(gl, FLOCK_VERT, FLOCK_FRAG);

  const skyVao = gl.createVertexArray();
  gl.bindVertexArray(skyVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(sky.prog, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);

  const flockVao = gl.createVertexArray();
  gl.bindVertexArray(flockVao);
  // Two swept wings and a slim body.
  const S = new Float32Array([
    0.5, 0, -0.18, 0, -0.42, 1, 0.5, 0, -0.18, 0, -0.42, -1,
    0.8, 0, -0.1, 0.13, -0.1, -0.13, -0.75, 0, -0.1, 0.13, -0.1, -0.13]);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, S, gl.STATIC_DRAW);
  const shape = gl.getAttribLocation(flock.prog, 'shape');
  gl.enableVertexAttribArray(shape);
  gl.vertexAttribPointer(shape, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, seeds(), gl.STATIC_DRAW);
  const seed = gl.getAttribLocation(flock.prog, 'seed');
  gl.enableVertexAttribArray(seed);
  gl.vertexAttribPointer(seed, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(seed, 1);
  gl.bindVertexArray(null);

  const levels = []; // { at, level }
  const history = new Float32Array(HISTORY);
  let from = null;
  let to = null;
  let changedAt = -1e9;
  let cursor = { x: -9999, y: -9999, scare: 0, at: 0 };
  const flat = (name) => new Float32Array(SKIES[name].rings.flatMap(rgb));
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  function frame() {
    requestAnimationFrame(frame);
    const { world, live, pane, sky: name, finished } = read();
    if (!pane) return;
    const now = clock();
    const dpr = devicePixelRatio;
    const W = Math.round(innerWidth * dpr);
    const H = Math.round(innerHeight * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    if (to !== name) { from = to ?? name; to = name; changedAt = from === to ? -1e9 : now; }

    let t = (now - live.launched) / 1000;
    if (still.matches) t = 12 + t * 0.12;
    const sun = sunAt(world, live, now);
    for (let i = 0, k = levels.length - 1; i < HISTORY; i++) {
      const at = now - i * STEP * 1000;
      while (k > 0 && levels[k].at > at) k--;
      const l = levels[k];
      history[i] = l && l.at <= at && at - l.at < 200 ? l.level : 0;
    }
    while (levels.length > 200) levels.shift();
    const lift = (now - live.listeningAt) / 1000;
    const gather = live.listening ? smooth(0, 1.5, lift) : 1 - smooth(0, 1.8, lift);
    const box = [pane.x, pane.y, innerWidth, innerHeight];

    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.useProgram(sky.prog);
    gl.uniform4fv(sky.at.uPane, box);
    gl.uniform1f(sky.at.uDpr, dpr);
    gl.uniform1f(sky.at.uT, t);
    gl.uniform1f(sky.at.uU, sun.u);
    gl.uniform1f(sky.at.uSpeed, sun.u * 78);
    gl.uniform3f(sky.at.uSun, sun.x, sun.y, sun.r);
    gl.uniform3fv(sky.at.uFrom, flat(from));
    gl.uniform3fv(sky.at.uTo, flat(to));
    gl.uniform1f(sky.at.uNightA, SKIES[from].night);
    gl.uniform1f(sky.at.uNightB, SKIES[to].night);
    gl.uniform1f(sky.at.uFront, Math.min(1e5, ((now - changedAt) / 1000) * sun.u * 110 - 100));
    gl.uniform1fv(sky.at.uLevel, history);
    gl.bindVertexArray(skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const roost = roosts(world);
    cursor.scare *= 0.95;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(flock.prog);
    gl.uniform4fv(flock.at.uPane, box);
    gl.uniform4fv(flock.at.uA, roost.a);
    gl.uniform4fv(flock.at.uB, roost.b);
    gl.uniform2fv(flock.at.uStart, roost.start);
    gl.uniform3f(flock.at.uSun, sun.x, sun.y, sun.r);
    gl.uniform1f(flock.at.uT, t);
    gl.uniform1f(flock.at.uU, sun.u);
    gl.uniform1f(flock.at.uGather, gather);
    gl.uniform1f(flock.at.uLevel0, history[1]);
    gl.uniform1f(flock.at.uCount, Math.min(BIRDS, 2600 + finished * 40));
    gl.uniform2f(flock.at.uCursor, cursor.x, cursor.y);
    gl.uniform1f(flock.at.uScare, cursor.scare);
    const main = paneOf(world, 'main') ?? pane;
    // Clear space: the headline on Today, the rays on the year page.
    const turn = ease((now - live.viewAt) / VIEW_TIME);
    const view = turn < 0.5 ? live.viewFrom : live.view;
    const words = main.x + (isFlipped(world) ? 36 * sun.u : main.w - 36 * sun.u);
    if (view === 'year') gl.uniform4f(flock.at.uKeep, sun.x, sun.y, 47 * sun.u, 46 * sun.u);
    else gl.uniform4f(flock.at.uKeep, words, main.y + 25 * sun.u, 37 * sun.u, 19 * sun.u);
    gl.uniform1f(flock.at.uKeepOn, view === 'today' || view === 'year' ? Math.abs(turn - 0.5) * 1.9 : 0);
    const k = smooth(0, 1.4, (now - changedAt) / 1000);
    const a = rgb(SKIES[from].bird);
    const b = rgb(SKIES[to].bird);
    gl.uniform3fv(flock.at.uBird, a.map((v, i) => v + (b[i] - v) * k));
    gl.bindVertexArray(flockVao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, BIRDS);
  }
  requestAnimationFrame(frame);

  addEventListener('pointermove', (e) => {
    const { pane } = read();
    if (!pane) return;
    const speed = Math.hypot(e.movementX, e.movementY);
    cursor = { x: pane.x + e.clientX, y: pane.y + e.clientY, scare: Math.min(1, cursor.scare + speed * 0.006) };
  });

  return { level: (l) => levels.push(l) };
}
