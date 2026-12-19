/**
 * Voice language helpers: language detection and normalisation of English, Hindi,
 * Kannada and Hinglish transcripts into lower-case English tokens, with spoken
 * numbers ("two hundred fifty") turned into digits.
 */
export type Lang = "en" | "hi" | "kn";

/** Native-script and transliterated words → English tokens the parser understands. */
export const TRANSLATE: Record<string, string> = {
  // Hindi (Devanagari)
  "जूते": "shoes", "जूता": "shoes", "चप्पल": "sandals", "सैंडल": "sandals", "दूध": "milk", "चावल": "rice", "सेब": "apples",
  "गाजर": "carrots", "सब्जी": "vegetables", "सब्ज़ी": "vegetables", "फल": "fruit", "कॉफी": "coffee", "कॉफ़ी": "coffee", "चाय": "chai",
  "बिस्कुट": "cookies", "हेडफोन": "headphones", "हेडफ़ोन": "headphones", "चार्जर": "charger", "माउस": "mouse", "मोमबत्ती": "candle",
  "बारिश": "monsoon", "मानसून": "monsoon", "ऑर्गेनिक": "organic", "दुकान": "shop", "दुकानें": "shops", "खरीदो": "buy", "खरीदें": "buy",
  "खरीदना": "buy", "मंगाओ": "buy", "ऑर्डर": "order", "कार्ट": "cart", "जोड़ो": "add", "डालो": "add", "ट्रेंडिंग": "trending",
  "लोकप्रिय": "popular", "किसने": "who bought", "तुलना": "compare", "वीडियो": "video", "दिखाओ": "show", "फिर": "again",
  "दोबारा": "again", "खुली": "open", "खुला": "open", "अभी": "now", "सस्ता": "cheapest", "सबसे": "", "रुपये": "rupees", "रुपए": "rupees",
  "एक": "one", "दो": "two", "तीन": "three", "चार": "four", "पांच": "five", "पाँच": "five",
  // Hinglish
  "chappal": "sandals", "joote": "shoes", "doodh": "milk", "chawal": "rice", "sabzi": "vegetables", "kharido": "buy",
  "kharidna": "buy", "mangao": "buy", "dikhao": "show", "dukaan": "shop", "dukan": "shop", "kisne": "who bought", "phir": "again",
  "dobara": "again", "sasta": "cheapest", "khula": "open", "abhi": "now", "ek": "one", "teen": "three", "paanch": "five",
  // Kannada
  "ಚಪ್ಪಲಿ": "sandals", "ಶೂ": "shoes", "ಹಾಲು": "milk", "ಅಕ್ಕಿ": "rice", "ಸೇಬು": "apples", "ತರಕಾರಿ": "vegetables", "ಹಣ್ಣು": "fruit",
  "ಕಾಫಿ": "coffee", "ಚಹಾ": "chai", "ಹೆಡ್‌ಫೋನ್": "headphones", "ಚಾರ್ಜರ್": "charger", "ಮಳೆ": "monsoon", "ಸಾವಯವ": "organic",
  "ಅಂಗಡಿ": "shop", "ಅಂಗಡಿಗಳು": "shops", "ಖರೀದಿಸು": "buy", "ಖರೀದಿ": "buy", "ಕೊಳ್ಳು": "buy", "ಕಾರ್ಟ್": "cart", "ಸೇರಿಸು": "add",
  "ಜನಪ್ರಿಯ": "popular", "ಟ್ರೆಂಡಿಂಗ್": "trending", "ಯಾರು": "who bought", "ಹೋಲಿಸು": "compare", "ವೀಡಿಯೊ": "video", "ತೋರಿಸು": "show",
  "ಮತ್ತೆ": "again", "ತೆರೆದ": "open", "ಈಗ": "now", "ರೂಪಾಯಿ": "rupees", "ಒಂದು": "one", "ಎರಡು": "two", "ಮೂರು": "three",
  "angadi": "shop", "matte": "again", "kharidi": "buy",
  // Yes / no (for spoken confirmations)
  "हाँ": "yes", "हां": "yes", "जी हाँ": "yes", "नहीं": "no", "रहने दो": "no", "ಹೌದು": "yes", "ಬೇಡ": "no", "ಇಲ್ಲ": "no",
  "haan": "yes", "haa": "yes", "nahi": "no", "nahin": "no",
};

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES: Record<string, number> = { hundred: 100, thousand: 1000, lakh: 100000 };
const isNumWord = (w: string) => w in UNITS || w in TENS || w in SCALES;

/** "update stock to fifteen" → "update stock to 15"; "two hundred and fifty" → "250". */
export function wordsToDigits(text: string): string {
  const words = text.split(" ");
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    if (!isNumWord(words[i]) || words[i] in SCALES) { out.push(words[i]); continue; }
    let total = 0;
    let current = 0;
    let last: "unit" | "tens" | "scale" | null = null;
    let j = i;
    for (; j < words.length; j++) {
      const w = words[j];
      if (w === "and" && j > i && words[j - 1] in SCALES && isNumWord(words[j + 1] ?? "")) continue;
      // "one two three" is three numbers (e.g. a spoken code), "twenty one" is one.
      if (w in UNITS && last === "unit") break;
      if (w in TENS && (last === "unit" || last === "tens")) break;
      last = w in UNITS ? "unit" : w in TENS ? "tens" : "scale";
      if (w in UNITS) current += UNITS[w];
      else if (w in TENS) current += TENS[w];
      else if (w === "hundred") current = (current || 1) * 100;
      else if (w in SCALES) { total += (current || 1) * SCALES[w]; current = 0; }
      else break;
    }
    out.push(String(total + current));
    i = j - 1;
  }
  return out.join(" ");
}

export function detectLanguage(text: string, hint?: string): Lang {
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  return hint === "hi" || hint === "kn" ? hint : "en";
}

const ENTRIES = Object.entries(TRANSLATE).sort((a, b) => b[0].length - a[0].length);

/** Normalise to lower-case English tokens (native words translated, numbers as digits). */
export function normalize(text: string): string {
  let t = ` ${text.toLowerCase().replace(/₹\s*/g, " rs ").replace(/(\d),(\d)/g, "$1$2")} `;
  // Native-script words may carry attached suffixes, so they are replaced as substrings
  // (longest first). Latin transliterations only replace whole words ("ek" ≠ "week").
  for (const [k, v] of ENTRIES) if (!/^[a-z]+$/.test(k)) t = t.split(k).join(` ${v} `);
  // Keep letters, combining marks (Indic vowel signs), digits and underscores (ids like ad_104).
  t = ` ${t.replace(/[^\p{L}\p{M}\p{N}_\s]/gu, " ").replace(/\s+/g, " ").trim()} `;
  for (const [k, v] of ENTRIES) if (/^[a-z]+$/.test(k)) t = t.replace(new RegExp(`(?<=\\s)${k}(?=\\s)`, "g"), v);
  return wordsToDigits(t.replace(/\s+/g, " ").trim());
}

/** "the" and filler words a speaker adds around commands. */
export const FILLER = /^(?:(?:hey|hi|ok|okay|vipani|please|can you|could you|would you|i want to|i d like to|i would like to|let s|lets)\s+)+/;
export const stripFiller = (t: string) => t.replace(FILLER, "").replace(/\s+(?:please|thanks|thank you)$/, "").trim();
