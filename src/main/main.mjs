import { app, BaseWindow, BrowserWindow, WebContentsView, clipboard, ipcMain, net, protocol, screen, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { planWindows, splitPanes } from './displays.mjs';
import { openStore } from './store.mjs';
import { applyDump, newId, reduce } from '../shared/state.mjs';
import { parseDump } from '../shared/parse.mjs';
import { iso } from '../shared/dates.mjs';
import { openBridge } from '../connector/bridge.mjs';
import { runTool } from '../connector/run.mjs';
import { widgetPage } from './widget-page.mjs';
import { NoClaude, openAssistant } from './assistant.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = process.env.DAYFLOCK_DATA ?? path.join(ROOT, 'data');
const WINDOWED = process.argv.includes('--windowed');
// Test hook: "x,y,w,h;x,y,w,h" pretends these monitors exist and draws them without opening windows.
const FAKE = process.env.DAYFLOCK_FAKE_DISPLAYS;

app.setAppUserModelId('dayflock');
app.setPath('userData', path.join(DATA, 'app'));
app.commandLine.appendSwitch('enable-unsafe-webgpu');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

if (!FAKE && !app.requestSingleInstanceLock()) app.quit();

let store;
let closeBridge = null;
let assistant = null;
let windows = []; // { win, panes: [{ role, rect, contents, view? }] }
let undo = null;
let undoFor = 0; // when an AI last changed something, so one request of many steps is undone in one go
let fullscreen = !WINDOWED;

// Shared by every screen, but never saved.
const live = {
  launched: 0, view: 'today', viewAt: 0, viewFrom: 'today', day: null,
  listening: false, listeningAt: 0, voice: { status: 'idle', progress: 0 },
};

const panes = () => windows.flatMap((w) => w.panes);
const broadcast = (channel, data) => {
  for (const p of panes()) if (!p.contents.isDestroyed()) p.contents.send('app', channel, data);
};

const originOf = (w) => (w.fake ? w.fake : w.win.getContentBounds());

/** Where every pane sits on the whole desktop. Birds fly in these coordinates. */
const world = () => panes().map((p) => {
  const o = originOf(windows.find((w) => w.panes.includes(p)));
  return { role: p.role, x: o.x + p.rect.x, y: o.y + p.rect.y, w: p.rect.width, h: p.rect.height };
});

const snapshot = (sender) => ({
  role: panes().find((p) => p.contents === sender)?.role ?? 'main',
  state: store.get(), live, world: world(),
  screens: FAKE ? FAKE.split(';').length : screen.getAllDisplays().length,
  fullscreen,
});

const pushState = () => broadcast('state', store.get());
const setLive = (change) => { Object.assign(live, change); broadcast('live', live); };

function setView(view) {
  if (view === live.view) return;
  setLive({ viewFrom: live.view, view, viewAt: Date.now() });
}

// ---------- windows ----------

const fakeDisplays = () => FAKE.split(';').map((s, i) => {
  const [x, y, width, height] = s.split(',').map(Number);
  return { id: i + 1, bounds: { x, y, width, height } };
});

const webPreferences = {
  preload: path.join(ROOT, 'src/preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false,
};
const PAGE = 'app://dayflock/src/ui/index.html';
const WIDGET = 'app://dayflock/widget/';

function watch(contents, role) {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e) => e.preventDefault());
  // Coded widgets live in frames. They may only ever show their own page, and can't open connections to other computers.
  contents.on('will-frame-navigate', (e) => { if (!e.isMainFrame && !e.url.startsWith(WIDGET)) e.preventDefault(); });
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  contents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { e.preventDefault(); toggleFullscreen(); }
    if (input.control && input.key.toLowerCase() === 'q') { e.preventDefault(); app.quit(); }
  });
  contents.on('console-message', (e) => {
    if (e.level === 'error' || e.level === 'warning' || process.env.DAYFLOCK_LOG) console.log(`[${role}] ${e.level}: ${e.message}`);
  });
  contents.on('render-process-gone', (_e, d) => console.error(`[${role}] stopped: ${d.reason}`));
}

