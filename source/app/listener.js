// Hands-free listening. A hidden page keeps the microphone open only while the bar is
// closed, and hands 20 ms blocks of 16 kHz sound to the main program, which listens
// for the assistant's name. Nothing is saved or sent anywhere.
const bridge = window.listenBridge;
let stream = null;
let context = null;
let nodes = [];

async function start() {
  if (stream) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    context = new AudioContext({ sampleRate: 16000 });
    // Hidden always-on listeners can be created while Chromium's audio context
    // is suspended. Explicitly resume it before wiring the microphone pipeline.
    if (context.state !== "running") await context.resume();
    if (context.state !== "running")
      throw Error("Microphone audio is paused. Check Windows microphone privacy settings.");
    const source = context.createMediaStreamSource(stream);
    const tap = context.createScriptProcessor(2048, 1, 1);
    let carry = new Int16Array(0);
    tap.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const merged = new Int16Array(carry.length + input.length);
      merged.set(carry);
      for (let i = 0; i < input.length; i++)
        merged[carry.length + i] = Math.max(-32768, Math.min(32767, Math.round(input[i] * 32767)));
      let at = 0;
      while (merged.length - at >= 320) {
        bridge.pcm(merged.slice(at, at + 320).buffer);
        at += 320;
      }
      carry = merged.slice(at);
    };
    source.connect(tap);
    tap.connect(context.destination); // silent: nothing is written to the output
    nodes = [source, tap];
  } catch (error) {
    stop();
    bridge.failed(error?.message || "The microphone could not be opened.");
  }
}
function stop() {
  for (const node of nodes) {
    try { node.disconnect(); } catch { /* already closed */ }
  }
  nodes = [];
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  context?.close().catch(() => {});
  context = null;
}
bridge.onState((on) => (on ? start() : stop()));
