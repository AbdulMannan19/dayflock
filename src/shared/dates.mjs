// Days are plain "YYYY-MM-DD" strings in local time, so nothing shifts with time zones.
const pad = (n) => String(n).padStart(2, '0');

export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const fromIso = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (s, n) => {
  const d = fromIso(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};

export const daysBetween = (a, b) => Math.round((fromIso(b) - fromIso(a)) / 86400000);

export const weekday = (s) => fromIso(s).getDay();

/** Monday of the week that holds this day. */
export const weekStart = (s) => addDays(s, -((weekday(s) + 6) % 7));

export const weekOf = (s) => Array.from({ length: 7 }, (_, i) => addDays(weekStart(s), i));

export const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export const toTime = (mins) => {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

/** "4 pm", "9:30 am" */
export const niceTime = (t) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const hour = h % 12 || 12;
  return `${hour}${m ? `:${pad(m)}` : ''} ${h < 12 ? 'am' : 'pm'}`;
};
