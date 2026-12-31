import { app, BaseWindow, BrowserWindow, WebContentsView, clipboard, desktopCapturer, dialog, ipcMain, net, protocol, screen, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { planWindows, splitPanes } from './displays.mjs';
import { openStore } from './store.mjs';
import { applyDump, isOutside, newId, reduce } from '../shared/state.mjs';
import { parseDump } from '../shared/parse.mjs';
import { iso } from '../shared/dates.mjs';
import { openBridge } from '../connector/bridge.mjs';
import { runTool } from '../connector/run.mjs';
import { widgetPage } from './widget-page.mjs';
import { NoClaude, Stopped, homeOf, openAssistant, openWorker } from './assistant.mjs';
import { openChats } from './chats.mjs';
import { takeFile } from './files.mjs';
import { openOutside } from './outside.mjs';
import { openSecrets } from './secrets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = process.env.DAYFLOCK_DATA ?? path.join(ROOT, 'data');
const WINDOWED = process.argv.includes('--windowed');
// Test hook: "x,y,w,h;x,y,w,h" pretends these monitors exist and draws them without opening windows.
const FAKE = process.env.DAYFLOCK_FAKE_DISPLAYS;

app.setAppUserModelId('dayflock');

/** Windows joins a pinned shortcut and the running app into one taskbar button only when both carry the same app id.
 *  Dayflock's own shortcuts (pinned, Start menu, desktop) that start this copy are given that id. */
function markShortcuts() {
  if (process.platform !== 'win32') return;
  const home = app.getPath('appData');
  const places = [path.join(home, 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar'), path.join(home, 'Microsoft/Windows/Start Menu/Programs'), app.getPath('desktop')];
  for (const dir of places) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => /\.lnk$/i.test(n)); } catch { continue; }
    for (const name of names) {
      const file = path.join(dir, name);
      try {
        const link = shell.readShortcutLink(file);
        const ours = path.resolve(link.target) === path.resolve(process.execPath) && path.resolve(link.args.replace(/^"|"$/g, '') || '.', '.') === path.resolve(ROOT);
        if (ours && link.appUserModelId !== 'dayflock') shell.writeShortcutLink(file, 'update', { appUserModelId: 'dayflock' });
      } catch {}
    }
  }
}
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
let claude = null; // the planner's voice, through Claude Code
let chats;
let secrets;
let outside;
const workers = new Map(); // project id -> Claude working in its folder
const doing = {}; // chat -> { step, ask }, while it is being answered
let windows = []; // { win, panes: [{ role, rect, contents, view? }] }
let undo = null;
let undoFor = 0; // when an AI last changed something, so one request of many steps is undone in one go
let fullscreen = !WINDOWED;

// Shared by every screen, but never saved.
const live = {
  launched: 0, view: 'today', viewAt: 0, viewFrom: 'today', day: null,
  listening: false, listeningAt: 0, voice: { status: 'idle', progress: 0 },
  project: null, outside: {}, news: [], // news: chats with an answer not looked at yet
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
  fullscreen, chats: chats.all(), doing,
});

const pushState = () => broadcast('state', store.get());
const setLive = (change) => { Object.assign(live, change); broadcast('live', live); };

/** The chat that is open on the main screen, if any. */
const threadOnShow = () => (live.view === 'chat' ? 'main' : live.view === 'projects' ? live.project : null);
const seen = () => { const at = threadOnShow(); if (at && live.news.includes(at)) setLive({ news: live.news.filter((t) => t !== at) }); };

