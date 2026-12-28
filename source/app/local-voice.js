const { Speech, noTranscript } = require("./speech");

// Speech-only local client used when no AI provider is configured. It can run
// local quick commands, but never forwards an unrecognized request to an AI.
function createLocalVoiceClient({
  ready,
  transcribe,
  run,
  ui,
  finish,
  fail,
  tr,
  SpeechImpl = Speech,
}) {
  let speech;
  let active;
  let closed = false;
  const client = {
    rate: 16000,
    speech: null,
    voiceReady: () => ready(),
    audio(bytes) {
      if (!closed) speech.push(bytes);
    },
    interrupt() {
      active?.abort();
      active = null;
      speech?.reset();
    },
    close() {
      if (closed) return;
      closed = true;
      client.interrupt();
      speech?.close?.();
    },
    partial(text) {
      ui("partial", text);
    },
    quiet() {
      finish("", "quiet");
    },
    missed() {
      finish(tr("Didn’t catch that. Try again?"), "missed");
    },
    done(message) {
      finish(message, "done");
    },
    error(message) {
      fail(message);
    },
    tr,
  };

  speech = new SpeechImpl(
    () => {},
    async (audio, pending) => {
      const controller = new AbortController();
      active = controller;
      try {
        const text = await speech.transcript(audio, controller.signal, pending);
        if (active === controller) active = null;
        if (controller.signal.aborted || closed) return;
        if (typeof text === "string" && text.trim()) await run(text.trim());
        else noTranscript(client);
      } catch (error) {
        if (!controller.signal.aborted && !closed)
          fail(error instanceof Error ? error.message : String(error));
      } finally {
        if (active === controller) active = null;
      }
    },
    () => {},
    16000,
  );
  speech.useLocalTranscription(transcribe, (text) => client.partial(text));
  client.speech = speech;
  return client;
}

module.exports = { createLocalVoiceClient };
