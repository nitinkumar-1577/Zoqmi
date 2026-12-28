// Voice settings shared by the microphone code: strong noise cancellation, "only my
// voice", and the saved voice print. main.js keeps this in step with the saved settings.
const state = {
  noise: true, // clean the microphone with RNNoise
  lock: false, // answer only to the enrolled voice
  print: null, // average voice embedding of the person (array of numbers)
  strict: 0.5, // how close a voice must be to count as theirs (cosine similarity)
  listening: false, // listen for the assistant's name even while the bar is closed
};
function configure(next = {}) {
  if (next.noise !== undefined) state.noise = next.noise !== false;
  if (next.lock !== undefined) state.lock = next.lock === true;
  if (next.listening !== undefined) state.listening = next.listening === true;
  if (next.print !== undefined)
    state.print =
      Array.isArray(next.print) && next.print.length === 256 && next.print.every(Number.isFinite)
        ? next.print
        : null;
  if (next.strict !== undefined && Number.isFinite(next.strict))
    state.strict = Math.min(0.8, Math.max(0.3, next.strict));
}
module.exports = { state, configure };
