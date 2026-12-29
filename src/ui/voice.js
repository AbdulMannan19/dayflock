// Microphone to words. Live text is re-read a couple of times a second while you speak.
const RATE = 16000;
const MAX = RATE * 24; // Whisper hears up to 30 seconds at once, so longer talks are cut at a pause.

const join = (chunks) => {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
};

const tidy = (text) => text
  .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ')
  .replace(/^\s*(?:you|thank you\.?|thanks for watching[.!]?|bye\.?)\s*$/i, '')
  .replace(/\s+/g, ' ').trim();

export function createVoice({ onStatus, onWords, onLevel, onQuiet }) {
  let worker = null;
  let nextId = 1;
  let ready = false;
  let waitReady = null;
  const waiting = new Map();
  let run = null;

  function boot() {
    if (waitReady) return waitReady;
    worker ??= new Worker(new URL('./voice-worker.js', import.meta.url), { type: 'module' });
    onStatus({ status: 'loading', progress: 0 });
    waitReady = new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onStatus({ status: 'loading', progress: data.progress });
        if (data.type === 'ready') { ready = true; onStatus({ status: 'ready', progress: 1 }); resolve(); }
        if (data.type === 'text') { waiting.get(data.id)?.resolve(tidy(data.text)); waiting.delete(data.id); }
        if (data.type === 'error') {
          if (waiting.has(data.id)) { waiting.get(data.id).reject(new Error(data.message)); waiting.delete(data.id); } else {
            waitReady = null;
            onStatus({ status: 'failed', message: data.message });
            reject(new Error(data.message));
          }
        }
      };
      worker.postMessage({ type: 'load' });
    });
    return waitReady;
  }

  const read = (audio) => new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ type: 'read', id, audio }, [audio.buffer]);
  });

  async function start() {
    if (run) return;
    const mine = { chunks: [], done: '', live: '', stopped: false, heardAt: 0, voiceAt: performance.now(), floor: 0.01 };
    run = mine;
    boot().catch(() => {});
    try {
      mine.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      run = null;
      throw err;
    }
    if (mine.stopped) { mine.stream.getTracks().forEach((t) => t.stop()); return; }
    mine.ctx = new AudioContext({ sampleRate: RATE });
    await mine.ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
    const tap = new AudioWorkletNode(mine.ctx, 'tap');
    let sum = 0;
    let n = 0;
    tap.port.onmessage = ({ data }) => {
      if (mine.stopped) return;
      mine.chunks.push(data);
      for (const v of data) sum += v * v;
      n += data.length;
      if (n < RATE / 30) return;
      const rms = Math.sqrt(sum / n);
      sum = 0;
      n = 0;
      mine.floor = Math.min(0.03, rms < mine.floor ? rms : mine.floor * 1.004 + 0.00001);
      const level = Math.min(1, Math.max(0, (rms - mine.floor * 1.6) * 9)) ** 0.7;
      if (level > 0.12) { mine.voiceAt = performance.now(); mine.heardAt ||= mine.voiceAt; mine.heard = true; }
      onLevel(level);
      if (mine.heardAt && performance.now() - mine.voiceAt > 4200) { mine.heardAt = 0; onQuiet(); }
    };
    mine.ctx.createMediaStreamSource(mine.stream).connect(tap);
    loop(mine);
  }

  async function loop(mine) {
    while (!mine.stopped) {
      await new Promise((r) => setTimeout(r, 380));
      if (!ready || mine.stopped || !mine.heardAt) continue;
      const audio = join(mine.chunks);
      if (audio.length < RATE * 0.5) continue;
      const cut = audio.length > MAX ? quietest(audio) : 0;
      const taken = mine.chunks.length;
      try {
        if (cut) {
          const text = await read(audio.slice(0, cut));
          mine.done = `${mine.done} ${text}`.trim();
          mine.chunks = [audio.slice(cut), ...mine.chunks.slice(taken)];
          mine.live = '';
        } else mine.live = await read(audio);
        if (!mine.stopped) onWords(`${mine.done} ${mine.live}`.trim());
      } catch (err) { console.error(`Could not read the audio: ${err.message}`); }
    }
  }

  /** Stops listening and gives back the full text. */
  async function stop() {
    const mine = run;
    if (!mine) return '';
    run = null;
    mine.stopped = true;
    onLevel(0);
    mine.stream?.getTracks().forEach((t) => t.stop());
    await mine.ctx?.close();
    const audio = join(mine.chunks);
    if (!mine.heard || audio.length < RATE * 0.4) return mine.done;
    await boot();
    return `${mine.done} ${await read(audio)}`.trim();
  }

  return { boot, start, stop, get running() { return Boolean(run); } };
}

/** The quietest spot in the last third, so a cut never lands inside a word. */
function quietest(audio) {
  const win = RATE * 0.25;
  let best = audio.length;
  let low = Infinity;
  for (let i = Math.floor(audio.length * 0.6); i + win < audio.length; i += win / 2) {
    let s = 0;
    for (let k = 0; k < win; k += 4) s += Math.abs(audio[i + k]);
    if (s < low) { low = s; best = i + win / 2; }
  }
  return Math.floor(best);
}
