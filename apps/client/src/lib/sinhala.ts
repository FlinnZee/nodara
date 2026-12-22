/** How the keyboard writes: as Windows has it, or in Sinhala by sound or by the Wijesekara layout. */
export type Typing = 'english' | 'phonetic' | 'wijesekara';

/** What a key does to the text before the caret. */
export interface Edit {
  /** Characters to take away before the caret. */
  remove: number;
  insert: string;
}

const HAL = '\u0dca';
const ZWJ = '\u200d';
/** Keeps a vowel sign typed ahead of its letter from settling on the letter before it. */
const WAITING = '\u200c';
const RAKARA = `${HAL}${ZWJ}ර`;
const YANSAYA = `${HAL}${ZWJ}ය`;
const REPAYA = `ර${HAL}${ZWJ}`;

const CONSONANT = /[ක-ෆ]/;
const ENDS_BARE = /[ක-ෆ]$/;
const ENDS_HAL = new RegExp(`[ක-ෆ]${HAL}$`);

const CONSONANTS: Record<string, string> = {
  k: 'ක', K: 'ඛ', g: 'ග', G: 'ඝ', C: 'ඡ', j: 'ජ', J: 'ඣ',
  t: 'ට', T: 'ඨ', d: 'ඩ', D: 'ඪ', N: 'ණ', n: 'න', p: 'ප', P: 'ඵ', b: 'බ', B: 'ඹ', m: 'ම',
  y: 'ය', Y: 'ය', r: 'ර', l: 'ල', L: 'ළ', v: 'ව', V: 'ව', w: 'ව', W: 'ව',
  s: 'ස', S: 'ෂ', h: 'හ', f: 'ෆ', F: 'ෆ',
};

/** A second key that turns the letter just written into another one: the letter, the key, the new letter. */
const LETTER_PAIRS: [string, string, string][] = [
  ['ක', 'h', 'ඛ'], ['ග', 'h', 'ඝ'], ['ච', 'h', 'ඡ'], ['ඡ', 'h', 'ඡ'], ['ජ', 'h', 'ඣ'],
  ['ට', 'h', 'ත'], ['ත', 'h', 'ථ'], ['ඨ', 'h', 'ථ'], ['ඩ', 'h', 'ද'], ['ද', 'h', 'ධ'], ['ඪ', 'h', 'ධ'],
  ['ප', 'h', 'ඵ'], ['බ', 'h', 'භ'], ['ස', 'h', 'ශ'], ['ශ', 'h', 'ෂ'], ['ෂ', 'h', 'ෂ'], ['ඬ', 'h', 'ඳ'],
  [`න${HAL}න`, 'd', 'ඬ'], [`න${HAL}න`, 'g', 'ඟ'], [`න${HAL}න`, 'j', 'ඦ'], [`ම${HAL}ම`, 'b', 'ඹ'],
  ['ඛ', 'N', 'ඤ'], ['ඝ', 'N', 'ඥ'], ['ණ', 'G', 'ඞ'],
];

const VOWELS: Record<string, string> = {
  a: 'අ', A: 'ඇ', i: 'ඉ', I: 'ඓ', u: 'උ', U: 'ඌ', e: 'එ', E: 'ඒ', o: 'ඔ', O: 'ඕ',
};
const SIGNS: Record<string, string> = {
  a: '', A: 'ැ', i: 'ි', I: 'ෛ', u: 'ු', U: 'ූ', e: 'ෙ', E: 'ේ', o: 'ො', O: 'ෝ',
};
/** Vowels made longer, or into another one, by the next key. */
const VOWEL_PAIRS: [string, string, string][] = [
  ['අ', 'a', 'ආ'], ['අ', 'e', 'ඇ'], ['අ', 'u', 'ඖ'], ['ඇ', 'eaA', 'ඈ'], ['ඉ', 'i', 'ඊ'], ['උ', 'u', 'ඌ'],
  ['එ', 'ea', 'ඒ'], ['ඔ', 'o', 'ඕ'],
  ['ැ', 'eaA', 'ෑ'], ['ි', 'i', 'ී'], ['ු', 'u', 'ූ'], ['ෙ', 'ea', 'ේ'], ['ො', 'o', 'ෝ'],
];
/** What a vowel key adds to a letter that already carries its own "a". */
const AFTER_BARE: Record<string, string> = { a: 'ා', e: 'ැ', A: 'ැ', i: 'යි', u: 'ෞ' };
/** Letters that keep a following r or y apart instead of joining with it. */
const NO_RAKARA = 'රනලයණළඤ';
const NO_YANSAYA = 'රය';

