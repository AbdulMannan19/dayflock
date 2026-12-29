import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDump, emptyState, exampleState, happensOn, itemsOn, logFor, reduce } from '../src/shared/state.mjs';
import { addDays, niceTime, weekStart } from '../src/shared/dates.mjs';

const DAY = '2026-12-28';
const base = () => reduce(emptyState(), { type: 'item/add', item: { id: 'a', title: 'Gym', date: DAY, time: '18:00', repeat: 'weekly' } });

test('repeats land on the right days', () => {
  const [gym] = base().items;
  assert.ok(happensOn(gym, addDays(DAY, 7)));
  assert.ok(!happensOn(gym, addDays(DAY, 1)));
  assert.ok(!happensOn(gym, addDays(DAY, -7)));
  assert.ok(!happensOn({ ...gym, repeat: 'weekdays' }, '2027-01-02'));
});

test('moving one day of a repeat leaves the others alone', () => {
  const s = reduce(base(), { type: 'item/move', id: 'a', from: DAY, date: addDays(DAY, 1), time: '10:00' });
  assert.equal(itemsOn(s, DAY).length, 0);
  assert.equal(itemsOn(s, addDays(DAY, 1))[0].time, '10:00');
  assert.equal(itemsOn(s, addDays(DAY, 7)).length, 1);
});

test('done is per day', () => {
  const s = reduce(base(), { type: 'item/toggle', id: 'a', day: DAY });
  assert.deepEqual(s.items[0].done, { [DAY]: true });
  assert.deepEqual(reduce(s, { type: 'item/toggle', id: 'a', day: DAY }).items[0].done, {});
});

test('a dump updates plans and logs', () => {
  const { state, arrivals } = applyDump(emptyState(), [
    { type: 'item', source: '', title: 'Dentist', date: DAY, time: '16:00', area: 'body' },
    { type: 'log', source: '', kind: 'water', amount: 2 },
    { type: 'log', source: '', kind: 'supplement', name: 'vitamin d' },
    { type: 'goal', source: '', title: 'Run a 10K', area: 'body' }], DAY);
  assert.equal(state.items.length, 1);
  assert.equal(logFor(state, DAY).water, 2);
  assert.deepEqual(logFor(state, DAY).supplements, { 'Vitamin D': true });
  assert.equal(state.goals.length, 1);
  assert.equal(arrivals.length, 4);
});

test('the example day is full, and starting fresh empties it but keeps settings', () => {
  const s = exampleState(DAY);
  assert.ok(itemsOn(s, DAY).length >= 6);
  const fresh = reduce({ ...s, settings: { sky: 'dawn', sound: false, third: false } }, { type: 'fresh' });
  assert.equal(fresh.items.length, 0);
  assert.equal(fresh.settings.sky, 'dawn');
});

test('dates', () => {
  assert.equal(weekStart('2027-01-03'), '2026-12-28');
  assert.equal(niceTime('16:30'), '4:30 pm');
  assert.equal(niceTime('00:00'), '12 am');
});
