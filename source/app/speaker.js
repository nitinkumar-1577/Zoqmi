// Local speaker verification. A missing model or failed inference must never
// silently accept an unknown voice when "Only listen to my voice" is enabled.
const fs = require("node:fs");
const path = require("node:path");
const MODEL = "speaker.onnx";

function pcmFromWave(url) {
  const raw = String(url ?? "");
  const comma = raw.indexOf(",");
  const bytes = Buffer.from(comma >= 0 ? raw.slice(comma + 1) : raw, "base64");
  if (bytes.length < 44 || bytes.toString("ascii", 0, 4) !== "RIFF" ||
      bytes.toString("ascii", 8, 12) !== "WAVE") return null;
  let format = 0, channels = 0, rate = 0, bits = 0, start = -1, size = 0;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = bytes.toString("ascii", at, at + 4);
    const chunkSize = bytes.readUInt32LE(at + 4);
    const body = at + 8;
    if (chunkSize > bytes.length - body) return null;
    if (id === "fmt " && chunkSize >= 16) {
      format = bytes.readUInt16LE(body);
      channels = bytes.readUInt16LE(body + 2);
      rate = bytes.readUInt32LE(body + 4);
      bits = bytes.readUInt16LE(body + 14);
    } else if (id === "data") {
      start = body;
      size = chunkSize;
      break;
    }
    at = body + chunkSize + (chunkSize & 1);
  }
  if (format !== 1 || ![1, 2].includes(channels) || bits !== 16 ||
      rate < 8000 || rate > 96000 || start < 0 || size < channels * 2) return null;
  const frameBytes = channels * 2;
  const frames = Math.floor(size / frameBytes);
  const mono = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) {
    let sample = bytes.readInt16LE(start + i * frameBytes);
    if (channels === 2)
      sample = Math.round((sample + bytes.readInt16LE(start + i * frameBytes + 2)) / 2);
    mono.writeInt16LE(sample, i * 2);
  }
  if (rate === 16000) return mono;
  const count = Math.floor(frames * 16000 / rate);
  if (!count) return null;
  const out = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i++) {
    const at = i * rate / 16000;
    const a = Math.floor(at), fraction = at - a;
    const x = mono.readInt16LE(Math.min(a, frames - 1) * 2);
    const y = mono.readInt16LE(Math.min(a + 1, frames - 1) * 2);
    out.writeInt16LE(Math.round(x + (y - x) * fraction), i * 2);
  }
  return out;
}

function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length)
    return -1;
  let dot = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) return -1;
    dot += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return dot / (Math.sqrt(x * y) || 1);
}
function average(prints) {
  if (!Array.isArray(prints) || prints.length < 1 ||
      !prints.every((p) => Array.isArray(p) && p.length === prints[0].length &&
        p.length >= 64 && p.every(Number.isFinite)))
    throw Error("The voice recordings did not produce compatible voice prints.");
  const sum = new Array(prints[0].length).fill(0);
  for (const print of prints)
    for (let i = 0; i < sum.length; i++) sum[i] += print[i];
  return sum.map((v) => v / prints.length);
}

function createSpeaker({
  fsImpl = fs,
  pathImpl = path,
  resourcesPath = process.resourcesPath,
  dirname = __dirname,
  loadRuntime = () => require("sherpa-onnx-node"),
} = {}) {
  let extractor;
  let reason = "";
  function modelFile() {
    const packaged = resourcesPath && pathImpl.join(resourcesPath, "speaker", MODEL);
    for (const file of [packaged, pathImpl.join(dirname, "..", "speaker", MODEL)])
      if (file && fsImpl.existsSync(file)) return file;
    return null;
  }
  function load() {
    if (extractor !== undefined) return extractor;
    try {
      const file = modelFile();
      if (!file) throw Error("The speaker.onnx model was not included in this installation.");
      const sherpa = loadRuntime();
      if (typeof sherpa?.SpeakerEmbeddingExtractor !== "function")
        throw Error("The speaker-recognition runtime is incomplete.");
      extractor = new sherpa.SpeakerEmbeddingExtractor({
        model: file, numThreads: 1, debug: false, provider: "cpu",
      });
      if (!extractor || typeof extractor.createStream !== "function" ||
          typeof extractor.isReady !== "function" || typeof extractor.compute !== "function")
        throw Error("The speaker-recognition runtime could not initialize the model.");
      reason = "";
    } catch (error) {
      extractor = null;
      reason = error instanceof Error ? error.message : String(error);
    }
    return extractor;
  }
  const available = () => load() !== null;
  const why = () => reason;
  function embed(pcm) {
    const model = load();
    if (!model || !Buffer.isBuffer(pcm) || pcm.length < 16000 * 2 * 0.6 ||
        pcm.length % 2 !== 0) return null;
    try {
      const samples = new Float32Array(pcm.length / 2);
      for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
      const stream = model.createStream();
      stream.acceptWaveform({ sampleRate: 16000, samples });
      if (!model.isReady(stream)) return null;
      const vector = Array.from(model.compute(stream));
      if (vector.length !== 256 || !vector.every(Number.isFinite)) return null;
      return vector;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
      return null;
    }
  }
  function matches(pcm, print, strict = 0.5) {
    // Fail closed: no enrollment, no model, invalid audio, or a short clip means
    // "not verified", never "probably the enrolled person".
    if (!Array.isArray(print) || print.length !== 256 ||
        !print.every(Number.isFinite) || !available()) return false;
    const clip = embed(pcm);
    if (!clip || clip.length !== print.length) return false;
    const threshold = Number.isFinite(strict) ? Math.min(0.8, Math.max(0.3, strict)) : 0.5;
    const seconds = pcm.length / 2 / 16000;
    return cosine(clip, print) >= (seconds < 1.2 ? threshold - 0.08 : threshold);
  }
  return { available, why, embed, matches, modelFile };
}
const speaker = createSpeaker();
module.exports = { ...speaker, createSpeaker, cosine, average, pcmFromWave };
