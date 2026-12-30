import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyState, exampleState, itemsOn, reduce } from '../src/shared/state.mjs';
import { pagesOf, pageWith, valueOn, widgetData } from '../src/shared/widgets.mjs';
import { parseDump } from '../src/shared/parse.mjs';
import { addDays } from '../src/shared/dates.mjs';
import { runTool } from '../src/connector/run.mjs';
import { askApp, openBridge } from '../src/connector/bridge.mjs';
import { checked } from '../src/connector/tools.mjs';

const TODAY = '2027-01-05';
const use = (state, ...calls) => calls.reduce((s, [tool, args]) => runTool(tool, args, s, { today: TODAY }).state, state);
const WEIGHT = ['save_tracker', { name: 'Weight', unit: 'kg', look: 'line', keeps: 'latest', goal: 85, words: ['weigh'] }];
const PROTEIN = ['save_tracker', { name: 'Protein', unit: 'g', goal: 160 }];

test('weight keeps its latest value and protein adds up', () => {
  const s = use(emptyState(), WEIGHT, PROTEIN, ['log', { entries: [
    { tracker: 'Weight', value: 78, day: '2027-01-03' }, { tracker: 'protein', value: 40 }, { tracker: 'protein', value: 30 }] }]);
  const [weight, protein] = s.trackers;
  assert.equal(valueOn(s, weight, TODAY), 78);
  assert.equal(valueOn(s, weight, '2027-01-02'), null);
  assert.equal(valueOn(s, protein, TODAY), 70);
  assert.equal(valueOn(s, protein, '2027-01-04'), 0);
});

test('built-in numbers can be added to or set, and supplements ticked', () => {
  const s = use(emptyState(), ['log', { entries: [{ tracker: 'water', value: 2 }, { tracker: 'water', value: 1 }, { tracker: 'steps', value: 9000, how: 'set' }, { tracker: 'sleep', value: 7.5 }, { tracker: 'vitamin d', value: 1 }] }]);
  assert.deepEqual(s.logs[TODAY], { water: 3, sleep: 7.5, pages: 0, steps: 9000, supplements: { 'Vitamin D': true } });
});

test('one bad entry logs nothing', () => {
  const s = use(emptyState(), WEIGHT);
  assert.throws(() => use(s, ['log', { entries: [{ tracker: 'weight', value: 78 }, { tracker: 'bench', value: 80 }] }]), /Nothing is called "bench"/);
  assert.throws(() => use(s, ['log', { entries: [{ tracker: 'weight', value: 78, day: '2027-01-06' }] }]), /future/);
  assert.deepEqual(s.entries, {});
});

test('own trackers can be said out loud', () => {
  const { trackers } = use(emptyState(), WEIGHT, PROTEIN);
  const got = parseDump('I weigh 78.4 kilos and I had 40 grams of protein. Buy protein powder tomorrow', new Date(2027, 0, 5, 9), trackers);
  assert.deepEqual(got.map((r) => [r.type, r.id ?? r.title, r.amount]), [['log', 'weight', 78.4], ['log', 'protein', 40], ['item', 'Buy protein powder', undefined]]);
});

test('changing one day of a repeating plan leaves the rest', () => {
  let s = use(emptyState(), ['add_plans', { plans: [{ title: 'Gym', date: TODAY, time: '18:00', repeat: 'daily' }] }]);
  s = use(s, ['change_plan', { id: s.items[0].id, on: '2027-01-06', time: '19:00' }]);
  assert.deepEqual([TODAY, '2027-01-06', '2027-01-07'].map((d) => itemsOn(s, d).map((i) => i.time)), [['18:00'], ['19:00'], ['18:00']]);
});

test('cancelling one day of a repeating plan leaves the rest', () => {
  let s = use(emptyState(), ['add_plans', { plans: [{ title: 'Gym', date: TODAY, repeat: 'daily' }] }]);
  s = use(s, ['remove', { what: 'plan', id: s.items[0].id, on: '2027-01-06' }]);
  assert.deepEqual([TODAY, '2027-01-06', '2027-01-07'].map((d) => itemsOn(s, d).length), [1, 0, 1]);
});

test('cards split into pages, and hidden ones are kept', () => {
  let s = use(emptyState(), WEIGHT, PROTEIN, ['save_widget', { name: 'Now reading', html: '<p>Hi</p>', size: 'wide' }]);
  assert.ok(pagesOf(s).length > 1);
  assert.equal(pageWith(s, 'water'), 0);
  s = use(s, ['arrange_widgets', { ids: ['weight', 'now-reading'] }]);
  assert.deepEqual(pagesOf(s).flat().map((c) => c.id), ['weight', 'now-reading']);
  assert.equal(s.trackers.length, 2);
  assert.throws(() => use(s, ['arrange_widgets', { ids: ['nope'] }]), /no widget "nope"/);
});