function openFake(plan) {
  return plan.flatMap(({ display, panes: list }) => list.map(({ role, rect }) => {
    const win = new BrowserWindow({ show: false, width: rect.width, height: rect.height, useContentSize: true, enableLargerThanScreen: true,
      webPreferences: { ...webPreferences, offscreen: true } });
    win.setContentSize(rect.width, rect.height);
    win.webContents.setFrameRate(60);
    watch(win.webContents, role);
    win.loadURL(PAGE);
    return { win, fake: { x: display.bounds.x, y: display.bounds.y }, panes: [{ role, rect, contents: win.webContents }] };
  }));
}

function openReal({ display, panes: list }, index) {
  const b = display.bounds;
  const size = fullscreen ? b : {
    x: Math.round(b.x + b.width * 0.08), y: Math.round(b.y + b.height * 0.08), width: Math.round(b.width * 0.84), height: Math.round(b.height * 0.84) };
  const win = new BaseWindow({ ...size, title: 'Dayflock', icon: path.join(ROOT, 'assets/icon.png'), backgroundColor: '#0b2023', autoHideMenuBar: true, show: false, minWidth: 480, minHeight: 480 });
  win.setMenu(null);
  // Bounds are set twice because Windows rescales a window when it lands on a screen with another zoom level.
  win.setBounds(size);
  const w = { win, display, panes: [] };
  w.panes = list.map(({ role, rect }) => {
    const view = new WebContentsView({ webPreferences });
    view.setBackgroundColor('#0b2023');
    win.contentView.addChildView(view);
    watch(view.webContents, role);
    view.webContents.loadURL(PAGE);
    return { role, rect, view, contents: view.webContents };
  });
  const fit = () => {
    if (win.isDestroyed()) return;
    const { width, height } = win.getContentBounds();
    const rects = w.panes.length > 1 ? splitPanes(width, height) : [{ role: w.panes[0].role, rect: { x: 0, y: 0, width, height } }];
    for (const { role, rect } of rects) {
      const p = w.panes.find((q) => q.role === role);
      p.rect = rect;
      p.view.setBounds(rect);
    }
    broadcast('world', world());
  };
  win.on('resize', fit);
  win.on('move', () => broadcast('world', world()));
  win.on('closed', () => { if (!rebuilding) app.quit(); });
  win.show();
  if (fullscreen) win.setFullScreen(true);
  fit();
  if (index === 0) w.panes.find((p) => p.role === 'main')?.contents.focus();
  return w;
}

let rebuilding = false;
let layoutKey = '';

function layout() {
  const displays = FAKE ? fakeDisplays() : screen.getAllDisplays();
  const primaryId = FAKE ? 1 : screen.getPrimaryDisplay().id;
  const plan = planWindows(displays, { primaryId, third: store.get().settings.third });
  const key = JSON.stringify([fullscreen, plan.map((p) => [p.display.id, p.display.bounds, p.panes.map((q) => q.role)])]);
  if (key === layoutKey) return;
  layoutKey = key;
  rebuilding = true;
  const old = windows;
  live.launched = Date.now();
  windows = FAKE ? openFake(plan) : plan.map(openReal);
  for (const w of old) if (!w.win.isDestroyed()) {
    for (const p of w.panes) p.contents.close();
    w.win.destroy();
  }
  rebuilding = false;
  const main = windows.find((w) => w.panes.some((p) => p.role === 'main'));
  if (!FAKE) { main.win.focus(); main.panes.find((p) => p.role === 'main').contents.focus(); }
}

function toggleFullscreen() {
  if (FAKE) return;
  fullscreen = !fullscreen;
  layout();
}

// ---------- birds in flight ----------

let search = null;

