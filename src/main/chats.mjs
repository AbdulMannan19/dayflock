// What was said in each chat: "main", and one per project. Kept apart from the planner, so Undo never touches it.
import fs from 'node:fs';
import path from 'node:path';
import { newId } from '../shared/state.mjs';

const KEEP = 200;

export function openChats(dir) {
  const file = path.join(dir, 'chats.json');
  let all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) {
    if (err.code !== 'ENOENT') fs.renameSync(file, `${file}.unreadable-${Date.now()}`);
  }
  const save = () => {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(all));
    fs.renameSync(`${file}.tmp`, file);
  };
  return {
    all: () => all,
    get: (thread) => all[thread] ?? [],
    add(thread, message) {
      all = { ...all, [thread]: [...(all[thread] ?? []), { id: newId(), at: Date.now(), ...message }].slice(-KEEP) };
      save();
    },
    clear(thread) { const { [thread]: _gone, ...rest } = all; all = rest; save(); },
  };
}