/**
 * Sinhala by sound. The text before the caret decides what a key means, so writing can go on
 * anywhere in a word. Null leaves the key as it is.
 */
export function typePhonetic(before: string, key: string): Edit | null {
  if (key === 'h' && before.endsWith('c')) return { remove: 1, insert: `ච${HAL}` };
  if (key === 'x' || key === 'M') return { remove: 0, insert: 'ං' };
  if (key === 'X' || key === 'H') return { remove: 0, insert: 'ඃ' };
  if (key === 'R') return typeVocalicR(before);
  if (key in VOWELS) return typeVowel(before, key);

  for (const [letter, next, made] of LETTER_PAIRS) {
    const end = letter + HAL;
    if (key === next && before.endsWith(end)) return { remove: end.length, insert: made + HAL };
  }
  const consonant = CONSONANTS[key];
  if (!consonant) return null;
  if (key === 'r' || key === 'y') {
    const joined = (key === 'r' ? RAKARA : YANSAYA) + HAL;
    // The same key again takes the join apart: ක්‍ර becomes ක්ර.
    if (before.endsWith(joined)) return { remove: joined.length, insert: joined.replace(ZWJ, '') };
    const apart = key === 'r' ? NO_RAKARA : NO_YANSAYA;
    if (ENDS_HAL.test(before) && !apart.includes(before.at(-2)!)) return { remove: 1, insert: joined };
  }
  return { remove: 0, insert: consonant + HAL };
}

function typeVocalicR(before: string): Edit {
  if (ENDS_HAL.test(before)) return { remove: 1, insert: 'ෘ' };
  if (before.endsWith('ෘ')) return { remove: 1, insert: 'ෲ' };
  if (before.endsWith(REPAYA)) return { remove: REPAYA.length, insert: 'ඍ' };
  if (before.endsWith('ඍ')) return { remove: 1, insert: 'ඎ' };
  return { remove: 0, insert: REPAYA };
}

function typeVowel(before: string, key: string): Edit {
  if (ENDS_HAL.test(before)) return { remove: 1, insert: SIGNS[key] };
  const last = before.at(-1) ?? '';
  for (const [vowel, keys, made] of VOWEL_PAIRS) {
    if (last === vowel && keys.includes(key)) return { remove: 1, insert: made };
  }
  if (ENDS_BARE.test(before) && AFTER_BARE[key]) return { remove: 0, insert: AFTER_BARE[key] };
  // Two vowels never meet in Sinhala: "ai" is written අයි.
  if (key === 'i' && /[අආාැෑුූෙේොෝ]$/.test(before)) return { remove: 0, insert: 'යි' };
  return { remove: 0, insert: VOWELS[key] };
}

/** What each key writes: alone, with Shift, with AltGr, with both. After SLS 1134, as in Windows. */
export const WIJESEKARA: Record<string, [string, string, string?, string?]> = {
  Backquote: [RAKARA, REPAYA, '`', '~'],
  KeyQ: ['ු', 'ූ', 'ෞ'], KeyW: ['අ', 'උ', 'ො'], KeyE: ['ැ', 'ෑ', 'ෛ'], KeyR: ['ර', 'ඍ', 'ේ'],
  KeyT: ['එ', 'ඔ', 'ඒ'], KeyY: ['හ', 'ශ', 'ඎ'], KeyU: ['ම', 'ඹ'], KeyI: ['ස', 'ෂ'],
  KeyO: ['ද', 'ධ', 'ඳ'], KeyP: ['ච', 'ඡ'], BracketLeft: ['ඤ', 'ඥ', '[', '{'], BracketRight: [';', ':', ']', '}'],
  Backslash: [HAL + ZWJ, '', '\\', '|'],
  KeyA: [HAL, 'ෟ', 'ෳ'], KeyS: ['ි', 'ී', 'ෝ'], KeyD: ['ා', 'ෘ', 'ෲ'], KeyF: ['ෙ', 'ෆ', 'ආ'],
  KeyG: ['ට', 'ඨ', 'ඇ'], KeyH: ['ය', YANSAYA, 'ඈ'], KeyJ: ['ව', 'ළු', ZWJ], KeyK: ['න', 'ණ', 'ඓ'],
  KeyL: ['ක', 'ඛ', 'ඕ'], Semicolon: ['ත', 'ථ', 'ඖ'], Quote: ['.', ',', '෴'],
  KeyZ: ["'", '"', 'ඌ'], KeyX: ['ං', 'ඃ', 'ඞ'], KeyC: ['ජ', 'ඣ', 'ඦ'], KeyV: ['ඩ', 'ඪ', 'ඬ'],
  KeyB: ['ඉ', 'ඊ', 'ඐ'], KeyN: ['බ', 'භ', WAITING], KeyM: ['ප', 'ඵ'],
  Comma: ['ල', 'ළ', 'ඏ', '<'], Period: ['ග', 'ඝ', 'ඟ', '>'],
};

