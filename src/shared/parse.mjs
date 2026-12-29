// Turns a spoken or typed brain dump into plans, logs, goals and notes.
// Runs fully on this computer: rules plus chrono-node for dates and times.
import * as chrono from 'chrono-node';
import { iso, toTime, weekday, addDays } from './dates.mjs';

const WORDS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, couple: 2, few: 3,
};
const NUM = String.raw`(?:\d[\d,]*(?:\.\d+)?k?|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[- ](?:one|two|three|four|five|six|seven|eight|nine)|${Object.keys(WORDS).join('|')})`;

const toNumber = (s) => {
  if (!s) return 1;
  const t = s.toLowerCase().replace(/,/g, '').trim();
  if (/^\d/.test(t)) return parseFloat(t) * (t.endsWith('k') ? 1000 : 1);
  return t.split(/[- ]/).reduce((sum, w) => sum + (WORDS[w] ?? 0), 0);
};

const VERBS = 'call|text|email|message|ring|buy|get|grab|pick|drop|book|pay|send|finish|write|record|edit|film|shoot|post|upload|clean|wash|cook|make|bake|order|return|renew|cancel|schedule|plan|prepare|prep|review|submit|fix|build|deploy|push|ship|test|meet|visit|see|go|gym|run|walk|swim|stretch|train|read|study|learn|practise|practice|revise|water|feed|take|start|stop|check|update|reply|ask|remind|drink|sleep|save|join|attend|watch|try|do|have|print|sign|move|set|organise|organize|tidy|hoover|vacuum|iron|charge|download|design|draft';
const STARTER = new RegExp(String.raw`^(?:(?:i|i'm|i've|i'd|i'll|we|my|there's|remind|don't|dont|note|idea|remember|also|then|maybe|please|every|on|at|tomorrow|today|tonight|this|next|in)\b|(?:${VERBS})\b)`, 'i');

const AREAS = [
  ['people', /\b(mum|mom|dad|mother|father|parents?|brother|sister|wife|husband|friends?|family|grandma|grandpa|nana|aunt|uncle|cousins?|birthday|wedding|dinner with|lunch with|coffee with|kids?|son|daughter|call [a-z]+$)\b/i],
  ['body', /\b(gym|run|running|walk|walked|steps|swim|pilates|yoga|workout|train|training|stretch|football|cricket|tennis|padel|dentist|doctor|gp|physio|blood test|haircut|barber|vitamin|supplements?|sleep|slept|water|protein|weight|kilos|kg|marathon|10k run|5k)\b/i],
  ['money', /\b(pay|bills?|rent|tax|taxes|bank|budget|invoice|save|savings|invest|insurance|mortgage|refund|salary|[£$€])/i],
  ['work', /\b(work|meeting|standup|stand-up|sprint|deploy|client|manager|boss|interview|presentation|report|email|deadline|code|review|bug|release|team|office|project|call with|slides|cv|portfolio)\b/i],
  ['growth', /\b(read|book|study|course|learn|class|lesson|exam|revise|practi[cs]e|language|write|writing|journal|pages)\b/i],
  ['home', /\b(clean|laundry|wash|groceries|grocery|shopping|milk|eggs|bread|cook|dishes|bins?|vacuum|hoover|tidy|kitchen|garden|plants?|plumber|electrician|parcel|car|mot|furniture|buy)\b/i],
  ['mind', /\b(meditate|meditation|pray|prayer|journal|therapy|therapist|rest|relax|breathe|day off|quiet|mosque|church|temple)\b/i],
  ['fun', /\b(film|movie|cinema|game|party|holiday|trip|travel|flight|concert|picnic|beach|photos?|reel|video|record|edit|upload|post)\b/i],
];

export const guessArea = (text) => (AREAS.find(([, re]) => re.test(text)) ?? ['growth'])[0];

const FILLER = /^(?:(?:um+|uh+|er+|so|okay|ok|well|like|right|yeah|and|also|then|plus|oh|maybe|please|basically|actually|hey|alright|all right)\b[\s,]*)+/i;
const LEAD = /^(?:(?:i(?:'m| am) going to|i(?:'ve| have)? (?:got to|gotta)|i(?:'ve| have) got|i(?:'ll| will)|i(?:'d| would) like to|i(?:'ve| have)? (?:need|want|have) to|i (?:need|have|should|must|wanna|want)|we (?:have|need) to|we(?:'ve| have)(?: got)?|there(?:'s| is)|remind me (?:to|about)|remember to|don'?t forget (?:to|about)?|don'?t let me forget (?:to|about)?|make sure (?:to|i)|put in|add|schedule)\b\s*)+/i;

