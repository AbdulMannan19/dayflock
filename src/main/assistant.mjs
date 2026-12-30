// Talking to Claude through Dayflock. It runs the person's own Claude Code, signed in as them, and keeps it open so
// the conversation carries on. There are two kinds: the planner's voice, which can only use Dayflock's own tools, and
// one per project, which works in that project's folder and asks the person before it changes or runs anything.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REST = 30 * 60 * 1000; // after this long in silence the program closes. The planner then starts a new conversation

export const STEPS = { get_planner: 'Looking at your planner', add_plans: 'Adding plans', change_plan: 'Changing a plan', log: 'Logging it', save_tracker: 'Making a card',
  widget_guide: 'Designing a card', save_widget: 'Building a card', see_screen: 'Checking how it looks', arrange_widgets: 'Arranging your cards', save_goal: 'Adding a goal', add_note: 'Writing it down', remove: 'Clearing it', finish_plan: 'Ticking it off', undo: 'Taking it back',
  save_project: 'Updating the project', work_on_project: 'Starting work on the project' };
export const READS = ['get_planner', 'see_screen', 'widget_guide', 'get_widget'];
const WRITES = ['Write', 'Edit', 'NotebookEdit'];

/** What Claude is doing right now, in a few words. */
function stepFor(name, input = {}) {
  const tool = name.replace('mcp__dayflock__', '');
  const file = () => path.basename(String(input.file_path ?? input.notebook_path ?? 'a file'));
  if (tool !== name) return STEPS[tool];
  switch (name) {
    case 'Bash': case 'PowerShell': return input.description || 'Running a command';
    case 'Read': return `Reading ${file()}`;
    case 'Edit': case 'NotebookEdit': return `Editing ${file()}`;
    case 'Write': return `Writing ${file()}`;
    case 'Glob': case 'Grep': return 'Looking through the files';
    case 'WebSearch': case 'WebFetch': return 'Looking online';
    default: return null;
  }
}

export class NoClaude extends Error {}
export class Stopped extends Error {}

const windows = process.platform === 'win32';

/** Ends a program and everything it started. */
function end(child) {
  child.stdin.end();
  if (windows && child.pid) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else { try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); } }
}

/** flags() gives the options for this kind of Claude. patience is how long one answer may take, or 0 for no limit. */
function openClaude({ cwd, flags, patience, onSession = () => {}, command = process.env.DAYFLOCK_CLAUDE ?? 'claude', args = [] }) {
  let child = null;
  let turn = null; // what is being answered now
  let queue = Promise.resolve();
  let waiting = 0;
  let rest = null;

  const close = () => {
    clearTimeout(rest);
    const old = child;
    child = null;
    if (old) end(old);
  };

  function start() {
    if (child) return;
    fs.mkdirSync(cwd, { recursive: true });
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^CLAUDE(CODE|_CODE)/.test(key) || key === 'ELECTRON_RUN_AS_NODE') delete env[key];
    // On Windows claude is a .cmd file, which only a shell can start. Nothing the person says goes on this line.
    const quote = (text) => (windows ? `"${text}"` : text);
    const mine = spawn(quote(command), [...args, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...flags()].map(quote), { cwd, env, shell: windows, windowsHide: true, detached: !windows });
    child = mine;
    let line = '';
    let complaint = '';
    mine.stdin.on('error', () => {});
    mine.stderr.on('data', (d) => { complaint = `${complaint}${d}`.slice(-600); });
    mine.stdout.setEncoding('utf8');
    mine.stdout.on('data', (chunk) => {
      line += chunk;
      for (let i = line.indexOf('\n'); i >= 0; i = line.indexOf('\n')) {
        const text = line.slice(0, i);
        line = line.slice(i + 1);
        let message;
        try { message = JSON.parse(text); } catch { continue; }
        if (mine === child) hear(message);
      }
    });
    const gone = (err) => {
      if (mine !== child) return;
      child = null;
      const missing = err?.code === 'ENOENT' || /not recognized|not found/i.test(complaint);
      turn?.fail(missing ? new NoClaude('Claude Code is not installed on this computer') : new Error(complaint.trim().split('\n').at(-1) || 'Claude stopped'));
    };
    mine.on('error', gone);
    mine.on('close', () => gone());
  }

  function hear(message) {
    if (message.type === 'system' && message.subtype === 'init' && message.session_id) onSession(message.session_id);
    if (!turn) return;
    if (message.type === 'assistant') {
      for (const part of message.message?.content ?? []) {
        if (part.type !== 'tool_use') continue;
        if (!READS.includes(part.name.replace('mcp__dayflock__', ''))) turn.acted = true;
        const step = stepFor(part.name, part.input);
        if (step) turn.onStep(step);
        const file = part.input?.file_path ?? part.input?.notebook_path;
        if (WRITES.includes(part.name) && typeof file === 'string') turn.writing.set(part.id, path.resolve(cwd, file));
      }
    } else if (message.type === 'user') {
      // A file counts as made or changed only once the tool says it worked, so a refused edit is not listed.
      for (const part of Array.isArray(message.message?.content) ? message.message.content : []) {
        const file = part.type === 'tool_result' && turn.writing.get(part.tool_use_id);
        if (file && !part.is_error) turn.onFile(file);
      }
    } else if (message.type === 'result') {
      const text = String(message.result ?? '').trim();
      if (message.is_error || !text) turn.fail(new Error(text || message.errors?.[0] || 'Claude did not answer'));
      else turn.finish(text);
    }
  }

  const say = (content, onStep, onFile) => new Promise((resolve, reject) => {
    clearTimeout(rest);
    const timer = patience ? setTimeout(() => { close(); mine.fail(new Error('Claude took too long')); }, patience) : null;
    const done = (fn) => (value) => { clearTimeout(timer); turn = null; clearTimeout(rest); rest = setTimeout(close, REST).unref(); fn(value); };
    const mine = { acted: false, onStep, onFile, writing: new Map(), finish: done(resolve), fail: done((err) => reject(Object.assign(err, { acted: mine.acted }))) };
    turn = mine;
    start();
    child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
  });

  return {
    warm: start,
    /** Stops what is being answered, and closes the program. */
    stop() { close(); turn?.fail(new Stopped('Stopped')); },
    /** Closes the program if nothing is being answered, so the next words start it with new settings. */
    rest() { if (!waiting) close(); },
    /** True while something is being answered or waits its turn. */
    busy: () => waiting > 0,
    /** Gives Claude's answer. Things said while it is busy wait their turn. onFile hears each file it made or changed. */
    ask(text, onStep = () => {}, files = [], onFile = () => {}) {
      waiting++;
      const answer = queue.then(async () => say(files.length ? (await import('./files.mjs')).forClaude(text, files) : text, onStep, onFile)).finally(() => { waiting--; });
      queue = answer.catch(() => {});
      return answer;
    },
  };
}