test('ids can not clash', () => {
  const s = use(emptyState(), WEIGHT);
  assert.throws(() => use(s, ['save_widget', { name: 'Weight', html: 'x' }]), /taken/);
  assert.throws(() => use(s, ['save_tracker', { name: 'Water' }]), /built in/);
});

test('own cards survive the example day coming and going', () => {
  let s = use(exampleState(TODAY), WEIGHT, ['log', { entries: [{ tracker: 'weight', value: 78 }] }]);
  s = use(s, ['start_empty', {}]);
  assert.equal(s.items.length, 0);
  assert.equal(s.entries.weight[TODAY], 78);
  assert.throws(() => use(s, ['start_empty', {}]), /real planner/);
  assert.deepEqual(reduce(s, { type: 'fresh' }).entries, {});
});

test('coded widgets never receive notes', () => {
  const s = use(emptyState(), ['add_note', { text: 'secret' }], ['save_widget', { name: 'A', html: 'x' }]);
  assert.ok(!JSON.stringify(widgetData(s, s.coded[0], TODAY)).includes('secret'));
  assert.equal(widgetData(use(s, WEIGHT, ['log', { entries: [{ tracker: 'weight', value: 1, day: addDays(TODAY, -2) }] }]), {}, TODAY).trackers.weight.now, 1);
});

test('the bridge answers with the right key only, and says when the app is closed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dayflock-'));
  assert.equal(await askApp(dir, { tool: 'x' }), null);
  const close = openBridge(dir, ({ tool }) => { if (tool === 'bad') throw new Error('no'); return { tool }; });
  const file = path.join(dir, 'bridge.json');
  while (!fs.existsSync(file)) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(await askApp(dir, { tool: 'hello' }), { tool: 'hello' });
  await assert.rejects(askApp(dir, { tool: 'bad' }), /^Error: no$/);
  const real = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(real), key: 'wrong' }));
  await assert.rejects(askApp(dir, { tool: 'hello' }));
  close();
  // A crash can leave the file behind.
  fs.writeFileSync(file, real);
  assert.equal(await askApp(dir, { tool: 'hello' }), null);
  fs.rmSync(dir, { recursive: true });
});

test('projects: tasks are added and ticked by name, and plans can belong to one', () => {
  let s = use(emptyState(), ['save_project', { name: 'Reel' }]);
  const { id } = s.projects[0];
  s = reduce(reduce(s, { type: 'project/task', id, text: 'Film' }), { type: 'project/file', id, file: { path: 'a.txt', name: 'a.txt' } });
  s = reduce(s, { type: 'project/tick', id, task: s.projects[0].tasks[0].id });
  s = use(s, ['add_plans', { plans: [{ title: 'Edit', project: id }] }]);
  assert.deepEqual([s.projects.length, s.projects[0].tasks[0].done, s.items[0].project], [1, true, id]);
  s = use(s, ['save_project', { name: 'reel', note: 'No music' }]);
  assert.deepEqual([s.projects.length, s.projects[0].note, s.projects[0].tasks.length], [1, 'No music', 1]);
  s = reduce(s, { type: 'project/remove', id });
  assert.deepEqual([s.projects, s.items[0].project], [[], undefined]);
});

test('plans from Google and To Do can be ticked but not changed here', () => {
  const s = reduce(emptyState(), { type: 'outside', from: 'google', items: [{ id: 'google:1', from: 'google', title: 'Standup', date: TODAY, time: '09:30', done: {} }] });
  assert.throws(() => use(s, ['change_plan', { id: 'google:1', title: 'Other' }]));
  assert.throws(() => use(s, ['remove', { what: 'plan', id: 'google:1' }]));
  assert.equal(reduce(s, { type: 'item/remove', id: 'google:1' }).items.length, 1);
  assert.equal(reduce(s, { type: 'item/toggle', id: 'google:1', day: TODAY }).items[0].done[TODAY], true);
});

test('tools check what they are given', () => {
  assert.equal(checked('log').safeParse({ weight: 'heavy' }).success, false);
  assert.equal(checked('log').safeParse({ entries: [{ tracker: 'weight', value: 78 }] }).success, true);
});
