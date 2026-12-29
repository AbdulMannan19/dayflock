// Talking to Claude through Dayflock. It runs the person's own Claude Code, signed in as them, and keeps it open so
// the conversation carries on. It is given Dayflock's connector and nothing else: no files, no commands, no web.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REST = 30 * 60 * 1000; // after this long in silence the next words start a new conversation
const PATIENCE = 180 * 1000;

const STEPS = { get_planner: 'Looking at your planner', add_plans: 'Adding plans', change_plan: 'Changing a plan', log: 'Logging it', save_tracker: 'Making a card',
  widget_guide: 'Designing a card', save_widget: 'Building a card', see_screen: 'Checking how it looks', arrange_widgets: 'Arranging your cards', save_goal: 'Adding a goal', add_note: 'Writing it down', remove: 'Clearing it', finish_plan: 'Ticking it off', undo: 'Taking it back' };

export class NoClaude extends Error {}

/** command and args can be swapped in tests. */
export function openAssistant(dir, { command = process.env.DAYFLOCK_CLAUDE ?? 'claude', args = [] } = {}) {
  let child = null;
  let turn = null; // what is being answered now
  let queue = Promise.resolve();
  let rest = null;

  const stop = () => {
    clearTimeout(rest);
    const old = child;
    child = null;
    if (old) { old.stdin.end(); old.kill(); }
  };

  function start() {
    if (child) return;
    const home = path.join(dir, 'claude');
    fs.mkdirSync(home, { recursive: true });
    const config = path.join(home, 'connector.json');
    fs.writeFileSync(config, JSON.stringify({ mcpServers: { dayflock: { command: 'node', args: [path.join(ROOT, 'src/connector/server.mjs')], env: { DAYFLOCK_DATA: path.resolve(dir) } } } }));
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^CLAUDE(CODE|_CODE)/.test(key) || key === 'ELECTRON_RUN_AS_NODE') delete env[key];
    // On Windows claude is a .cmd file, which only a shell can start. Nothing the person says goes on this line.
    const shell = process.platform === 'win32';
    const quote = (s) => (shell ? `"${s}"` : s);
    const mine = spawn(shell ? quote(command) : command, [...args.map(quote), '-p', '--model', 'sonnet', '--effort', 'low', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--tools', quote(''), '--strict-mcp-config', '--mcp-config', quote(config), '--allowedTools', 'mcp__dayflock', '--setting-sources', quote(''), '--no-session-persistence',
      '--append-system-prompt-file', quote(path.join(ROOT, 'src/main/assistant.md'))], { cwd: home, env, shell, windowsHide: true });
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
    if (!turn) return;
    if (message.type === 'assistant') {
      for (const part of message.message?.content ?? []) {
        if (part.type !== 'tool_use') continue;
        const tool = part.name.replace('mcp__dayflock__', '');
        if (tool !== 'get_planner' && tool !== 'see_screen' && tool !== 'widget_guide') turn.acted = true;
        turn.onStep(STEPS[tool] ?? 'Working on it');
      }
    } else if (message.type === 'result') {
      const text = String(message.result ?? '').trim();
      if (message.is_error || !text) turn.fail(new Error(text || 'Claude did not answer'));
      else turn.finish(text);
    }
  }

  const say = (text, onStep) => new Promise((resolve, reject) => {
    clearTimeout(rest);
    const timer = setTimeout(() => { stop(); mineFail(new Error('Claude took too long')); }, PATIENCE);
    const end = (fn) => (value) => { clearTimeout(timer); turn = null; rest = setTimeout(stop, REST).unref(); fn(value); };
    const mineFail = end((err) => reject(Object.assign(err, { acted: mine.acted })));
    const mine = { acted: false, onStep, finish: end(resolve), fail: mineFail };
    turn = mine;
    start();
    child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`);
  });

  return {
    warm: start,
    stop,
    /** Gives Claude's answer. Things said while it is busy wait their turn. */
    ask(text, onStep = () => {}) {
      const answer = queue.then(() => say(text, onStep));
      queue = answer.catch(() => {});
      return answer;
    },
  };
}