/** Tells Claude Code where Dayflock's connector is, and which kind of Claude is using it. */
function connector(dir, name, inside) {
  const home = path.join(dir, 'claude');
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(home, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { dayflock: { command: 'node', args: [path.join(ROOT, 'src/connector/server.mjs')], env: { DAYFLOCK_DATA: path.resolve(dir), DAYFLOCK_INSIDE: inside } } } }));
  return file;
}

/** The planner's voice. It is given Dayflock's tools and nothing else: no files, no commands, no web. */
/** The models a person can choose in Settings. */
export const MODELS = ['opus', 'sonnet', 'haiku'];
const pick = (model) => (MODELS.includes(model?.()) ? model() : 'opus');

export const openAssistant = (dir, swap = {}, model) => openClaude({
  cwd: path.join(dir, 'claude'), patience: 180 * 1000, ...swap,
  flags: () => ['--model', pick(model), '--effort', 'low', '--tools', '', '--strict-mcp-config', '--mcp-config', connector(dir, 'connector', 'planner'), '--allowedTools', 'mcp__dayflock',
    '--setting-sources', '', '--no-session-persistence', '--append-system-prompt-file', path.join(ROOT, 'src/main/assistant.md')],
});

export const homeOf = (dir, project) => project.folder ?? path.join(dir, 'work', project.id);

/** Claude Code working in one project's folder, with the person's own Claude settings. project() gives the newest version. */
export function openWorker(dir, project, onSession, swap = {}, model) {
  const { id } = project();
  return openClaude({
    cwd: homeOf(dir, project()), patience: 0, onSession, ...swap,
    flags: () => {
      const { name, note, tasks, files, session } = project();
      const brief = path.join(dir, 'claude', `project-${id}.md`);
      const config = connector(dir, `project-${id}`, `project:${id}`);
      fs.writeFileSync(brief, `${fs.readFileSync(path.join(ROOT, 'src/main/worker.md'), 'utf8')}
# The project when this conversation was opened
Name: ${name}
Id in Dayflock: ${id}

Notes:
${note || '(none yet)'}

Tasks:
${tasks.map((t) => `- [${t.done ? 'x' : ' '}] ${t.text} (id ${t.id})`).join('\n') || '(none yet)'}

Files the person pinned:
${files.map((f) => `- ${f.path}`).join('\n') || '(none)'}
`);
      const kept = path.join(dir, 'files');
      fs.mkdirSync(kept, { recursive: true });
      return ['--model', pick(model), '--permission-mode', 'default', '--permission-prompt-tool', 'mcp__dayflock__approve', '--mcp-config', config, '--allowedTools', 'mcp__dayflock', '--add-dir', kept,
        '--append-system-prompt-file', brief, ...(/^[0-9a-f-]{36}$/.test(session ?? '') ? ['--resume', session] : [])];
    },
  });
}