/** Parts typed one after the other that are one letter or sign: the first, the second, the result. */
const PARTS: [string, string, string][] = [
  ['අ', 'ා', 'ආ'], ['අ', 'ැ', 'ඇ'], ['අ', 'ෑ', 'ඈ'], ['උ', 'ෟ', 'ඌ'], ['ඔ', 'ෟ', 'ඖ'], ['ඔ', HAL, 'ඕ'],
  ['එ', HAL, 'ඒ'], ['ඍ', 'ෘ', 'ඎ'],
  ['ෙ', 'ා', 'ො'], ['ෙ', HAL, 'ේ'], ['ෙ', 'ෟ', 'ෞ'], ['ෙ', 'ෙ', 'ෛ'], ['ො', HAL, 'ෝ'], ['ේ', 'ා', 'ෝ'], ['ෘ', 'ෘ', 'ෲ'],
];

/**
 * Sinhala on the Wijesekara layout. With `kombuvaFirst`, ෙ is typed ahead of its letter, as on a
 * typewriter; otherwise after it, as Windows' own keyboard has it.
 */
export function typeWijesekara(before: string, text: string, kombuvaFirst: boolean): Edit {
  const waiting = new RegExp(`${WAITING}([ෙෛ])$`).exec(before)?.[1];
  if (waiting && CONSONANT.test(text[0]) && text !== REPAYA) return { remove: 2, insert: text + waiting };
  if (waiting && text === 'එ') return { remove: 2, insert: 'ඓ' };
  if (text === 'ෙ' && kombuvaFirst) {
    return waiting ? { remove: 1, insert: 'ෛ' } : { remove: 0, insert: `${WAITING}ෙ` };
  }
  for (const [first, second, made] of PARTS) {
    if (text === second && before.endsWith(first)) return { remove: first.length, insert: made };
  }
  if (text === RAKARA || text === YANSAYA) {
    // Joins to the letter, ahead of a vowel sign that is already there.
    const sign = /[ක-ෆ]([්-ෟෲෳ]?)$/.exec(before)?.[1] ?? '';
    return { remove: sign.length, insert: text + (sign === HAL ? '' : sign) };
  }
  return { remove: 0, insert: text };
}

/** Takes joined marks away together: their joiner is invisible, so one left behind would puzzle. */
export function typeBackspace(before: string): Edit | null {
  for (const end of [RAKARA, YANSAYA, REPAYA, HAL + ZWJ]) {
    if (before.endsWith(end)) return { remove: end.length, insert: '' };
  }
  return new RegExp(`${WAITING}[ෙෛ]$`).test(before) ? { remove: 2, insert: '' } : null;
}

/**
 * The same edit, made to start where a letter starts: a plain field cannot select half of one.
 * It also takes consonants joined by a hal kirima, as in න්ක, for a single letter.
 */
export function wholeLetters(before: string, { remove, insert }: Edit): Edit {
  const kept = before.length - remove;
  let start = kept;
  const inside = (at: number) => /[\p{M}\u200c\u200d]/u.test(before[at]) || before[at - 1] === HAL;
  while (start > 0 && start < before.length && inside(start)) start -= 1;
  return { remove: before.length - start, insert: before.slice(start, kept) + insert };
}

/** Writes Latin letters as Sinhala, the way typing them one by one would. */
export function phonetic(latin: string): string {
  let text = '';
  for (const key of latin) {
    const edit = typePhonetic(text, key);
    text = edit ? text.slice(0, text.length - edit.remove) + edit.insert : text + key;
  }
  return text;
}