/** Asks every screen where each new thing should land, then tells them all the same flight plan. */
function sendBirds(arrivals, extra = {}) {
  finishSearch();
  search = { arrivals, extra, found: new Map(), timer: setTimeout(finishSearch, 260) };
  broadcast('find', { arrivals });
}

function finishSearch() {
  if (!search) return;
  const { arrivals, extra, found, timer } = search;
  clearTimeout(timer);
  search = null;
  const start = Date.now() + (extra.delay ?? 0);
  const flights = arrivals.flatMap((a, i) => {
    const best = (found.get(a.id) ?? []).sort((p, q) => p.rank - q.rank)[0];
    if (!best) return [];
    const from = extra.from ?? found.get(`seg:${a.seg}`)?.[0] ?? null;
    return [{ id: a.id, area: a.area, from, to: best, perch: best.perch, t0: start + i * (extra.gap ?? 420), dur: 2100 + Math.random() * 400, side: i % 2 ? 1 : -1 }];
  });
  broadcast('flights', flights);
}

// ---------- messages from the screens ----------

const today = () => iso(new Date());

/** Asks the main screen to do something and waits for its answer, for example to turn to a card's page. */
const asked = new Map();
let askId = 0;
const askMain = (what, wait = 4000) => new Promise((resolve) => {
  const main = panes().find((p) => p.role === 'main')?.contents;
  if (!main || main.isDestroyed()) { resolve(null); return; }
  const ticket = ++askId;
  const timer = setTimeout(() => { asked.delete(ticket); resolve(null); }, wait);
  asked.set(ticket, (value) => { clearTimeout(timer); asked.delete(ticket); resolve(value); });
  main.send('app', 'ask', { ticket, ...what });
});

// ---------- the connector: an AI asking for something ----------

const problems = new Map(); // coded widget id -> { version, list }
const problemsOf = (id) => problems.get(id)?.list ?? [];

/** "claude-code" and "claude-ai" are both just Claude to the person reading the message. */
const nameOf = (client) => {
  const said = String(client ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 24);
  return /claude/i.test(said) ? 'Claude' : said ? said[0].toUpperCase() + said.slice(1) : 'Your AI';
};

async function picture({ widget, screen: role = 'main' }) {
  if (widget && !store.get().deck.includes(widget)) throw new Error(`"${widget}" is not on show. Use arrange_widgets to show it.`);
  const at = await askMain({ show: widget ?? null, today: Boolean(widget) });
  if (widget && !at) throw new Error('That widget could not be found on screen. If the person is talking to Dayflock, try again in a moment.');
  const pane = panes().find((p) => p.role === role) ?? panes().find((p) => p.role === 'main');
  const shot = await pane.contents.capturePage(widget ? at : undefined);
  const { width } = shot.getSize();
  const image = width > 1600 ? shot.resize({ width: 1600, quality: 'best' }) : shot;
  return { image: image.toPNG().toString('base64'), text: widget && problemsOf(widget).length ? `Errors: ${problemsOf(widget).join('; ')}` : '' };
}

async function answerAI({ tool, args = {}, client }) {
  const who = nameOf(client);
  if (tool === 'see_screen') return picture(args);
  if (tool === 'undo') {
    if (!undoFor || !undo) throw new Error('There is nothing of yours to undo.');
    handlers.undo();
    return { text: 'Undone.' };
  }
  const before = store.get();
  const { state, data, text, say, show, arrivals = [] } = runTool(tool, args, before, { today: today(), problems: problemsOf });
  if (state === before) return { text: text ?? JSON.stringify(data, null, 1) };
  if (!undoFor || Date.now() - undoFor > 60000) undo = before;
  undoFor = Date.now();
  store.set(state);
  pushState();
  if (say) broadcast('toast', { text: `${who} ${say}`, undo: true });
  if (tool === 'save_widget') problems.delete(data.id);
  if (show) await askMain({ show });
  if (arrivals.length) sendBirds(arrivals, { gap: 260 });
  if (tool !== 'save_widget') return { text: text ?? JSON.stringify(data, null, 1) };
  // Give the new code a moment to run, so its errors can go straight back to whoever wrote it.
  await new Promise((done) => setTimeout(done, 1200));
  const list = problems.get(data.id)?.version === data.version ? problemsOf(data.id) : [];
  const seen = live.view === 'today' && state.deck.includes(data.id);
  return { text: JSON.stringify({ ...data, errors: list, ...(!seen && { note: 'Not checked: the Today page is not on screen. see_screen will open it.' }) }, null, 1) };
}

