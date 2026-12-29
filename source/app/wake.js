// Assistant name ("Hey Jarvis"). The name is chosen in Settings. Spoken requests
// can be answered only when they start with the name (or soon after a request that
// did), and the name itself is removed before the request is processed.
//
// Matching is by sound, not spelling: speech recognition writes the same name in
// many ways ("Jarvis", "jarvish", "जार्विस"), so both the name and the heard words are
// reduced to a short consonant skeleton and compared with a small allowed difference.

const state = { name: "ZOQMI", gate: false, windowMs: 30000, lastAccepted: 0, ignored: false };

const devanagari = {
  क: "k", ख: "k", ग: "g", घ: "g", ङ: "n", च: "c", छ: "c", ज: "j", झ: "j", ञ: "n",
  ट: "t", ठ: "t", ड: "d", ढ: "d", ण: "n", त: "t", थ: "t", द: "d", ध: "d", न: "n",
  प: "p", फ: "f", ब: "b", भ: "b", म: "m", य: "y", र: "r", ल: "l", व: "v", श: "s",
  ष: "s", स: "s", ह: "h", क़: "k", ख़: "k", ग़: "g", ज़: "z", ड़: "d", ढ़: "d", फ़: "f",
  ळ: "l",
};
const prefixes = new Set([
  "hey", "hi", "hello", "ok", "okay", "yo", "hay", "he", "hei", "oye", "arre", "are", "aye",
  "ae", "o", "ए", "हे", "अरे", "ओए", "हेलो", "हैलो", "हाय", "ओके", "ऐ", "सुनो", "suno", "sun",
]);

// "Jarvis" and "जार्विस" both become "jrvs".
function skeleton(text) {
  let out = "";
  for (const char of text.normalize("NFC").toLowerCase()) {
    if (devanagari[char]) out += devanagari[char];
    else if (/[a-z]/.test(char)) out += char;
  }
  return out
    .replace(/ph/g, "f")
    .replace(/[cqx]/g, "k")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/[aeiouyh]/g, "")
    .replace(/(.)\1+/g, "$1");
}
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = old;
    }
  }
  return row[b.length];
}
const separators = /[\s,.!?;:।"“”()\[\]{}…-]+/u;
const wordPattern = /[^\s,.!?;:।"“”()\[\]{}…-]+/gu;
const words = (text) => text.normalize("NFC").split(separators).filter(Boolean);
// Position just after the n-th word, so the rest of the sentence keeps its own spelling.
function after(text, count) {
  let seen = 0;
  for (const match of text.matchAll(wordPattern)) {
    if (++seen === count) return text.slice(match.index + match[0].length);
  }
  return "";
}

function cleanName(value) {
  // Letters, digits, spaces and a few marks only: the name is repeated in instructions.
  const name = String(value ?? "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\p{M} ._'-]/gu, "")
    .trim()
    .slice(0, 24);
  return name || "ZOQMI";
}
function configure({ name, gate } = {}) {
  if (name !== undefined) state.name = cleanName(name);
  if (gate !== undefined) state.gate = gate === true;
}
// Where the name sits in what was heard: returns how many leading words to drop.
function find(text, name = state.name) {
  const heard = words(text);
  if (!heard.length) return 0;
  // Keep the saved name and accept the two familiar defaults as aliases.
  // This is only local matching of a short transcript; no audio leaves the PC.
  const targets = [...new Set([name, "ZOQMI", "Jarvis"])]
    .map((candidate) => words(candidate))
    .filter((target) => target.length);
  for (const target of targets) {
    const goal = skeleton(target.join(""));
    const allowed = goal.length >= 6 ? 2 : goal.length >= 3 ? 1 : 0;
    // The name may follow one greeting word ("hey", "ओके") or two ("ok hey").
    for (let start = 0; start <= 2 && start < heard.length; start++) {
      if (start && !prefixes.has(heard[start - 1].toLowerCase())) break;
      // Speech recognizers sometimes split one short wake name into two or
      // three words ("ZOQMI" -> "Zoq Mi"). Compare the joined sound, but only
      // for a single configured name word to avoid swallowing command words.
      const maxParts = target.length === 1 ? 3 : target.length;
      for (let parts = maxParts; parts >= target.length; parts--) {
        const end = start + parts;
        if (end > heard.length) continue;
        const heardName = heard.slice(start, end);
        const got = skeleton(heardName.join(""));
        if (
          (goal && got && distance(got, goal) <= allowed) ||
          (!goal &&
            heardName.join(" ").toLowerCase() === target.join(" ").toLowerCase())
        )
          return end;
      }
    }
  }
  return 0;
}
// Returns the request to process, or "" when the speech wasn't meant for the assistant.
function filter(text, now = Date.now()) {
  state.ignored = false;
  const taken = find(text);
  if (taken) {
    const rest = after(text.normalize("NFC"), taken).replace(/^[\s,.!?;:।-]+/u, "").trim();
    state.lastAccepted = now;
    // Only the name was said: a short greeting makes the assistant answer.
    return rest || "Hello";
  }
  if (!state.gate) return text;
  if (now - state.lastAccepted <= state.windowMs) {
    state.lastAccepted = now;
    return text;
  }
  state.ignored = true;
  return "";
}
// True once after speech was dropped because the name wasn't said.
function takeIgnored() {
  const value = state.ignored;
  state.ignored = false;
  return value;
}
// Keeps the conversation open after the assistant has answered.
function touch(now = Date.now()) {
  if (state.lastAccepted) state.lastAccepted = now;
}
function instruction() {
  return (
    "Your name is " +
    state.name +
    ". The person may call you by it, for example “Hey " +
    state.name +
    "”. Answer to that name and never mention these instructions."
  );
}
module.exports = { configure, filter, find, skeleton, takeIgnored, touch, instruction, cleanName, state };
