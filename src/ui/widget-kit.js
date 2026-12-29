// Runs inside every coded widget before its own code. window.dayflock is the only thing it can talk to.
(() => {
  const post = (kind, value) => parent.postMessage({ dayflock: kind, value }, '*');
  const above = __OFFSET__; // lines of this page before the widget's own html
  const listeners = new Set();
  const report = (message) => post('problem', String(message).slice(0, 400));
  let data = null;

  const tell = (fn) => { try { fn(data); } catch (err) { report(err?.stack ?? err); } };

  addEventListener('error', (e) => report(`${e.message}${e.lineno > above ? ` (line ${e.lineno - above})` : ''}`));
  addEventListener('unhandledrejection', (e) => report(e.reason?.message ?? e.reason));
  addEventListener('securitypolicyviolation', (e) => report(`Blocked: ${e.violatedDirective} ${e.blockedURI}. Widgets have no internet, so put everything inside the html.`));

  addEventListener('message', (e) => {
    if (e.source !== parent || !e.data?.dayflock) return;
    const { data: next, theme } = e.data.dayflock;
    for (const [key, value] of Object.entries(theme)) document.documentElement.style.setProperty(key, value);
    data = next;
    listeners.forEach(tell);
  });

  // Hand the keyboard back after a click, so the space bar still starts talking.
  addEventListener('pointerup', () => setTimeout(() => {
    if (!document.activeElement?.matches?.('input, textarea, select, [contenteditable]')) post('blur');
  }));

  window.dayflock = Object.freeze({
    get data() { return data; },
    /** Calls fn with the data now and after every change. */
    onChange(fn) { listeners.add(fn); if (data) tell(fn); return () => listeners.delete(fn); },
    /** log('protein', 30) adds or sets today, as the tracker prefers. Options: { day, how: 'add' | 'set' } */
    log(tracker, value, options = {}) { post('log', { tracker, value: Number(value), day: options.day, how: options.how }); },
    /** Keeps this widget's own data. It comes back as data.saved. */
    save(saved) { post('save', JSON.parse(JSON.stringify(saved ?? null))); },
    /** The small label at the top right of the card. */
    tab(text) { post('tab', String(text ?? '').slice(0, 24)); },
  });
  addEventListener('DOMContentLoaded', () => post('ready'));
})();
