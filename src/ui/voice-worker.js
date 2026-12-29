// Runs Whisper on this computer. Audio never leaves it.
import { env, pipeline } from '/node_modules/@huggingface/transformers/dist/transformers.min.js';

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL('/node_modules/onnxruntime-web/dist/', self.location.href).href;

const MODEL = 'onnx-community/whisper-base.en';
let loading = null;

async function load() {
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  const files = new Map();
  let last = 0;
  const progress_callback = (p) => {
    if (p.status !== 'progress' || !p.total) return;
    files.set(p.file, [p.loaded, p.total]);
    let got = 0;
    let all = 0;
    for (const [a, b] of files.values()) { got += a; all += b; }
    if (performance.now() - last > 120) { last = performance.now(); postMessage({ type: 'progress', progress: got / Math.max(all, 1) }); }
  };
  const options = adapter
    ? { device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, progress_callback }
    : { device: 'wasm', dtype: 'q8', progress_callback };
  const asr = await pipeline('automatic-speech-recognition', MODEL, options);
  await asr(new Float32Array(16000)); // first run compiles the shaders
  return asr;
}

self.onmessage = async ({ data }) => {
  try {
    loading ??= load();
    const asr = await loading;
    if (data.type === 'load') { postMessage({ type: 'ready' }); return; }
    const started = performance.now();
    const out = await asr(data.audio, { max_new_tokens: 200 });
    postMessage({ type: 'text', id: data.id, text: out.text, took: performance.now() - started });
  } catch (err) {
    loading = null;
    postMessage({ type: 'error', id: data.id, message: String(err?.message ?? err) });
  }
};