const PROMPT = `Connect to Dayflock, the planner app on my computer, and then help me set it up around my life.
Start by reading this file: ${path.join(ROOT, 'PROMPT.md').replaceAll('\\', '/')}`;

/** Understands it here, with plain rules and no AI. */
function sortIt(text) {
  undoFor = 0;
  const results = parseDump(text, new Date(), store.get().trackers);
  if (!results.length) { broadcast('dump', { text, results: [], at: Date.now() }); return; }
  undo = store.get();
  const { state, arrivals } = applyDump(undo, results, today());
  store.set(state);
  broadcast('dump', { text, results, arrivals, at: Date.now() });
  pushState();
  setTimeout(() => sendBirds(arrivals, { delay: 500 }), 120);
}

/** Sends what was said to the person's own Claude, and shows its answer. */
let chatId = 0;
async function talkToClaude(text) {
  const id = ++chatId;
  const show = (change) => { if (id === chatId) broadcast('chat', { said: text, ...change }); };
  show({ step: 'Claude is on it' });
  try {
    show({ answer: await assistant.ask(text, (step) => show({ step })) });
  } catch (err) {
    if (err instanceof NoClaude) handlers.do({ type: 'settings', change: { claude: false } });
    if (err.acted) { show({ answer: `Something went wrong halfway: ${err.message}` }); return; }
    if (id === chatId) broadcast('chat', null);
    sortIt(text);
    console.warn(`Claude: ${err.message}`);
    const why = err instanceof NoClaude ? 'Claude Code isn’t installed here' : 'Claude couldn’t answer';
    setTimeout(() => broadcast('toast', { text: `${why}, so Dayflock sorted it by itself` }), 300);
  }
}

