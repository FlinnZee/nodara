import { describe, expect, it } from 'vitest';
import { phonetic, typeBackspace, typeWijesekara, wholeLetters, WIJESEKARA } from './sinhala';
import { searchNotes } from './search';
import { displayTitle, docFromText, firstCharacters, wordCount } from './text';
import type { Note } from './types';

/** Types keys on the Wijesekara layout: a letter key alone, in capitals with Shift. */
function wijesekara(keys: string, kombuvaFirst = true): string {
  let text = '';
  for (const key of keys) {
    if (key === ' ') {
      text += ' ';
      continue;
    }
    const code = { ';': 'Semicolon', ',': 'Comma', '.': 'Period', '`': 'Backquote' }[key] ?? `Key${key.toUpperCase()}`;
    const [plain, shifted] = WIJESEKARA[code];
    const edit = typeWijesekara(text, /[A-Z]/.test(key) ? shifted : plain, kombuvaFirst);
    text = text.slice(0, text.length - edit.remove) + edit.insert;
  }
  return text;
}

describe('Sinhala by sound', () => {
  it.each([
    ['mama gedhara yanavaa', 'මම ගෙදර යනවා'],
    ['sixhala', 'සිංහල'],
    ['aayubOvan', 'ආයුබෝවන්'],
    ['shrii laxkaa', 'ශ්‍රී ලංකා'],
    ['vidhyaava', 'විද්‍යාව'],
    ['mamai', 'මමයි'],
    ['aethi', 'ඇති'],
    ['kaeema', 'කෑම'],
    ['pothak', 'පොතක්'],
    ['kRthi', 'කෘති'],
    ['nnga nnda nndha mmba', 'ඟ ඬ ඳ ඹ'],
    ['kaaryaya', 'කාර්යය'],
    ['vIdhya', 'වෛද්‍ය'],
    ['gauravaya', 'ගෞරවය'],
    ['chaaya chhaayaa', 'චාය ඡායා'],
    ['puNYa puNya', 'පුණ්ය පුණ්‍ය'],
    ['krrama', 'ක්රම'],
    ['dhharmaya', 'ධර්මය'],
    ['jIna', 'ජෛන'],
    ['oyaa kohedha', 'ඔයා කොහෙද'],
  ])('writes %s', (latin, sinhala) => expect(phonetic(latin)).toBe(sinhala));

  it('leaves figures and punctuation alone', () => expect(phonetic('eka 12, dhe?')).toBe('එක 12, දෙ?'));
});

describe('Sinhala on the Wijesekara layout', () => {
  it('takes the kombuva before its letter, as a typewriter does', () => {
    expect(wijesekara('ux')).toBe('මං');
    expect(wijesekara('f.or')).toBe('ගෙදර');
    expect(wijesekara('uf.')).toBe('මගෙ');
    expect(wijesekara('fmd;')).toBe('පොත');
    expect(wijesekara('fnda')).toBe('බෝ');
    expect(wijesekara('ffo')).toBe('දෛ');
    expect(wijesekara('ft')).toBe('ඓ');
  });

  it('takes it after its letter when set so', () => {
    expect(wijesekara('u.f', false)).toBe('මගෙ');
    expect(wijesekara('mfd;', false)).toBe('පොත');
  });

  it('joins rakaransaya and yansaya ahead of the vowel sign', () => {
    expect(wijesekara('l`')).toBe('ක්‍ර');
    expect(wijesekara('fl`')).toBe('ක්‍රෙ');
    expect(wijesekara('l`u')).toBe('ක්‍රම');
    expect(wijesekara('jsoHdj')).toBe('විද්‍යාව');
    expect(wijesekara('Y`S')).toBe('ශ්‍රී');
  });

  it('builds the long vowels from their parts', () => {
    expect(wijesekara('wd')).toBe('ආ');
    expect(wijesekara('we')).toBe('ඇ');
    expect(wijesekara('ta')).toBe('ඒ');
    expect(wijesekara('Ta')).toBe('ඕ');
    expect(wijesekara('WA')).toBe('ඌ');
  });

  it('deletes a joined mark as one', () => {
    expect(typeBackspace('ක්‍ර')).toEqual({ remove: 3, insert: '' });
    expect(typeBackspace('ම\u200cෙ')).toEqual({ remove: 2, insert: '' });
    expect(typeBackspace('ගෙ')).toBeNull();
  });
});

it('replaces whole letters where half of one cannot be selected', () => {
  expect(wholeLetters('මග්', { remove: 1, insert: 'ෙ' })).toEqual({ remove: 2, insert: 'ගෙ' });
  expect(wholeLetters('ක්‍ර්', { remove: 1, insert: '' })).toEqual({ remove: 2, insert: 'ර' });
  expect(wholeLetters('ම', { remove: 0, insert: 'ා' })).toEqual({ remove: 0, insert: 'ා' });
  expect(wholeLetters('ලන්ක්', { remove: 1, insert: '' })).toEqual({ remove: 4, insert: 'න්ක' });
  expect(wholeLetters('මන්ද්ර්', { remove: 1, insert: 'ි' })).toEqual({ remove: 6, insert: 'න්ද්රි' });
});

describe('Sinhala text in the app', () => {
  const note = (title: string, body: string): Note => ({
    id: title, title, doc: docFromText(body), text: body, tags: [], folderId: null, favorite: false, inbox: false,
    revision: 1, createdAt: 1, updatedAt: 1, deletedAt: null,
  });

  it('counts words, not the letters between vowel signs', () => {
    expect(wordCount('මම ගෙදර යනවා')).toBe(3);
    expect(wordCount('ශ්‍රී ලංකාව, 2026.')).toBe(3);
  });

  it('finds a word however its joins were typed', () => {
    const notes = [note('සටහන', 'විද්‍යාව ගැන')];
    expect(searchNotes(notes, [], 'විද්යාව')).toHaveLength(1);
    expect(searchNotes(notes, [], 'විද්‍යාව')[0].snippet?.match).toBe('විද්‍යාව');
  });

  it('never cuts a letter from its vowel sign', () => {
    expect(firstCharacters('ගෙදර', 1)).toBe('ගෙ');
    expect(displayTitle({ title: '', text: 'ආයුබෝවන්' })).toBe('ආයුබෝවන්');
  });
});
