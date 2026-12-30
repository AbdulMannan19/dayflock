import fs from 'node:fs';
import path from 'node:path';
import { iso } from '../shared/dates.mjs';
import { emptyState, exampleLogs, exampleState } from '../shared/state.mjs';

/** Keeps the planner in one JSON file. Writes go to a temporary file first, so a crash can't leave half a file. */
export function openStore(dir) {
  const file = path.join(dir, 'planner.json');
  fs.mkdirSync(dir, { recursive: true });
  let state;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    const base = emptyState();
    state = { ...base, ...saved, settings: { ...base.settings, ...saved.settings } };
    // Up to version 1.0 there was only a yes or no for Claude.
    if (saved.settings?.claude !== undefined) { state.settings.ai ??= 'off'; if (saved.settings.claude) state.settings.ai = 'claude'; delete state.settings.claude; }
    if (state.settings.ai !== 'claude') state.settings.ai = 'off';
    if (state.example) state.logs = { ...exampleLogs(iso(new Date())), ...state.logs };
  } catch (err) {
    if (err.code !== 'ENOENT') {
      fs.renameSync(file, `${file}.unreadable-${Date.now()}`);
      console.warn(`planner.json could not be read, so it was set aside: ${err.message}`);
    }
    state = exampleState();
  }

  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  };
  return {
    get: () => state,
    set(next) {
      state = next;
      timer ??= setTimeout(flush, 300);
    },
    close() { if (timer) flush(); },
  };
}