const handlers = {
  do(action) {
    const before = store.get();
    undoFor = 0;
    let next = action;
    if (action.type === 'item/add' && !action.item.id) next = { ...action, item: { ...action.item, id: newId() } };
    if (action.type === 'example') next = { ...action, day: today() };
    const state = reduce(before, next);
    if (['item/remove', 'goal/remove', 'note/remove', 'example', 'fresh'].includes(action.type)) {
      undo = before;
      const what = { 'item/remove': 'Deleted', 'goal/remove': 'Goal deleted', 'note/remove': 'Note deleted', example: 'Example day loaded', fresh: 'Everything cleared' }[action.type];
      broadcast('toast', { text: what, undo: true });
    }
    store.set(state);
    pushState();
    if (action.type === 'settings' && 'third' in action.change) layout();
    if (action.type === 'settings' && 'claude' in action.change) { if (action.change.claude) assistant.warm(); else assistant.stop(); }
  },
  dump({ text }) {
    if (store.get().settings.claude) talkToClaude(text); else sortIt(text);
  },
  undo() {
    if (!undo) return;
    store.set(undo);
    undo = null;
    undoFor = 0;
    pushState();
    broadcast('toast', { text: 'Undone' });
  },
  found({ id, rank, perch, x, y }) {
    if (!search) return;
    if (!search.found.has(id)) search.found.set(id, []);
    search.found.get(id).push({ rank, perch, x, y });
  },
  fly(flight) { broadcast('flights', [{ t0: Date.now(), dur: 1700, side: 1, ...flight }]); },
  view: setView,
  answer({ ticket, value }) { asked.get(ticket)?.(value); },
  problem({ id, version, message }) {
    const known = problems.get(id);
    const list = known?.version === version ? known.list : [];
    if (list.length < 10 && !list.includes(message)) problems.set(id, { version, list: [...list, String(message).slice(0, 400)] });
  },
  connect() {
    clipboard.writeText(PROMPT);
    broadcast('toast', { text: 'Copied. Paste it into Claude Code or another AI on this computer' });
  },
  day(day) { setLive({ day }); },
  listening(on) {
    if (on) { setView('today'); if (store.get().settings.claude) assistant.warm(); }
    setLive({ listening: on, listeningAt: Date.now() });
  },
  voice(voice) { setLive({ voice }); },
  words(text) { broadcast('words', text); },
  level(level) { broadcast('level', { level, at: Date.now() }); },
  space() { broadcast('space'); },
  fullscreen: toggleFullscreen,
  quit() { app.quit(); },
  drag(d) {
    clearInterval(dragTimer);
    if (d.phase === 'end' || d.phase === 'cancel') { broadcast('drag', { ...d, ...point(d) }); return; }
    broadcast('drag', { ...d, ...point(d) });
    // The cursor is read here because it keeps working when it crosses onto the other monitor.
    if (!FAKE) dragTimer = setInterval(() => broadcast('drag', { ...d, phase: 'move', ...point(d) }), 12);
  },
};
let dragTimer = null;
const point = (d) => (FAKE ? { x: d.x, y: d.y } : screen.getCursorScreenPoint());

ipcMain.handle('hello', (e) => snapshot(e.sender));
ipcMain.on('ui', (e, channel, data) => {
  if (!panes().some((p) => p.contents === e.sender)) return;
  if (Object.hasOwn(handlers, channel)) handlers[channel](data);
});

// ---------- start ----------

app.on('second-instance', () => { for (const w of windows) { w.win.show(); w.win.focus(); } });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { rebuilding = true; clearInterval(dragTimer); store?.close(); closeBridge?.(); assistant?.stop(); });

app.whenReady().then(async () => {
  store = openStore(DATA);
  closeBridge = openBridge(DATA, answerAI);
  assistant = openAssistant(DATA);
  const allowed = ['src', 'node_modules'].map((d) => path.join(ROOT, d) + path.sep);
  protocol.handle('app', async (req) => {
    const { pathname } = new URL(req.url);
    if (req.url.startsWith(WIDGET)) return widgetPage(store.get().coded.find((c) => c.id === pathname.split('/')[2]));
    const file = path.normalize(path.join(ROOT, decodeURIComponent(pathname)));
    if (!allowed.some((a) => file.startsWith(a)) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    const res = await net.fetch(pathToFileURL(file).toString());
    const type = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm' }[path.extname(file)];
    const headers = new Headers(res.headers);
    if (type) headers.set('content-type', type);
    return new Response(res.body, { status: res.status, headers });
  });
  // The microphone is the only permission Dayflock ever needs.
  const micOnly = (permission) => permission === 'media' || permission === 'audioCapture';
  session.defaultSession.setPermissionRequestHandler((_c, permission, done, details) => done(details.isMainFrame && micOnly(permission)));
  session.defaultSession.setPermissionCheckHandler((_c, permission, _origin, details) => details.isMainFrame && micOnly(permission));

  layout();
  let t;
  const changed = () => { clearTimeout(t); t = setTimeout(layout, 700); };
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, changed);

  // For development: drives the app from a script, for example to take screenshots.
  if (process.env.DAYFLOCK_SCRIPT) {
    const { run } = await import(pathToFileURL(path.resolve(process.env.DAYFLOCK_SCRIPT)).toString());
    await run({ app, panes, handlers, store, live, broadcast, windows: () => windows, layout });
  }
});
