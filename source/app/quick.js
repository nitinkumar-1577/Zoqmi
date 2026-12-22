// Small everyday jobs that need no AI at all, in English, Hindi and Hinglish:
// open an app or site, search the web, volume and media keys, copy and paste, tabs,
// scrolling, screenshot, the time and the date, lock the screen. These run on this
// computer immediately. Anything longer or less clear still goes to the AI.
//
// parse() returns null when the request is not a simple job, otherwise
//   { kind: "step", step }                       a step the normal desktop code can run
//   { kind: "system", name, arg }               something done directly (open a link, volume ...)

const filler = new Set([
  "please", "plz", "pls", "zara", "jara", "ek", "mujhe", "muje", "mera", "meri", "mere", "ko", "ki", "ka", "ke",
  "kijiye", "kijiyega", "karo", "kro", "karna", "kar", "kardo", "krdo", "do", "de", "dena", "dijiye", "yaar", "bhai",
  "the", "a", "an", "to", "for", "me", "now", "abhi", "jaldi", "fir", "phir", "bas", "hi", "toh", "na", "can", "you", "could",
  "कृपया", "ज़रा", "जरा", "एक", "मुझे", "मेरा", "मेरी", "को", "की", "का", "के", "करो", "कर", "दो", "दे", "दीजिए", "भाई", "यार", "अभी", "प्लीज", "प्लीज़", "तो",
]);
const clean = (text) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[.,!?;:।"“”'’()\[\]{}…]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const words = (text) => clean(text).split(" ").filter(Boolean);

const apps = {
  chrome: ["chrome", "क्रोम", "google chrome", "गूगल क्रोम"],
  calculator: ["calculator", "calc", "कैलकुलेटर", "केलकुलेटर", "कैल्कुलेटर"],
  notepad: ["notepad", "नोटपैड"],
  settings: ["settings", "setting", "सेटिंग", "सेटिंग्स", "सेटिंगस"],
  files: ["files", "file", "file explorer", "explorer", "फाइल", "फाइल्स", "फ़ाइल", "फ़ाइल्स"],
  browser: ["browser", "ब्राउज़र", "ब्राउजर"],
  mail: ["mail", "email", "ईमेल", "मेल"],
  spotify: ["spotify", "स्पॉटिफाई", "स्पोटिफाई"],
  camera: ["camera", "कैमरा"],
  calendar: ["calendar", "कैलेंडर", "कैलेण्डर"],
  edge: ["edge", "एज", "microsoft edge"],
  word: ["word", "वर्ड", "microsoft word"],
  excel: ["excel", "एक्सेल"],
  teams: ["teams", "टीम्स"],
  slack: ["slack", "स्लैक"],
  whatsapp: ["whatsapp", "व्हाट्सएप", "व्हाट्सऐप", "वॉट्सऐप", "वाट्सएप"],
  vscode: ["vscode", "vs code", "visual studio code"],
  downloads: ["downloads", "download", "डाउनलोड", "डाउनलोड्स"],
  documents: ["documents", "डॉक्यूमेंट", "डाक्यूमेंट", "दस्तावेज़"],
  desktop: ["desktop", "डेस्कटॉप"],
  pictures: ["pictures", "photos", "फोटो", "तस्वीरें"],
  videos: ["videos", "वीडियो"],
};
const sites = {
  youtube: "https://www.youtube.com/", "यूट्यूब": "https://www.youtube.com/",
  google: "https://www.google.com/", "गूगल": "https://www.google.com/",
  gmail: "https://mail.google.com/", "जीमेल": "https://mail.google.com/",
  maps: "https://www.google.com/maps", "मैप्स": "https://www.google.com/maps",
  facebook: "https://www.facebook.com/", instagram: "https://www.instagram.com/",
  github: "https://github.com/", linkedin: "https://www.linkedin.com/",
  amazon: "https://www.amazon.in/", flipkart: "https://www.flipkart.com/",
  netflix: "https://www.netflix.com/", wikipedia: "https://www.wikipedia.org/",
  translate: "https://translate.google.com/", drive: "https://drive.google.com/",
  chatgpt: "https://chatgpt.com/", twitter: "https://x.com/",
};
const openVerbs = new Set(["open", "launch", "start", "run", "kholo", "khol", "chalu", "chalao", "shuru", "खोलो", "खोल", "ओपन", "चालू", "चलाओ", "शुरू", "लगाओ"]);
const phrase = (text) => words(text).filter((w) => !filler.has(w) || openVerbs.has(w));

const chords = [
  [/^(copy|कॉपी|copy karo|copy selection)$/, "primary+c"],
  [/^(paste|पेस्ट)$/, "primary+v"],
  [/^(cut|कट)$/, "primary+x"],
  [/^(undo|अनडू)$/, "primary+z"],
  [/^(redo|रीडू)$/, "primary+y"],
  [/^(save|सेव|save file)$/, "primary+s"],
  [/^(select all|sab select|सब सेलेक्ट|सब चुनो|sab chuno)$/, "primary+a"],
  [/^(refresh|reload|रिफ्रेश|रीफ्रेश|रीलोड|page refresh|page reload)$/, "f5"],
  [/^(close tab|tab close|tab band|टैब बंद|टैब बन्द|टैब क्लोज)$/, "primary+w"],
  [/^(new tab|naya tab|nayi tab|नया टैब|नई टैब|open new tab)$/, "primary+t"],
  [/^(next tab|agla tab|अगला टैब)$/, "ctrl+tab"],
  [/^(previous tab|pichla tab|पिछला टैब)$/, "ctrl+shift+tab"],
  [/^(show desktop|desktop dikhao|minimize all|sab minimize|सब मिनिमाइज|डेस्कटॉप दिखाओ)$/, "meta+d"],
  [/^(full screen|fullscreen|फुल स्क्रीन|पूरी स्क्रीन)$/, "f11"],
  [/^(zoom in|zoom badhao|ज़ूम इन|जूम इन)$/, "primary+="],
  [/^(zoom out|zoom kam|ज़ूम आउट|जूम आउट)$/, "primary+-"],
  [/^(go back|back|piche jao|peeche jao|पीछे जाओ|पीछे)$/, "alt+left"],
  [/^(go forward|forward|aage jao|आगे जाओ|आगे)$/, "alt+right"],
];

function parse(input, now = new Date()) {
  if (typeof input !== "string") return null;
  const raw = clean(input);
  if (!raw || raw.length > 90) return null;
  const all = words(input);
  if (all.length > 9) return null;
  const w = phrase(input);
  const text = w.join(" ");
  const has = (list) => w.some((x) => list.includes(x));

  // Scrolling
  if (has(["scroll", "स्क्रॉल", "scrol"]) || /^(neeche|niche|नीचे|upar|ऊपर) (jao|जाओ)$/.test(text)) {
    const up = has(["up", "upar", "ऊपर", "top", "uper"]);
    const down = has(["down", "neeche", "niche", "नीचे", "bottom"]);
    if (up !== down || w.length <= 2) return { kind: "step", step: { action: "scroll", dy: up ? -600 : 600 } };
  }
  // Screenshot
  if (has(["screenshot", "स्क्रीनशॉट", "screenshots", "ss"]) && w.length <= 4)
    return { kind: "step", step: { action: "copy_region", x: 0, y: 0, w: 1000, h: 1000 } };
  // Keyboard chords
  for (const [pattern, chord] of chords) if (pattern.test(text)) return { kind: "step", step: { action: "press", text: chord } };

  // Volume and media (Windows keys)
  const sound = has(["volume", "awaaz", "awaz", "आवाज़", "आवाज", "साउंड", "sound", "वॉल्यूम", "वोल्यूम"]);
  const upWords = ["up", "increase", "badhao", "badha", "zyada", "tez", "louder", "बढ़ाओ", "बढ़ा", "ज्यादा", "ज़्यादा", "तेज़", "तेज", "high"];
  const downWords = ["down", "decrease", "kam", "ghatao", "dheema", "halka", "lower", "quieter", "घटाओ", "कम", "धीमा", "धीमी", "हल्का"];
  const muteWords = ["mute", "म्यूट", "unmute", "chup", "चुप", "silent"];
  if (sound || has(muteWords)) {
    if (has(muteWords)) return { kind: "system", name: "key", arg: 0xad, repeat: 1, reply: "Muted" };
    if (has(upWords)) return { kind: "system", name: "key", arg: 0xaf, repeat: 5, reply: "Volume up" };
    if (has(downWords)) return { kind: "system", name: "key", arg: 0xae, repeat: 5, reply: "Volume down" };
  }
  if (/^(pause|play|play pause|resume|roko|rok|रोको|रुको|पॉज|plause|pause music|pause song|pause video|play music|play song|gana chalao|गाना चलाओ|gaana chalao)$/.test(text))
    return { kind: "system", name: "key", arg: 0xb3, repeat: 1, reply: "Done" };
  if (/^(next song|next track|agla gana|agla gaana|अगला गाना|skip song)$/.test(text))
    return { kind: "system", name: "key", arg: 0xb0, repeat: 1, reply: "Next" };
  if (/^(previous song|previous track|pichla gana|pichla gaana|पिछला गाना|last song)$/.test(text))
    return { kind: "system", name: "key", arg: 0xb1, repeat: 1, reply: "Previous" };

  // Time and date
  if (/^(time|what time|time kya|time kya hai|kitne baje|kitna baja|kya time|abhi time|samay|samay kya|samay kya hai|टाइम|टाइम क्या|टाइम क्या है|समय|समय क्या|समय क्या है|कितने बजे|कितना बजा|कितना बजा है|what is the time|whats the time|what s the time|current time|time batao|samay batao)$/.test(text))
    return { kind: "system", name: "time", arg: now };
  if (/^(date|today date|aaj ki date|aaj date|date kya|date kya hai|aaj kya date|aaj ki tareekh|tareekh|तारीख|आज की तारीख|आज की date|आज कौन सा दिन|aaj kaun sa din|what date|todays date|today s date|what is the date|what day|what day is it|aaj kaun sa din hai|आज कौन सा दिन है|day|din|आज तारीख|आज कौन सा दिन|aaj tareekh|aaj ka din|तारीख क्या है|tareekh kya hai)$/.test(text))
    return { kind: "system", name: "date", arg: now };

  // Lock
  if (/^(lock|lock screen|lock computer|lock pc|screen lock|लॉक|लॉक स्क्रीन|computer lock|pc lock)$/.test(text))
    return { kind: "system", name: "lock" };

  // Open an app or a website
  const opens = has([...openVerbs]);
  const target = w.filter((x) => !openVerbs.has(x)).join(" ");
  if (opens || w.length === 1) {
    for (const [name, aliases] of Object.entries(apps)) if (aliases.includes(target)) return { kind: "step", step: { action: "open", text: name } };
    if (Object.hasOwn(sites, target)) return { kind: "system", name: "open", arg: sites[target] };
    const site = /(?:^|\s)((?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:com|in|org|net|io|co|app|dev|ai)(?:\/\S*)?)(?:\s|$)/i.exec(input.trim());
    if (opens && site) return { kind: "system", name: "open", arg: /^https?:\/\//i.test(site[1]) ? site[1] : "https://" + site[1] };
  }
  // Search the web / YouTube
  let m = /^(?:youtube|यूट्यूब)(?: par| pe| me| पर| में| पे)? (.+?)(?: (?:chalao|play|search|dhundo|khojo|चलाओ|सर्च|खोजो))?$/.exec(text);
  if (m && !openVerbs.has(m[1])) return { kind: "system", name: "open", arg: "https://www.youtube.com/results?search_query=" + encodeURIComponent(m[1]) };
  m = /^(?:google|search|search for|dhundo|khojo|dhoondo|सर्च|खोजो|ढूंढो|ढूँढो|गूगल) (.+)$/.exec(text) ||
    /^(.+?) (?:search|google|dhundo|khojo|dhoondo|सर्च|खोजो|ढूंढो|ढूँढो)$/.exec(text);
  if (m && m[1].length >= 2 && !has(["on", "in"])) return { kind: "system", name: "open", arg: "https://www.google.com/search?q=" + encodeURIComponent(m[1]) };

  return null;
}

const day = (language, now) => {
  const hindi = language === "hi";
  const tongue = hindi ? "hi-IN" : "en-IN";
  return { time: now.toLocaleTimeString(tongue, { hour: "numeric", minute: "2-digit" }), date: now.toLocaleDateString(tongue, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) };
};
function reply(name, now, language) {
  const { time, date } = day(language, now);
  const prefix = language === "hi" ? ["अभी समय है ", "आज की तारीख "] : language === "hinglish" ? ["Abhi samay hai ", "Aaj ki date hai "] : ["It’s ", "Today is "];
  return name === "time" ? prefix[0] + time : prefix[1] + date;
}
module.exports = { parse, reply, clean };
