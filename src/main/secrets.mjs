// Keys and sign-ins, locked with this computer's own key store. They never go to the screens, the planner file or an AI.
import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export function openSecrets(dir) {
  const file = path.join(dir, 'secrets.json');
  let locked = {};
  try { locked = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const save = () => { fs.writeFileSync(`${file}.tmp`, JSON.stringify(locked), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); };
  return {
    get(name) {
      if (!locked[name]) return null;
      try { return JSON.parse(safeStorage.decryptString(Buffer.from(locked[name], 'base64'))); } catch { return null; }
    },
    set(name, value) {
      if (value === null) { delete locked[name]; save(); return; }
      if (!safeStorage.isEncryptionAvailable()) throw new Error('This computer has no safe place for keys, so nothing was saved');
      locked[name] = safeStorage.encryptString(JSON.stringify(value)).toString('base64');
      save();
    },
  };
}