const clean = (s) => {
  let t = s.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) t = t.replace(FILLER, '').replace(LEAD, '').trim();
  t = t.replace(/^(?:a|an|the|my)\s+/i, '')
    .replace(/[\s,.;:!?-]+$/, '')
    .replace(/\s+(?:at|on|in|by|for|from|every|this|next|and|to|around|about|the|of)$/i, '')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '');
  return t ? t[0].toUpperCase() + t.slice(1) : '';
};

// ---------- things you already did ----------

const LOGS = [
  [new RegExp(String.raw`\b(?:drank|drunk|had|have had|finished|down(?:ed)?)\s+(?:about\s+|another\s+)?(${NUM})?\s*(?:more\s+|big\s+)?(?:glass(?:es)?|cups?|bottles?)(?:\s+of)?(?:\s+water)?\b(?!\s+(?:coffee|tea|juice|milk|wine))`, 'i'),
    (m) => ({ kind: 'water', amount: Math.round(toNumber(m[1])) })],
  [new RegExp(String.raw`\b(${NUM})\s+(?:glass(?:es)?|cups?)\s+of\s+water\b`, 'i'),
    (m) => ({ kind: 'water', amount: Math.round(toNumber(m[1])) })],
  [new RegExp(String.raw`\b(?:slept|got|had)\s+(?:for\s+)?(?:about\s+|only\s+|around\s+)?(${NUM})(\s+and\s+a\s+half)?\s*(?:hours?|hrs?)(\s+and\s+a\s+half)?(?:\s+(?:of\s+)?sleep)?`, 'i'),
    (m, s) => (/slept|sleep/i.test(s) ? { kind: 'sleep', amount: toNumber(m[1]) + (m[2] || m[3] ? 0.5 : 0) } : null)],
  [new RegExp(String.raw`\b(?:i\s+|i've\s+|just\s+|already\s+)*(?:read|finished)\s+(?:about\s+|another\s+)?(${NUM})\s+pages?\b`, 'i'),
    (m) => ({ kind: 'pages', amount: Math.round(toNumber(m[1])) })],
  [new RegExp(String.raw`\b(?:walked|did|done|got|hit)\s+(?:about\s+|another\s+)?(${NUM})(\s+thousand)?\s+steps?\b`, 'i'),
    (m) => ({ kind: 'steps', amount: Math.round(toNumber(m[1]) * (m[2] ? 1000 : 1)) })],
  [/\b(?:took|taken|had)\s+(?:all\s+)?(?:my\s+|the\s+)?(vitamins?(?:\s+d)?|magnesium|omega(?:[- ]?(?:3|three))?|supplements|creatine|zinc|iron|b12)\b/i,
    (m) => ({ kind: 'supplement', name: m[1].toLowerCase() })],
];

const FUTURE = /\b(tomorrow|tonight|later|next|every|daily|monday|tuesday|wednesday|thursday|friday|saturday|sunday|goal|this year|need to|want to|have to|remind)\b/i;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
const FIGURE = NUM.replace('|a|an|', '|');

/** Reads "I weigh 78.4 kilos" when you have a weight tracker. */
const readTracker = (s, trackers) => {
  for (const t of trackers) {
    const names = [t.name, ...(t.words ?? [])].map(escape).join('|');
    if (!new RegExp(`(?<![a-z])(?:${names})(?![a-z])`, 'i').test(s)) continue;
    const units = t.unit ? [t.unit, { kg: 'kilos?', g: 'grams?', lb: 'pounds?', km: 'k(?:ilometres?|ilometers?)', min: 'min(?:ute)?s?', h: 'hours?' }[t.unit]].filter(Boolean).map((u, i) => (i ? u : escape(u))).join('|') : null;
    const m = (units && s.match(new RegExp(`\\b(${FIGURE})\\s*(?:${units})(?![a-z])`, 'i'))) ?? s.match(new RegExp(`\\b(${FIGURE})\\b`, 'i'));
    if (m) return { kind: 'tracker', id: t.id, amount: toNumber(m[1]) };
    if (t.look === 'habit') return { kind: 'tracker', id: t.id, amount: 1 };
  }
  return null;
};

const readLog = (s, trackers = []) => {
  if (FUTURE.test(s)) return null;
  const own = readTracker(s, trackers);
  if (own) return own;
  for (const [re, make] of LOGS) {
    const m = s.match(re);
    const out = m && make(m, s);
    if (out) return out;
  }
  return null;
};

