// Runs Whisper on this computer. Audio never leaves it.
import { env, pipeline } from '/node_modules/@huggingface/transformers/dist/transformers.min.js';

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL('/node_modules/onnxruntime-web/dist/', self.location.href).href;

// With a graphics card: Whisper large-v3 turbo, the most accurate Whisper that is still quick enough to show your words
// as you speak. It downloads once, about 1.5 GB, and then stays on this computer. Without one: the small English model.
const BIG = 'onnx-community/whisper-large-v3-turbo';
const SMALL = 'onnx-community/whisper-base.en';
let loading = null;
let extra = {}; // what each reading is told: the big model hears many languages, so it is told this is English

async function load() {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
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
  let asr;
  if (adapter) {
    const half = adapter.features.has('shader-f16');
    asr = await pipeline('automatic-speech-recognition', BIG, { device: 'webgpu', progress_callback,
      dtype: half ? { encoder_model: 'fp16', decoder_model_merged: 'q4f16' } : { encoder_model: 'fp32', decoder_model_merged: 'q4' } });
    extra = { language: 'en', task: 'transcribe' };
  } else {
    asr = await pipeline('automatic-speech-recognition', SMALL, { device: 'wasm', dtype: 'q8', progress_callback });
    extra = {};
  }
  await asr(new Float32Array(16000), extra); // first run compiles the shaders
  return asr;
}

self.onmessage = async ({ data }) => {
  try {
    loading ??= load();
    const asr = await loading;
    if (data.type === 'load') { postMessage({ type: 'ready' }); return; }
    const started = performance.now();
    const out = await asr(data.audio, { max_new_tokens: 220, ...extra });
    postMessage({ type: 'text', id: data.id, text: out.text, took: performance.now() - started });
  } catch (err) {
    loading = null;
    postMessage({ type: 'error', id: data.id, message: String(err?.message ?? err) });
  }
};