function setView(view) {
  if (view === live.view) return;
  setLive({ viewFrom: live.view, view, viewAt: Date.now() });
  seen();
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
  const win = new BaseWindow({ ...size, title: 'Dayflock', icon: path.join(ROOT, process.platform === 'win32' ? 'assets/icon.ico' : 'assets/icon.png'), backgroundColor: '#0b2023', autoHideMenuBar: true, show: false, minWidth: 480, minHeight: 480 });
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
  // One taskbar button for Dayflock: the window with the main screen. The others follow it when it is hidden or shown.
  if (!list.some((p) => p.role === 'main')) win.setSkipTaskbar(true);
  else {
    // So "Pin to taskbar" on the running app makes a pin that starts Dayflock, not a bare Electron.
    if (process.platform === 'win32') win.setAppDetails({ appId: 'dayflock', appIconPath: path.join(ROOT, 'assets/icon.ico'), relaunchCommand: `"${process.execPath}" "${ROOT}"`, relaunchDisplayName: 'Dayflock' });
    const others = () => windows.filter((o) => o.win !== win && !o.win.isDestroyed()).map((o) => o.win);
    win.on('minimize', () => others().forEach((o) => o.minimize()));
    win.on('restore', () => others().forEach((o) => o.restore()));
  }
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
  const plan = planWindows(displays, { primaryId, third: store.get().settings.third, screens: store.get().settings.screens });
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

async function answerAI({ tool, args = {}, client, inside = '' }) {
  const who = nameOf(client);
  if (tool === 'approve') return approve(inside.replace('project:', ''), args);
  if (tool === 'work_on_project') {
    const project = store.get().projects.find((p) => p.id === args.project);
    if (!project) throw new Error('There is no project with that id. Call get_planner to see the ids.');
    talk(project.id, args.request);
    return { text: `Started on "${project.name}". The answer will show in that project's chat.` };
  }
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
  outside.changed();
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

// ---------- talking to Claude ----------

/** Claude, or null when Dayflock sorts things by its own rules. */
const brain = () => (store.get().settings.ai === 'claude' ? claude : null);
/** The Claude model chosen in Settings. */
const modelNow = () => store.get().settings.model ?? 'opus';

function workerFor(id) {
  if (!workers.has(id)) {
    const project = () => store.get().projects.find((p) => p.id === id);
    workers.set(id, openWorker(DATA, project, (session) => {
      if (project() && project().session !== session) { store.set(reduce(store.get(), { type: 'project/save', project: { id, session } })); pushState(); }
    }, {}, modelNow));
  }
  return workers.get(id);
}

const pushChat = (thread) => broadcast('thread', { thread, list: chats.get(thread), doing: doing[thread] ?? null });
const setDoing = (thread, now) => { if (now) doing[thread] = { ...doing[thread], ...now }; else delete doing[thread]; pushChat(thread); };
const nameOfThread = (thread) => store.get().projects.find((p) => p.id === thread)?.name ?? 'Chat';

/** A chat with an answer the person hasn't seen gets a mark, and a message on screen. */
function news(thread, text) {
  if (threadOnShow() === thread) return;
  if (!live.news.includes(thread)) setLive({ news: [...live.news, thread] });
  // On Today each project's bubble says it in its own speech bubble, so no message pops up there.
  if (live.view === 'today' && thread !== 'main') return;
  broadcast('toast', { text, thread });
}

/** Says something in a chat: "main", or a project's id. */
async function talk(thread, text, files = []) {
  const project = thread === 'main' ? null : store.get().projects.find((p) => p.id === thread);
  if (thread !== 'main' && !project) return;
  const ai = project ? workerFor(thread) : brain();
  if (!ai) return;
  chats.add(thread, { who: 'you', text, files: files.map(({ id, name, kind }) => ({ id, name, kind })) });
  setDoing(thread, { step: 'Thinking' });
  let end;
  const made = new Set(); // files Claude made or changed while answering, listed under its answer
  try {
    end = { who: 'ai', text: await ai.ask(text, (step) => setDoing(thread, { step }), files, (file) => made.add(file)) };
  } catch (err) {
    end = err instanceof Stopped ? { who: 'ai', text: 'Stopped.', bad: true }
      : { who: 'ai', bad: true, text: err instanceof NoClaude ? 'Claude Code isn’t installed on this computer. Install it and sign in, then try again.' : `That didn’t work: ${err.message}` };
  }
  if (thread !== 'main' && !store.get().projects.some((p) => p.id === thread)) return;
  if (made.size) end.made = [...made].map((file) => ({ path: file, name: path.basename(file) }));
  chats.add(thread, end);
  setDoing(thread, ai.busy() ? { step: 'Thinking' } : null);
  news(thread, `${nameOfThread(thread)}: ${end.bad ? 'something needs a look' : 'there’s an answer'}`);
}

/** Something said on the Today page: the answer shows there in large letters, and is kept in the chat. */
let chatId = 0;
async function talkOnToday(text) {
  const id = ++chatId;
  const ai = brain();
  const show = (change) => { if (id === chatId) broadcast('chat', { said: text, ...change }); };
  const step = (what) => { show({ step: what }); setDoing('main', { step: what }); };
  chats.add('main', { who: 'you', text });
  step('Claude is on it');
  const end = (message) => { chats.add('main', { who: 'ai', ...message }); setDoing('main', ai.busy() ? { step: 'Thinking' } : null); };
  try {
    const answer = await ai.ask(text, step);
    end({ text: answer });
    show({ answer });
  } catch (err) {
    if (err instanceof Stopped) { end({ text: 'Stopped.', bad: true }); if (id === chatId) broadcast('chat', null); return; }
    if (err instanceof NoClaude) handlers.do({ type: 'settings', change: { ai: 'off' } });
    if (err.acted) { const what = `Something went wrong halfway: ${err.message}`; end({ text: what, bad: true }); show({ answer: what }); return; }
    if (id === chatId) broadcast('chat', null);
    const why = err instanceof NoClaude ? 'Claude Code isn’t installed here' : 'Claude couldn’t answer';
    end({ text: `${why} (${err.message}), so Dayflock sorted it by itself.`, bad: true });
    sortIt(text);
    console.warn(`Claude: ${err.message}`);
    setTimeout(() => broadcast('toast', { text: `${why}, so Dayflock sorted it by itself` }), 300);
  }
}

// ---------- asking the person before Claude does something on their computer ----------

const EDITS = ['Edit', 'Write', 'NotebookEdit'];
const editsOk = new Set(); // projects whose files may be edited without asking, until Dayflock closes
const allOk = new Set(); // projects where the person pressed Allow all: nothing is asked, until Dayflock closes
const asks = new Map();
let approvalId = 0;

async function approve(thread, { tool_name: tool, input }) {
  const project = store.get().projects.find((p) => p.id === thread);
  const no = (message) => ({ text: JSON.stringify({ behavior: 'deny', message }) });
  if (!project) return no('Dayflock could not tell which project this is for.');
  const file = input.file_path ?? input.notebook_path;
  const home = path.resolve(homeOf(DATA, project));
  const inside = file ? path.relative(home, path.resolve(home, file)) : '';
  // Hidden folders such as .git and .claude hold settings that can run things, so those always ask.
  const inFolder = Boolean(inside) && !path.isAbsolute(inside) && !inside.split(path.sep).some((part) => part.startsWith('.'));
  const edits = EDITS.includes(tool) && inFolder;
  if ((edits && editsOk.has(thread)) || (allOk.has(thread) && tool !== 'AskUserQuestion')) return { text: JSON.stringify({ behavior: 'allow', updatedInput: input }) };
  const id = ++approvalId;
  const ask = tool === 'AskUserQuestion' ? { id, questions: input.questions }
    : { id, title: { Bash: 'Run this command?', PowerShell: 'Run this command?', Write: 'Write this file?', Edit: 'Change this file?', WebFetch: 'Open this page?', WebSearch: 'Search the web?', Read: 'Read this file?' }[tool] ?? `Use ${tool.replace(/^mcp__/, '').replaceAll('__', ': ').replaceAll('_', ' ')}?`,
      why: input.description ?? null, detail: input.command ?? (file ? `${file}${input.new_string !== undefined ? `\n\n- ${input.old_string}\n+ ${input.new_string}` : input.content !== undefined ? `\n\n${input.content}` : ''}` : input.url ?? input.query ?? JSON.stringify(input, null, 2)), edits };
  const answer = await new Promise((resolve) => {
    asks.set(id, { thread, resolve });
    setDoing(thread, { asks: [...(doing[thread]?.asks ?? []), ask] });
    news(thread, `${project.name} needs your OK`);
  });
  asks.delete(id);
  if (doing[thread]) setDoing(thread, { asks: (doing[thread].asks ?? []).filter((a) => a.id !== id) });
  if (answer.answers) return { text: JSON.stringify({ behavior: 'allow', updatedInput: { ...input, answers: answer.answers } }) };
  if (!answer.ok) return no(answer.why ?? 'The person said no.');
  if (answer.always && edits) editsOk.add(thread);
  if (answer.everything) allOk.add(thread);
  return { text: JSON.stringify({ behavior: 'allow', updatedInput: input }) };
}

const OUTSIDE = { google: 'Google Calendar', todo: 'Microsoft To Do' };
/** Files that would run as a program when opened. Dayflock shows these in their folder rather than opening them. */
const RUNS = /\.(exe|com|bat|cmd|ps1|psm1|psd1|vbs|vbe|js|jse|mjs|cjs|wsf|wsh|msi|msp|msc|lnk|url|scr|hta|reg|cpl|jar|py|pyw|sh|appref-ms|application|gadget|inf|pif|scf|ws|xll)$/i;

const handlers = {
  do(action) {
    const before = store.get();
    if (['item/edit', 'item/move', 'item/remove'].includes(action.type) && isOutside(before, action.id)) {
      broadcast('toast', { text: `This comes from ${OUTSIDE[before.items.find((i) => i.id === action.id).from]}. Change it there and it changes here` });
      return;
    }
    undoFor = 0;
    let next = action;
    if (action.type === 'item/add' && !action.item.id) next = { ...action, item: { ...action.item, id: newId() } };
    if (action.type === 'example') next = { ...action, day: today() };
    const state = reduce(before, next);
    if (action.type === 'project/remove') { workers.get(action.id)?.stop(); workers.delete(action.id); if (live.project === action.id) setLive({ project: null }); }
    if (['item/remove', 'goal/remove', 'note/remove', 'project/remove', 'example', 'fresh'].includes(action.type)) {
      undo = before;
      const what = { 'item/remove': 'Deleted', 'goal/remove': 'Goal deleted', 'note/remove': 'Note deleted', 'project/remove': 'Project removed. Its folder is untouched', example: 'Example day loaded', fresh: 'Cleared' }[action.type];
      broadcast('toast', { text: what, undo: true });
    }
    store.set(state);
    pushState();
    outside.changed();
    if (action.type !== 'settings') return;
    if ('third' in action.change || 'screens' in action.change) layout();
    if ('model' in action.change) { claude?.rest(); for (const w of workers.values()) w.rest(); }
    if ('ai' in action.change) { if (action.change.ai === 'claude') claude.warm(); else claude.stop(); }
  },
  /** Words by voice or keyboard. They go to whatever is open: a project, the chat, or the planner. */
  dump({ text }) {
    const at = threadOnShow();
    if (at && (at !== 'main' || brain())) talk(at, text);
    else if (brain()) talkOnToday(text);
    else { setView('today'); sortIt(text); }
  },
  talk({ thread, text, files = [] }) { if (thread !== 'main' || brain()) talk(thread, String(text ?? ''), files.filter((f) => typeof f?.path === 'string')); },
  stop(thread) {
    for (const [id, ask] of asks) if (ask.thread === thread) { asks.delete(id); ask.resolve({ ok: false, why: 'The person pressed Stop.' }); }
    if (thread === 'main') brain()?.stop(); else workers.get(thread)?.stop();
  },
  approve({ id, ...answer }) { asks.get(id)?.resolve(answer); },
  /** A clean slate: the messages go, and Claude forgets the conversation. */
  forget(thread) {
    handlers.stop(thread);
    editsOk.delete(thread);
    allOk.delete(thread);
    if (store.get().projects.some((p) => p.id === thread)) { store.set(reduce(store.get(), { type: 'project/save', project: { id: thread, session: null } })); pushState(); }
    chats.clear(thread);
    setDoing(thread, null);
  },
  project(id) { setLive({ project: id }); seen(); },
  reveal(file) { if (fs.existsSync(file)) shell.showItemInFolder(path.resolve(file)); else broadcast('toast', { text: 'That file isn’t there any more' }); },
  /** Opens the project's CLAUDE.md, the file Claude Code reads for that folder. */
  brief(id) {
    const project = store.get().projects.find((p) => p.id === id);
    if (!project) return;
    const file = path.join(homeOf(DATA, project), 'CLAUDE.md');
    if (!fs.existsSync(file)) { broadcast('toast', { text: `${project.name} has no CLAUDE.md yet` }); return; }
    shell.openPath(file).then((why) => why && broadcast('toast', { text: `Couldn’t open it: ${why}` }));
  },
  /** Opens a file Claude made or changed, in the program that usually opens it. Only files listed in a chat, and
   *  anything that would run as a program is shown in its folder instead of opened. */
  open(file) {
    const listed = Object.values(chats.all()).some((list) => list.some((m) => m.made?.some((f) => f.path === file)));
    if (!listed) return;
    if (!fs.existsSync(file)) { broadcast('toast', { text: 'That file isn’t there any more' }); return; }
    if (RUNS.test(file)) { shell.showItemInFolder(path.resolve(file)); return; }
    shell.openPath(path.resolve(file)).then((why) => why && broadcast('toast', { text: `Couldn’t open it: ${why}` }));
  },
  link(url) { if (/^https:\/\/([a-z0-9-]+\.)*(google\.com|microsoft\.com|live\.com|azure\.com|office\.com)\//.test(url)) shell.openExternal(url); },
  disconnect(id) { outside.disconnect(id); },
  sync(id) { outside.sync(id); },
  undo() {
    if (!undo) return;
    store.set(undo);
    undo = null;
    undoFor = 0;
    pushState();
    outside.changed();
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
    if (on) {
      if (!threadOnShow()) setView('today');
      if (threadOnShow() === null || live.view === 'chat') brain()?.warm();
    }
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
/** Hides Dayflock for a moment, so the picture shows what is behind it. */
async function screenshot() {
  const at = panes().find((p) => p.role === 'main') ?? panes()[0];
  if (FAKE) return takeFile(DATA, { name: 'screenshot.png', bytes: (await at.contents.capturePage()).toPNG() });
  const { win } = windows.find((w) => w.panes.includes(at));
  const display = screen.getDisplayMatching(win.getBounds());
  const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
  for (const w of windows) w.win.setOpacity(0);
  await new Promise((done) => setTimeout(done, 350));
  try {
    const shots = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const shot = shots.find((s) => s.display_id === String(display.id)) ?? shots[0];
    return takeFile(DATA, { name: 'screenshot.png', bytes: shot.thumbnail.toPNG() });
  } finally { for (const w of windows) w.win.setOpacity(1); }
}

/** What the screens can ask for and wait on. */
const questions = {
  attach: (files) => files.map((f) => takeFile(DATA, f)),
  screenshot,
  async folder(id) {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'Choose the project’s folder', properties: ['openDirectory', 'createDirectory'] });
    if (canceled || !store.get().projects.some((p) => p.id === id)) return null;
    // Claude starts afresh in the new folder.
    workers.get(id)?.stop();
    workers.delete(id);
    handlers.do({ type: 'project/save', project: { id, folder: filePaths[0], session: null } });
    return filePaths[0];
  },
  /** The newest things in a project's folder. */
  recent(id) {
    const project = store.get().projects.find((p) => p.id === id);
    if (!project?.folder) return [];
    return fs.readdirSync(project.folder, { withFileTypes: true }).filter((e) => !/^[.$]|^(node_modules|System Volume Information)$/.test(e.name))
      .flatMap((e) => { try { const file = path.join(project.folder, e.name); return [{ name: e.name, path: file, folder: e.isDirectory(), at: fs.statSync(file).mtimeMs }]; } catch { return []; } })
      .sort((a, b) => b.at - a.at).slice(0, 12);
  },
  connect: ({ id, client }) => outside.connect(id, client),
};
ipcMain.handle('ask', async (e, what, data) => {
  if (!panes().some((p) => p.contents === e.sender) || !Object.hasOwn(questions, what)) return { error: 'Not allowed' };
  try { return { value: await questions[what](data) }; } catch (err) { return { error: err.message }; }
});

ipcMain.on('ui', (e, channel, data) => {
  if (!panes().some((p) => p.contents === e.sender)) return;
  if (Object.hasOwn(handlers, channel)) handlers[channel](data);
});

// ---------- start ----------

app.on('second-instance', () => { for (const w of windows) { w.win.show(); w.win.focus(); } });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { rebuilding = true; clearInterval(dragTimer); store?.close(); closeBridge?.(); outside?.close(); claude?.stop(); for (const w of workers.values()) w.stop(); });

app.whenReady().then(async () => {
  markShortcuts();
  store = openStore(DATA);
  chats = openChats(DATA);
  secrets = openSecrets(DATA);
  claude = openAssistant(DATA, {}, modelNow);
  outside = openOutside({ secrets, state: () => store.get(), change: (action) => { store.set(reduce(store.get(), action)); pushState(); },
    onStatus: (status) => setLive({ outside: status }), open: (url) => shell.openExternal(url) });
  live.outside = outside.status();
  closeBridge = openBridge(DATA, answerAI);
  const allowed = ['src', 'node_modules'].map((d) => path.join(ROOT, d) + path.sep);
  protocol.handle('app', async (req) => {
    const { pathname } = new URL(req.url);
    if (req.url.startsWith(WIDGET)) return widgetPage(store.get().coded.find((c) => c.id === pathname.split('/')[2]));
    const kept = pathname.match(/^\/kept\/([^/]+)$/);
    if (kept) {
      const picture = path.join(DATA, 'files', path.basename(decodeURIComponent(kept[1])));
      return fs.existsSync(picture) ? net.fetch(pathToFileURL(picture).toString()) : new Response('Not found', { status: 404 });
    }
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
    await run({ app, panes, handlers, questions, store, chats, doing, live, broadcast, windows: () => windows, layout });
  }
});
