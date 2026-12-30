// The picture on every screen, drawn with WebGL: the wallpaper, the flock, then panes of glass that
// bend and frost whatever is behind them.
import { SKIES, srcOf } from './skies.js';
import { VIEW_TIME, clock, ease, orbAt, paneOf, roosts, smooth, wallFor } from './geometry.js';

const HISTORY = 64;
const STEP = 1 / 30;
const BIRDS = 9000;
const MAX_PANES = 64;

const FULL_VERT = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;

// The photo stays still. Only your voice moves it, like a ripple crossing water.
const WALL_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uImgA, uImgB; uniform vec4 uPane, uWallA, uWallB, uKeep; uniform vec3 uOrb, uShade;
uniform float uDpr, uT, uU, uFront, uDimA, uDimB, uSpeed, uTalk, uKeepOn, uWake; uniform float uLevel[${HISTORY}];
out vec4 o;
float level(float ago){ float f = clamp(ago/${STEP.toFixed(5)}, 0., ${HISTORY - 2}.); int i = int(f); return mix(uLevel[i], uLevel[i+1], fract(f)); }
void main(){
  vec2 at = vec2(gl_FragCoord.x, uPane.w*uDpr - gl_FragCoord.y)/uDpr; vec2 px = at + uPane.xy;
  vec2 v = px - uOrb.xy; float d = length(v); vec2 dir = v/max(d, .001);
  float voice = level(d/uSpeed)*exp(-d/(uU*95.))*smoothstep(uOrb.z*.9, uOrb.z*1.6, d);
  float wave = sin(d/uU*1.05 - uT*11.);
  px += dir*wave*voice*uU*1.5;
  float edge = uFront - d;
  float m = smoothstep(-uU*7., uU*7., edge);
  px -= dir*uU*2.4*exp(-edge*edge/(uU*uU*50.));
  vec3 a = texture(uImgA, (px - uWallA.xy)/uWallA.zw).rgb*uDimA;
  vec3 b = texture(uImgB, (px - uWallB.xy)/uWallB.zw).rgb*uDimB;
  vec3 c = mix(a, b, m);
  c *= 1. + voice*wave*.3;
  // Shade where white words sit straight on the photo.
  c *= mix(uShade, vec3(1.), smoothstep(-.05, .42, at.y/uPane.w));
  vec2 k = (at + uPane.xy - uKeep.xy)/uKeep.zw;
  c *= mix(vec3(1.), uShade*.82, uKeepOn*exp(-dot(k, k)*1.1));
  c *= 1. - .22*uTalk;
  o = vec4(c*uWake, 1.);
}`;

const FLOCK_VERT = `#version 300 es
precision highp float;
in vec2 shape; in vec4 seed;
uniform vec4 uPane, uA, uB; uniform vec2 uStart; uniform vec3 uSun; uniform float uT, uU, uGather, uLevel0, uCount;
uniform vec2 uCursor; uniform sampler2D uImg; uniform vec4 uWall; uniform float uDim; uniform float uScare; uniform vec4 uKeep; uniform float uKeepOn;
out float vShade; out float vFade; out float vLight;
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
  float size = uU*.56*depth;
  // Pale birds over dark water, dark birds over bright sky.
  vLight = 1. - smoothstep(.3, .52, dot(textureLod(uImg, (at - uWall.xy)/uWall.zw, 6.).rgb, vec3(.3,.59,.11))*uDim);
  float flap = sin(uT*(13. + seed.w*5.) + seed.w*60.);
  float tip = abs(shape.y);
  vec2 local = dir*(shape.x - tip*.28*flap) + side*shape.y*(1. - .28*abs(flap)) + vec2(0., -1.)*tip*flap*.62;
  vec2 px = at + local*size - uPane.xy;
  vShade = depth;
  gl_Position = vec4(px.x/uPane.z*2. - 1., 1. - px.y/uPane.w*2., 0., 1.);
}`;

const FLOCK_FRAG = `#version 300 es
precision mediump float; uniform float uWake; in float vShade; in float vFade; in float vLight; out vec4 o;
void main(){ float a = clamp(.3 + vShade*.6, 0., 1.)*vFade*uWake; o = vec4(mix(vec3(.05,.09,.11), vec3(.95,.97,.95), vLight)*a, a); }`;

const GLASS_VERT = `#version 300 es
in vec2 corner; in vec4 rect; in vec4 look;
uniform vec4 uPane; uniform float uU; out vec2 vAt; flat out vec4 vRect; flat out vec4 vLook;
void main(){
  vec2 at = mix(rect.xy - uU*3., rect.xy + rect.zw + uU*3., corner);
  vAt = at; vRect = rect; vLook = look;
  gl_Position = vec4(at.x/uPane.z*2. - 1., 1. - at.y/uPane.w*2., 0., 1.);
}`;

const GLASS_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uScene; uniform vec4 uPane; uniform vec3 uTint, uAccent; uniform vec2 uCursor; uniform float uU, uDpr, uVoice, uT;
in vec2 vAt; flat in vec4 vRect; flat in vec4 vLook; out vec4 o; // look: radius, alpha, kind, tint
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float box(vec2 p, vec2 h, float r){ vec2 q = abs(p) - h + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
vec3 see(vec2 at, float lod){ return textureLod(uScene, vec2(at.x, uPane.w - at.y)/uPane.zw, lod).rgb; }
vec3 frost(vec2 at, float blur){
  float lod = max(0., log2(blur*uDpr*.55)); vec3 c = vec3(0.); float spin = hash(gl_FragCoord.xy)*6.283;
  for (int i = 0; i < 14; i++) {
    float r = sqrt((float(i)+.5)/14.)*blur; float a = float(i)*2.39996 + spin*.12;
    c += see(at + r*vec2(cos(a), sin(a)), lod);
  }
  return c/14.;
}
void main(){
  vec2 h = vRect.zw*.5; vec2 p = vAt - vRect.xy - h; float aa = .8/uDpr;
  if (vLook.z > .5) {
    // The orb is a solid ball: it shows the view behind it upside down.
    float r = h.x; float l = length(p)/r; float d = (l - 1.)*r;
    float fade = smoothstep(uU*3., uU*1., d);
    float shade = .45*exp(-max(d, 0.)/(uU*1.3))*fade;
    float glow = uVoice*.75*exp(-max(d, 0.)/(uU*(1. + 2.*uVoice)))*fade;
    vec4 outside = vec4(uAccent*glow, max(shade, glow));
    float z = sqrt(max(0., 1. - l*l));
    vec3 c = frost(vRect.xy + h - p*(1.2 + 1.9*l*l), max(uU*.35, .8));
    c = mix(c*1.12, uTint, .2 + .22*z);
    float rim = pow(1. - z, 2.6);
    vec2 n = p/r;
    c += rim*(.18 + .7*pow(max(0., dot(n, normalize(vec2(-.5, -.85)))), 2.) + .35*pow(max(0., dot(n, normalize(vec2(.5, .85)))), 3.));
    c += uAccent*(rim*.35 + uVoice*(.18 + rim*.9));
    vec2 s = (n - vec2(-.3, -.56))*vec2(1., 2.1); c += .42*smoothstep(.34, .0, length(s));
    float inside = smoothstep(aa, -aa, d);
    o = mix(outside, vec4(c, 1.), inside)*vLook.y;
    return;
  }
  float r = min(vLook.x, min(h.x, h.y));
  float d = box(p, h, r);
  if (d > aa) { float s = .3*exp(-box(p - vec2(0., uU*.5), h, r)/(uU*.95)); s = min(s, .3)*vLook.y*smoothstep(uU*2.6, uU*.8, d); o = vec4(0., 0., 0., s); return; }
  vec2 e = vec2(.6, 0.);
  vec2 n = normalize(vec2(box(p+e, h, r) - box(p-e, h, r), box(p+e.yx, h, r) - box(p-e.yx, h, r)) + 1e-5);
  float deep = clamp(-d/(uU*1.25), 0., 1.);
  float bend = pow(1. - deep, 2.4);
  vec3 c = frost(vAt - n*bend*uU*3.2, uU*mix(.3, 1.45, deep));
  float grey = dot(c, vec3(.3, .59, .11)); c = mix(vec3(grey), c, 1.3);
  float y = (p.y + h.y)/(2.*h.y);
  c = mix(c, uTint, vLook.w*mix(.86, 1.06, y));
  c += .055*(1. - smoothstep(0., .55, y)) + .05*bend;
  // Light catches the cut edge from the top left, from below, and from your cursor.
  float line = smoothstep(uU*.15, 0., abs(d + uU*.06));
  float light = .16 + .62*pow(max(0., dot(n, vec2(-.5, -.866))), 2.) + .3*pow(max(0., dot(n, vec2(.5, .866))), 3.);
  float dist = length(vAt - uCursor); float near = exp(-dist*dist/(uU*uU*150.));
  c += line*(light + near*.7) + near*.035;
  c += (hash(gl_FragCoord.xy) - .5)*.014;
  float a = smoothstep(aa, -aa, d)*vLook.y;
  o = vec4(c*a, a);
}`;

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

