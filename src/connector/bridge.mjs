// How the connector reaches the open app: a named pipe on this computer, never a network port.
// data/bridge.json holds its address and a key that changes every launch, so only someone who can already read the planner can use it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const LIMIT = 4 * 1024 * 1024;

/** Calls onLine for each line of JSON. */
function lines(socket, onLine) {
  let rest = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    rest += chunk;
    if (rest.length > LIMIT) { socket.destroy(); return; }
    for (let i = rest.indexOf('\n'); i >= 0; i = rest.indexOf('\n')) {
      const line = rest.slice(0, i);
      rest = rest.slice(i + 1);
      if (line) onLine(line);
    }
  });
}

/** Runs in the app. */
export function openBridge(dir, answer) {
  const file = path.join(dir, 'bridge.json');
  const name = `dayflock-${crypto.randomBytes(8).toString('hex')}`;
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), `${name}.sock`);
  const key = crypto.randomBytes(24).toString('hex');
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    lines(socket, async (line) => {
      let reply;
      try {
        const { key: given, ...request } = JSON.parse(line);
        if (given !== key) { socket.destroy(); return; }
        reply = { ok: true, result: await answer(request) };
      } catch (err) { reply = { ok: false, error: err.message }; }
      if (!socket.destroyed) socket.end(`${JSON.stringify(reply)}\n`);
    });
  });
  server.on('error', (err) => console.warn(`The connector could not start: ${err.message}`));
  server.listen(address, () => {
    if (process.platform !== 'win32') fs.chmodSync(address, 0o600);
    fs.writeFileSync(file, JSON.stringify({ address, key, pid: process.pid }), { mode: 0o600 });
  });
  return () => { server.close(); fs.rmSync(file, { force: true }); };
}

/** Runs in the connector. Gives null when the app is not open. */
export function askApp(dir, request, wait = 30000) {
  let at;
  try { at = JSON.parse(fs.readFileSync(path.join(dir, 'bridge.json'), 'utf8')); } catch { return Promise.resolve(null); }
  return new Promise((resolve, reject) => {
    const socket = net.connect(at.address);
    const timer = wait ? setTimeout(() => { socket.destroy(); reject(new Error('Dayflock is open but did not answer.')); }, wait) : null;
    let open = false;
    let done = false;
    const finish = (fn, value) => { if (done) return; done = true; clearTimeout(timer); fn(value); };
    socket.on('connect', () => { open = true; socket.write(`${JSON.stringify({ ...request, key: at.key })}\n`); });
    // A leftover bridge.json from a crash points at nothing.
    socket.on('error', (err) => (open ? finish(reject, err) : finish(resolve, null)));
    socket.on('close', () => finish(reject, new Error('Dayflock closed before it answered. Check whether the change was made.')));
    lines(socket, (line) => {
      const { ok, result, error } = JSON.parse(line);
      if (ok) finish(resolve, result); else finish(reject, new Error(error));
    });
  });
}