// ---------- goals and notes ----------

const YEARLY = /\b(?:this year|next year|by the end of (?:the|this|next) year|by the end of 20\d\d|by (?:the )?summer|in 20\d\d|for 20\d\d|this 20\d\d|one day|someday)\b/i;
const GOAL = /^(?:my (?:big |main )?goals? (?:is|are|for 20\d\d is)|(?:a )?goals?:?|i (?:really )?(?:want to|wanna|dream of|hope to)|i(?:'d| would) love to)\b\s*(?:to\b)?\s*/i;
const NOTE = /^(?:(?:make a )?note(?: to self)?(?: that)?|idea(?: is| for)?|(?:i had an )idea(?: for)?|remember that|thought)\b[:,\s]*/i;

// ---------- repeats ----------

const DAY = '(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?';
const REPEATS = [
  [/\b(?:every|each)\s+(?:single\s+)?(?:day|morning|evening|night|afternoon)\b|\bdaily\b/i, 'daily'],
  [/\b(?:every|each)\s+(?:weekday|work\s?day)s?\b|\b(?:on\s+)?weekdays\b/i, 'weekdays'],
  [new RegExp(String.raw`\b(?:every|each)\s+(${DAY})\b`, 'i'), 'weekly'],
  [/\b(?:every|each)\s+week\b|\bweekly\b/i, 'weekly'],
];

const PARTS = [[/\bmorning\b/i, '09:00'], [/\b(?:lunch ?time|noon|midday)\b/i, '12:00'], [/\bafternoon\b/i, '15:00'],
  [/\bevening\b/i, '19:00'], [/\b(?:tonight|night)\b/i, '20:00']];

const DURATION = new RegExp(String.raw`\bfor\s+(?:about\s+)?(?:(${NUM})(\s+and\s+a\s+half)?\s*(hours?|hrs?|minutes?|mins?)|(half an hour)|(an hour and a half))\b`, 'i');

const PM_HINT = /\b(dinner|evening|night|tonight|supper|party|cinema|afternoon)\b/i;

function readWhen(text, now) {
  let rest = text;
  let repeat = null;
  let mins = null;
  let part = null;

  const dur = rest.match(DURATION);
  if (dur) {
    mins = dur[4] ? 30 : dur[5] ? 90
      : Math.round((toNumber(dur[1]) + (dur[2] ? 0.5 : 0)) * (/^h/i.test(dur[3]) ? 60 : 1));
    rest = rest.replace(DURATION, ' ');
  }

  for (const [re, kind] of REPEATS) {
    const m = rest.match(re);
    if (!m) continue;
    repeat = kind;
    part = PARTS.find(([p]) => p.test(m[0]))?.[1] ?? null;
    // Keep the weekday so the first date can be worked out.
    rest = rest.replace(re, m[1] ? ` ${m[1].replace(/s$/i, '')} ` : ' ');
    break;
  }

  // "at 7" with no am or pm is a time chrono can miss, so spell it out.
  rest = rest.replace(/\b(?:at|around|from)\s+(\d{1,2})(?::(\d{2}))?(?!\s*(?::|\d|am|pm|a\.m|p\.m|o'clock|%|st|nd|rd|th|pages|people))\b/gi, (_, h, m) => {
    const hour = Number(h);
    if (hour > 23) return _;
    const evening = hour < 12 && (PM_HINT.test(text) || hour < 7);
    return `at ${evening ? hour + 12 : hour}:${m ?? '00'}`;
  });

  // "Tomorrow I have the gym at 7am" holds two hits: a day, then a time.
  const hits = chrono.parse(rest, now, { forwardDate: true });
  let date = null;
  let time = null;
  for (const hit of hits) {
    const c = hit.start;
    const hasDay = c.isCertain('day') || c.isCertain('weekday') || /\b(today|tomorrow|tonight|week|month|days?)\b/i.test(hit.text);
    if (hasDay && !date) date = iso(c.date());
    if (c.isCertain('hour') && !time) time = toTime(c.get('hour') * 60 + (c.get('minute') ?? 0));
    if (hit.end && c.isCertain('hour') && hit.end.isCertain('hour')) {
      const span = (hit.end.date() - c.date()) / 60000;
      if (span > 0 && span <= 720) mins = span;
    }
  }
  for (const hit of [...hits].reverse()) rest = `${rest.slice(0, hit.index)} ${rest.slice(hit.index + hit.text.length)}`;
  if (!time) time = PARTS.find(([re]) => re.test(text))?.[1] ?? part;
  rest = rest.replace(/\b(?:in the|this|tomorrow)\s+(?:morning|afternoon|evening)\b|\bat night\b|\btonight\b/gi, ' ');

  const today = iso(now);
  if (repeat && !date) {
    date = today;
    while (repeat === 'weekdays' && [0, 6].includes(weekday(date))) date = addDays(date, 1);
  }
  return { rest, date, time, mins, repeat };
}

// ---------- splitting one long ramble into separate thoughts ----------

const hasSignal = (s, now, trackers) => readLog(s, trackers) || STARTER.test(s.replace(FILLER, '')) || chrono.parse(s, now).length > 0
  || /\b(?:at|around)\s+\d/i.test(s);

export function splitThoughts(text, now = new Date(), trackers = []) {
  const sentences = text
    .replace(/\b([ap])\.\s?m\./gi, '$1m')
    // Speech recognition often hears "gym" as the name Jim.
    .replace(/(?<!\b(?:with|call|text|ask|tell|email|meet|see|and)\s)\bjim\b(?=\s+(?:every|at|on|today|tomorrow|tonight|this|session)\b)/gi, 'gym')
    .replace(/(?:,\s*|\s+)(?:um+|uh+|er+|like|you know|i mean)\s*,\s*/gi, ' ')
    .split(/(?<=[.!?])\s+|[\n;]+/)
    .map((s) => s.trim()).filter(Boolean);

  const out = [];
  sentences.forEach((sentence, si) => {
    const bits = sentence.split(/,\s*(?:and\s+)?(?:then\s+|also\s+)?|\s+(?:and then|then|and also|also|plus)\s+|\s+and\s+/i);
    const seps = [...sentence.matchAll(/,\s*(?:and\s+)?(?:then\s+|also\s+)?|\s+(?:and then|then|and also|also|plus)\s+|\s+and\s+/gi)].map((m) => m[0]);
    let cur = null;
    bits.forEach((bit, i) => {
      const joinsOn = cur !== null && (!hasSignal(bit, now, trackers) || /^a half\b/i.test(bit)
        || /\b(?:every|each|on|between|from)$/i.test(cur) || onlyWhen(bit, now));
      if (joinsOn) cur += seps[i - 1] + bit;
      else {
        if (cur !== null) out.push({ text: cur, sentence: si });
        cur = bit;
      }
    });
    if (cur !== null) out.push({ text: cur, sentence: si });
  });
  return out.filter((b) => /[a-z0-9]/i.test(b.text));
}

/** True when a fragment is only a date or time, such as "Tuesday at 4". */
const onlyWhen = (s, now) => {
  const { rest, date, time } = readWhen(s, now);
  return Boolean(date || time) && !clean(rest);
};

/**
 * @param trackers the person's own trackers, so their names can be said out loud
 * @returns {Array<{type:'item'|'log'|'goal'|'note', source:string}>} in the order they were said
 */
export function parseDump(text, now = new Date(), trackers = []) {
  const today = iso(now);
  const results = [];
  let carry = { sentence: -1, date: null };

  for (const { text: raw, sentence } of splitThoughts(text, now, trackers)) {
    const source = raw.trim();
    const said = source.replace(FILLER, '').trim();
    if (!said || /^(?:thanks?(?: you)?|that'?s (?:it|all|everything)|bye|okay|ok)[.!]*$/i.test(said)) continue;

    const log = readLog(said, trackers);
    if (log) { results.push({ type: 'log', source, ...log }); continue; }

    if (NOTE.test(said)) {
      const body = clean(said.replace(NOTE, ''));
      if (body) results.push({ type: 'note', source, title: body });
      continue;
    }

    const yearly = YEARLY.test(said);
    if (yearly || GOAL.test(said)) {
      const body = said.replace(GOAL, '').replace(YEARLY, ' ');
      const when = yearly ? null : readWhen(body, now);
      if (yearly || !(when.date || when.time)) {
        const title = clean(body);
        if (title) { results.push({ type: 'goal', source, title, area: guessArea(title) }); continue; }
      }
    }

    const { rest, date, time, mins, repeat } = readWhen(said, now);
    const title = clean(rest);
    if (!title) continue;
    const day = date ?? (carry.sentence === sentence ? carry.date : null) ?? today;
    if (date) carry = { sentence, date };
    results.push({
      type: 'item', source, title, date: day, time: time ?? null, mins: mins ?? null, repeat, area: guessArea(title),
    });
  }
  return results;
}