/** Loads a photo as a texture the first time it is needed. */
function photos(gl) {
  const made = new Map();
  return (name) => {
    if (!made.has(name)) {
      const photo = { ready: false, aspect: 1.5, tex: gl.createTexture() };
      made.set(name, photo);
      fetch(srcOf(name)).then((r) => r.blob()).then((b) => createImageBitmap(b)).then((img) => {
        gl.bindTexture(gl.TEXTURE_2D, photo.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
        photo.aspect = img.width / img.height;
        photo.ready = true;
        img.close();
      }).catch((err) => console.error(`The wallpaper ${name} could not be loaded: ${err.message}`));
    }
    return made.get(name);
  };
}

/** @param {() => {world, live, pane, sky: string, finished: number}} read */
export function startSky(canvas, read) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('This computer cannot draw the wallpaper (WebGL 2 is missing).');
  const wall = build(gl, FULL_VERT, WALL_FRAG);
  const flock = build(gl, FLOCK_VERT, FLOCK_FRAG);
  const glass = build(gl, GLASS_VERT, GLASS_FRAG);
  const photo = photos(gl);

  const attribute = (prog, name, size, data, { stride = 0, offset = 0, each = 0, use = gl.STATIC_DRAW } = {}) => {
    if (data) { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, use); }
    const at = gl.getAttribLocation(prog, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, offset);
    gl.vertexAttribDivisor(at, each);
  };
  const wallVao = gl.createVertexArray();
  gl.bindVertexArray(wallVao);
  attribute(wall.prog, 'p', 2, new Float32Array([-1, -1, 3, -1, -1, 3]));

  const flockVao = gl.createVertexArray();
  gl.bindVertexArray(flockVao);
  // Two swept wings and a slim body.
  attribute(flock.prog, 'shape', 2, new Float32Array([
    0.5, 0, -0.18, 0, -0.42, 1, 0.5, 0, -0.18, 0, -0.42, -1,
    0.8, 0, -0.1, 0.13, -0.1, -0.13, -0.75, 0, -0.1, 0.13, -0.1, -0.13]));
  attribute(flock.prog, 'seed', 4, seeds(), { each: 1 });

  const glassVao = gl.createVertexArray();
  gl.bindVertexArray(glassVao);
  attribute(glass.prog, 'corner', 2, new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]));
  const sheets = new Float32Array(MAX_PANES * 8);
  attribute(glass.prog, 'rect', 4, sheets, { stride: 32, each: 1, use: gl.DYNAMIC_DRAW });
  const sheetBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
  attribute(glass.prog, 'look', 4, null, { stride: 32, offset: 16, each: 1 });
  gl.bindVertexArray(null);

  // The scene is drawn here first, smoothed, then read back by the glass.
  const smoothFb = gl.createFramebuffer();
  const smoothBuf = gl.createRenderbuffer();
  const sceneFb = gl.createFramebuffer();
  const scene = gl.createTexture();
  function fit(W, H) {
    canvas.width = W;
    canvas.height = H;
    gl.bindRenderbuffer(gl.RENDERBUFFER, smoothBuf);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.RGBA8, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smoothFb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, smoothBuf);
    gl.bindTexture(gl.TEXTURE_2D, scene);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene, 0);
  }

  const levels = []; // { at, level }
  const history = new Float32Array(HISTORY);
  let from = null;
  let to = null;
  let changedAt = -1e9;
  let wokeAt = 0;
  let cursor = { x: -9999, y: -9999, scare: 0 };
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // Any element marked data-glass gets a pane of glass exactly behind it.
  const seen = new WeakMap();
  function collect(now, u, o, orb) {
    let n = 0;
    const put = (x, y, w, h, radius, alpha, kind, tint) => { sheets.set([x, y, w, h, radius, alpha, kind, tint], n * 8); n++; };
    for (const el of document.querySelectorAll('[data-glass]')) {
      if (n >= MAX_PANES - 1) break;
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < -50 || r.top > innerHeight + 50) continue;
      let info = seen.get(el);
      if (!info) { info = { at: now }; seen.set(el, info); }
      if (info.w !== r.width || info.u !== u) { info.w = r.width; info.u = u; const corner = getComputedStyle(el).borderTopLeftRadius;
        // A round element says 50%, which is half its size, not 50 pixels.
        info.radius = corner.endsWith('%') ? (Math.min(r.width, r.height) * parseFloat(corner)) / 100 : parseFloat(corner) || 0; }
      const t = still.matches ? 1 : ease((now - info.at) / 620);
      const s = (1 - t) * u * 1.4;
      put(r.x + s, r.y + s, r.width - s * 2, r.height - s * 2, info.radius, t, 0, el.dataset.glass === 'thin' ? 0.3 : 0.44);
    }
    put(orb.x - orb.r - o.x, orb.y - orb.r - o.y, orb.r * 2, orb.r * 2, orb.r, 1, 1, 0);
    return n;
  }

  const texture = (slot, tex, at) => { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(at, slot); };

  function frame() {
    requestAnimationFrame(frame);
    const { world, live, pane, sky: name, finished } = read();
    if (!pane) return;
    const now = clock();
    const dpr = devicePixelRatio;
    const W = Math.round(innerWidth * dpr);
    const H = Math.round(innerHeight * dpr);
    if (!W || !H) return;
    if (canvas.width !== W || canvas.height !== H) fit(W, H);
    // A new wallpaper spreads out from the orb once it has loaded.
    if (photo(name).ready && to !== name) { from = to ?? name; to = name; changedAt = from === to ? -1e9 : now; wokeAt ||= now; }
    if (!to) return;
    const A = SKIES[from];
    const B = SKIES[to];

    let t = (now - live.launched) / 1000;
    if (still.matches) t = 12 + t * 0.12;
    const orb = orbAt(world, live, now);
    const { u } = orb;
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
    const k = smooth(0, 1.4, (now - changedAt) / 1000);
    const blend = (key) => { const a = rgb(A[key]); return rgb(B[key]).map((v, i) => a[i] + (v - a[i]) * k); };
    const wake = smooth(0, 1100, now - wokeAt);
    const wallTo = wallFor(pane, photo(to).aspect, pane.h > pane.w ? B.tall : B.focus);
    // Keep the flock off the headline on Today.
    const main = paneOf(world, 'main') ?? pane;
    const turn = ease((now - live.viewAt) / VIEW_TIME);
    const keepOn = (live.view === 'today' ? turn : 0) + (live.viewFrom === 'today' ? 1 - turn : 0);
    const keep = [main.x + 26 * u, main.y + 24 * u, 31 * u, 18 * u];

    gl.bindFramebuffer(gl.FRAMEBUFFER, smoothFb);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.useProgram(wall.prog);
    texture(0, photo(from).tex, wall.at.uImgA);
    texture(1, photo(to).tex, wall.at.uImgB);
    gl.uniform4fv(wall.at.uPane, box);
    gl.uniform4fv(wall.at.uWallA, wallFor(pane, photo(from).aspect, pane.h > pane.w ? A.tall : A.focus));
    gl.uniform4fv(wall.at.uWallB, wallTo);
    gl.uniform4fv(wall.at.uKeep, keep);
    gl.uniform3f(wall.at.uOrb, orb.x, orb.y, orb.r);
    gl.uniform3fv(wall.at.uShade, blend('shade'));
    gl.uniform1f(wall.at.uDpr, dpr);
    gl.uniform1f(wall.at.uT, t);
    gl.uniform1f(wall.at.uU, u);
    gl.uniform1f(wall.at.uFront, Math.min(1e6, ((now - changedAt) / 1000) * u * 120 - u * 8));
    gl.uniform1f(wall.at.uDimA, A.dim);
    gl.uniform1f(wall.at.uDimB, B.dim);
    gl.uniform1f(wall.at.uSpeed, u * 78);
    gl.uniform1f(wall.at.uTalk, gather);
    gl.uniform1f(wall.at.uKeepOn, keepOn);
    gl.uniform1f(wall.at.uWake, wake);
    gl.uniform1fv(wall.at.uLevel, history);
    gl.bindVertexArray(wallVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const roost = roosts(world);
    cursor.scare *= 0.95;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(flock.prog);
    texture(1, photo(to).tex, flock.at.uImg);
    gl.uniform4fv(flock.at.uWall, wallTo);
    gl.uniform1f(flock.at.uDim, B.dim);
    gl.uniform1f(flock.at.uWake, wake);
    gl.uniform4fv(flock.at.uPane, box);
    gl.uniform4fv(flock.at.uA, roost.a);
    gl.uniform4fv(flock.at.uB, roost.b);
    gl.uniform2fv(flock.at.uStart, roost.start);
    gl.uniform3f(flock.at.uSun, orb.x, orb.y, orb.r);
    gl.uniform1f(flock.at.uT, t);
    gl.uniform1f(flock.at.uU, u);
    gl.uniform1f(flock.at.uGather, gather);
    gl.uniform1f(flock.at.uLevel0, history[1]);
    gl.uniform1f(flock.at.uCount, Math.min(BIRDS, 2400 + finished * 40));
    gl.uniform2f(flock.at.uCursor, cursor.x, cursor.y);
    gl.uniform1f(flock.at.uScare, cursor.scare);
    gl.uniform4fv(flock.at.uKeep, keep);
    gl.uniform1f(flock.at.uKeepOn, keepOn * 0.95);
    gl.bindVertexArray(flockVao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, BIRDS);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smoothFb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sceneFb);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, sceneFb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const count = collect(now, u, pane, orb);
    gl.useProgram(glass.prog);
    texture(0, scene, glass.at.uScene);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindBuffer(gl.ARRAY_BUFFER, sheetBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sheets, 0, count * 8);
    gl.uniform4fv(glass.at.uPane, box);
    gl.uniform3fv(glass.at.uTint, blend('tint'));
    gl.uniform3fv(glass.at.uAccent, blend('accent'));
    gl.uniform2f(glass.at.uCursor, cursor.x - pane.x, cursor.y - pane.y);
    gl.uniform1f(glass.at.uU, u);
    gl.uniform1f(glass.at.uDpr, dpr);
    gl.uniform1f(glass.at.uVoice, Math.max(gather * 0.22, history[1]));
    gl.bindVertexArray(glassVao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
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
