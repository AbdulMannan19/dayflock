import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NoClaude, openAssistant } from '../src/main/assistant.mjs';

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dayflock-'));

/** A stand-in that speaks the same lines as Claude Code. */
const pretend = (home, code) => { const file = path.join(home, 'claude.mjs'); fs.writeFileSync(file, code); return { command: process.execPath, args: [file] }; };
const TALKS = `import readline from 'node:readline'; let n = 0; const out = (o) => console.log(JSON.stringify(o));
readline.createInterface({ input: process.stdin }).on('line', (l) => { const said = JSON.parse(l).message.content; n++;
  if (said === 'die') { out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__dayflock__log' }] } }); setTimeout(() => process.exit(1), 50); return; }
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__dayflock__log' }] } }); setTimeout(() => out({ type: 'result', result: n + ' ' + said }), 30); });`;

test('answers come back in order and the conversation stays open', async () => {
  const home = dir();
  const claude = openAssistant(home, pretend(home, TALKS));
  const steps = [];
  const [a, b] = await Promise.all([claude.ask('one', (s) => steps.push(s)), claude.ask('two')]);
  assert.deepEqual([a, b, steps], ['1 one', '2 two', ['Logging it']]);
  claude.stop();
});

test('a crash is reported, says if something was already changed, and the next words start again', async () => {
  const home = dir();
  const claude = openAssistant(home, pretend(home, TALKS));
  await assert.rejects(claude.ask('die'), (err) => err.acted === true);
  assert.equal(await claude.ask('again'), '1 again');
  claude.stop();
});

test('no Claude Code on the computer is told apart from other trouble', async () => {
  await assert.rejects(openAssistant(dir(), { command: 'no-such-claude' }).ask('hi'), NoClaude);
});

const WRITES = `import readline from 'node:readline'; const out = (o) => console.log(JSON.stringify(o));
readline.createInterface({ input: process.stdin }).on('line', () => {
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Write', input: { file_path: 'notes.md' } }, { type: 'tool_use', id: 'b', name: 'Edit', input: { file_path: 'refused.md' } }, { type: 'tool_use', id: 'c', name: 'Read', input: { file_path: 'read.md' } }] } });
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a' }, { type: 'tool_result', tool_use_id: 'b', is_error: true }, { type: 'tool_result', tool_use_id: 'c' }] } });
  out({ type: 'result', result: 'done' }); });`;

test('files Claude made or changed are reported, but not refused edits or files it only read', async () => {
  const home = dir();
  const claude = openAssistant(home, pretend(home, WRITES));
  const files = [];
  assert.equal(await claude.ask('write it', () => {}, [], (f) => files.push(f)), 'done');
  assert.deepEqual(files, [path.join(home, 'claude', 'notes.md')]);
  claude.stop();
});

const SAYS_MODEL = `import readline from 'node:readline';
readline.createInterface({ input: process.stdin }).on('line', () => console.log(JSON.stringify({ type: 'result', result: process.argv[process.argv.indexOf('--model') + 1] })));`;

test('the model chosen in Settings is the one Claude starts with, and anything unknown falls back to Opus', async () => {
  const home = dir();
  let model = 'haiku';
  const claude = openAssistant(home, pretend(home, SAYS_MODEL), () => model);
  assert.equal(await claude.ask('hi'), 'haiku');
  model = 'gpt';
  claude.rest();
  assert.equal(await claude.ask('hi'), 'opus');
  claude.stop();
});
