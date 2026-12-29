import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDump } from '../src/shared/parse.mjs';

const NOW = new Date(2026, 11, 28, 10, 0); // Monday 28 December 2026
const brief = (text) => parseDump(text, NOW).map((r) => {
  if (r.type === 'item') return [r.title, r.date, r.time, r.repeat].filter((x) => x !== null).join(' | ');
  if (r.type === 'log') return `${r.kind} ${r.amount ?? r.name}`;
  return `${r.type}: ${r.title}`;
});

const CASES = {
  'Dentist Tuesday at 4pm.': ['Dentist | 2026-12-29 | 16:00'],
  'dentist Tue 4pm': ['Dentist | 2026-12-29 | 16:00'],
  'Pilates every Wednesday at 8am': ['Pilates | 2026-12-30 | 08:00 | weekly'],
  'Gym every day at 6': ['Gym | 2026-12-28 | 18:00 | daily'],
  'Standup every weekday at 9:30am': ['Standup | 2026-12-28 | 09:30 | weekdays'],
  'Remind me to call mum tomorrow evening': ['Call mum | 2026-12-29 | 19:00'],
  'Buy milk, eggs and bread': ['Buy milk, eggs and bread | 2026-12-28'],
  'Buy milk and call the bank': ['Buy milk | 2026-12-28', 'Call the bank | 2026-12-28'],
  'Tomorrow I have the gym at 7am, a team call at 11 and dentist at 4': [
    'Gym | 2026-12-29 | 07:00', 'Team call | 2026-12-29 | 11:00', 'Dentist | 2026-12-29 | 16:00'],
  'I drank three glasses of water': ['water 3'],
  'I slept seven and a half hours': ['sleep 7.5'],
  'I slept for 6 hours and I read 15 pages': ['sleep 6', 'pages 15'],
  'I walked 6,000 steps and took my vitamin D': ['steps 6000', 'supplement vitamin d'],
  'I want to run a marathon this year': ['goal: Run a marathon'],
  'In 2027 I want to launch my own app': ['goal: Launch my own app'],
  'My goal is to save ten thousand pounds': ['goal: Save ten thousand pounds'],
  'Note to self, the blue mug is at the office': ['note: Blue mug is at the office'],
  'Read 20 pages tonight': ['Read 20 pages | 2026-12-28 | 20:00'],
  'Lunch with Sam on Friday at noon': ['Lunch with Sam | 2027-01-01 | 12:00'],
  "Mum's birthday on July 30": ["Mum's birthday | 2027-07-30"],
  'Study for an hour tomorrow at 5pm': ['Study | 2026-12-29 | 17:00'],
  'Um, so I need to, like, finish the report by Thursday': ['Finish the report | 2026-12-31'],
  'Jim every Friday at 6pm.': ['Gym | 2027-01-01 | 18:00 | weekly'],
  'Call Jim tomorrow at 3pm': ['Call Jim | 2026-12-29 | 15:00'],
  '': [],
  'Okay.': [],
};

for (const [said, expected] of Object.entries(CASES)) {
  test(said || '(silence)', () => assert.deepEqual(brief(said), expected));
}

test('a full ramble', () => {
  assert.deepEqual(brief("Okay so tomorrow I've got the dentist at 4pm, then dinner with Sam at 8. Gym every Friday at 6pm. "
    + 'I drank two glasses of water and I slept seven hours. This year I want to launch my own app. Remind me to pay rent on January 1st.'), [
    'Dentist | 2026-12-29 | 16:00', 'Dinner with Sam | 2026-12-29 | 20:00', 'Gym | 2027-01-01 | 18:00 | weekly',
    'water 2', 'sleep 7', 'goal: Launch my own app', 'Pay rent | 2027-01-01']);
});

test('durations and areas', () => {
  const [a] = parseDump('Swim tomorrow from 6pm to 7:30pm', NOW);
  assert.equal(a.mins, 90);
  assert.equal(a.area, 'body');
  const [b] = parseDump('Team meeting tomorrow at 10am for 45 minutes', NOW);
  assert.equal(b.mins, 45);
  assert.equal(b.area, 'work');
});
