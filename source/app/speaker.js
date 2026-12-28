// "Only my voice": a small speaker-recognition network (WeSpeaker ResNet34, run with
// sherpa-onnx) turns a few seconds of speech into a 256-number voice print. The person
// teaches it once; later, speech whose print is not close enough is ignored.
// Everything runs on this computer. If the runtime cannot load, the feature reports
// that it is unavailable and the assistant keeps working for everyone.
const fs = require("node:fs");
const path = require("node:path");

const MODEL = "speaker.onnx";
let extractor; // undefined: not tried yet, null: unavailable
let reason = "";

function modelFile() {
  const packaged = process.resourcesPath && path.join(process.resourcesPath, "speaker", MODEL);
  for (const file of [packaged, path.join(__dirname, "..", "speaker", MODEL)])
    if (file && fs.existsSync(file)) return file;
  return null;
}
function load() {
  if (extractor !== undefined) return extractor;
  try {
    const file = modelFile();
    if (!file) throw Error("The voice model file is missing.");
    const sherpa = require("sherpa-onnx-node");
    extractor = new sherpa.SpeakerEmbeddingExtractor({
      model: file,
      numThreads: 1,
      debug: false,
      provider: "cpu",
    });
  } catch (error) {
    extractor = null;
    reason = error instanceof Error ? error.message : String(error);
  }
  return extractor;
}
const available = () => load() !== null;
const why = () => reason;

// 16-bit mono PCM at 16 kHz in, voice print out (or null when the clip is too short).
function embed(pcm) {
  const model = load();
  if (!model || pcm.length < 16000 * 2 * 0.6) return null; // under 0.6 s carries too little voice
  const samples = new Float32Array(pcm.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
  const stream = model.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples });
  if (!model.isReady(stream)) return null;
  return Array.from(model.compute(stream));
}
function cosine(a, b) {
  let dot = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return dot / (Math.sqrt(x * y) || 1);
}
function average(prints) {
  const length = prints[0].length;
  const sum = new Array(length).fill(0);
  for (const print of prints) for (let i = 0; i < length; i++) sum[i] += print[i];
  const mean = sum.map((v) => v / prints.length);
  return mean;
}
// Does this clip sound like the enrolled person? Short clips are judged a little less strictly.
function matches(pcm, print, strict) {
  if (!Array.isArray(print) || !available()) return false; // Fail closed: never accept an unverified speaker
  const seconds = pcm.length / 2 / 16000;
  if (!Number.isFinite(seconds) || seconds < 0.6) return false;
  const clip = embed(pcm);
  if (!clip || clip.length !== print.length) return false;
  const score = cosine(clip, print);
  return Number.isFinite(score) && score >= (seconds < 1.2 ? strict - 0.08 : strict);
}
// Turns an utterance wave (data: URL, WAV) into 16 kHz mono PCM.
function pcmFromWave(url) {
  const bytes = Buffer.from(String(url).split(",")[1] ?? "", "base64");
  if (bytes.length < 48) return null;
  const rate = bytes.readUInt32LE(24);
  const body = bytes.subarray(44);
  if (!Number.isFinite(rate) || rate < 8000 || rate > 192000 || body.length < 2 || body.length % 2) return null;
  if (rate === 16000) return body;
  // Simple resampling to 16 kHz (straight-line interpolation) for other microphone rates.
  const count = Math.floor((body.length / 2) * (16000 / rate));
  const out = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i++) {
    const at = (i * rate) / 16000;
    const a = Math.floor(at), f = at - a;
    const x = body.readInt16LE(Math.min(a, body.length / 2 - 1) * 2);
    const y = body.readInt16LE(Math.min(a + 1, body.length / 2 - 1) * 2);
    out.writeInt16LE(Math.round(x + (y - x) * f), i * 2);
  }
  return out;
}
module.exports = { available, why, embed, cosine, average, matches, pcmFromWave };
