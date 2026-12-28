// Record mono PCM16 at 16 kHz for the local speaker embedding model.
// This file is shared by the Settings UI and Node tests; no audio leaves the PC.
async function recordVoiceClip(durationMs = 6000, noiseCancel = true) {
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext ||
      typeof AudioWorkletNode !== "function")
    throw Error("This window cannot access the microphone. Check microphone permissions.");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      sampleRate: 16000,
      echoCancellation: true,
      noiseSuppression: noiseCancel !== false,
      autoGainControl: true,
    },
  });
  let context, source, processor;
  try {
    context = new AudioContext({ sampleRate: 16000 });
    if (context.sampleRate !== 16000)
      throw Error("The microphone did not provide 16 kHz audio. Try another microphone.");
    await context.audioWorklet.addModule("audio.js");
    processor = new AudioWorkletNode(context, "pcm", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
    });
    const chunks = [];
    let length = 0;
    processor.port.onmessage = ({ data }) => {
      if (!(data instanceof ArrayBuffer) || data.byteLength !== 640) return;
      const chunk = new Uint8Array(data);
      chunks.push(chunk);
      length += chunk.length;
    };
    source = context.createMediaStreamSource(stream);
    source.connect(processor);
    processor.connect(context.destination);
    await context.resume();
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, durationMs);
      processor.onprocessorerror = () => {
        clearTimeout(timer);
        reject(Error("Microphone recording stopped unexpectedly. Try again."));
      };
    });
    if (stream.getAudioTracks().every((track) => track.readyState !== "live"))
      throw Error("The microphone disconnected during recording.");
    if (length < 16000 * 2 * Math.min(3, durationMs / 1000))
      throw Error("Not enough microphone audio was captured. Check the microphone and try again.");
    const pcm = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      pcm.set(chunk, offset);
      offset += chunk.length;
    }
    let binary = "";
    for (let at = 0; at < pcm.length; at += 0x8000)
      binary += String.fromCharCode(...pcm.subarray(at, at + 0x8000));
    return btoa(binary);
  } finally {
    if (source) {
      try { source.disconnect(); } catch {}
    }
    if (processor) {
      processor.port.onmessage = null;
      try { processor.disconnect(); } catch {}
    }
    stream.getTracks().forEach((track) => track.stop());
    if (context && context.state !== "closed") await context.close().catch(() => {});
  }
}

if (typeof window !== "undefined") window.recordVoiceClip = recordVoiceClip;
if (typeof module !== "undefined") module.exports = { recordVoiceClip };
