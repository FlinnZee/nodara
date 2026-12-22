import { typeBackspace, typePhonetic, typeWijesekara, wholeLetters, WIJESEKARA, type Edit, type Typing } from './sinhala';

export interface TypingPrefs {
  typing: Typing;
  /** On the Wijesekara layout: whether ෙ is typed ahead of its letter. */
  kombuva: 'before' | 'after';
}

/** A place that takes text: what stands before the caret, and how to change it. */
export interface Field {
  before: string;
  /** Whether text is selected, which the next key replaces. */
  selected: boolean;
  apply(edit: Edit): void;
}

/** How much text before the caret a key can depend on. */
export const REACH = 12;

const editors = new WeakMap<Element, () => Field | null>();

/** Lets an editor that keeps its own document take Sinhala typing. */
export function takeTyping(element: Element, field: () => Field | null): void {
  editors.set(element, field);
}

const TEXT_INPUTS = ['text', 'search', ''];

function plainField(element: HTMLInputElement | HTMLTextAreaElement): Field | null {
  if (element.readOnly || element.disabled) return null;
  if (element instanceof HTMLInputElement && !TEXT_INPUTS.includes(element.getAttribute('type') ?? '')) return null;
  const from = element.selectionStart ?? 0;
  const to = element.selectionEnd ?? from;
  const before = element.value.slice(Math.max(0, from - REACH), from);
  return {
    before,
    selected: to > from,
    apply: (edit) => {
      const { remove, insert } = wholeLetters(before, edit);
      element.setSelectionRange(from - remove, to);
      // The browser's own editing command keeps undo working and tells React about the change.
      if (insert) document.execCommand('insertText', false, insert);
      else document.execCommand('delete');
    },
  };
}

function fieldAt(target: EventTarget | null): Field | null {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return plainField(target);
  if (!(target instanceof Element)) return null;
  const editor = target.closest('[contenteditable="true"]');
  return (editor && editors.get(editor)?.()) ?? null;
}

/** Which of a key's letters is meant: 0 alone, 1 with Shift, 2 with AltGr, 3 with both. */
const levelOf = (shift: boolean, altGr: boolean): number => (altGr ? 2 : 0) + (shift ? 1 : 0);

/** Writes a Wijesekara key at the caret, as if it was pressed. */
export function pressKey(code: string, shift: boolean, altGr: boolean, prefs: TypingPrefs): void {
  const field = fieldAt(document.activeElement);
  const text = WIJESEKARA[code]?.[levelOf(shift, altGr)];
  if (field && text) field.apply(typeWijesekara(field.before, text, prefs.kombuva === 'before'));
}

/**
 * Turns key presses into Sinhala wherever text is written, until the returned function is called.
 * Passwords are never touched, and neither are the keys of a Sinhala keyboard set up in Windows.
 */
export function listenForTyping(current: () => TypingPrefs | null, toggle: () => void): () => void {
  let rightAlt = false;

  const editFor = (event: KeyboardEvent, prefs: TypingPrefs, field: Field): Edit | null => {
    if (event.key === 'Backspace') return event.ctrlKey || event.altKey || field.selected ? null : typeBackspace(field.before);
    if (event.key.length !== 1 || event.key > '~') return null;
    const altGr = event.getModifierState('AltGraph') || (event.ctrlKey && event.altKey) || (event.altKey && rightAlt);
    if ((event.ctrlKey || event.altKey) && !altGr) return null;
    if (prefs.typing === 'wijesekara') {
      const text = WIJESEKARA[event.code]?.[levelOf(event.shiftKey, altGr)];
      return text ? typeWijesekara(field.before, text, prefs.kombuva === 'before') : null;
    }
    // Capitals mean other letters here, so Caps Lock must not decide.
    if (altGr || !/[a-z]/i.test(event.key)) return null;
    return typePhonetic(field.before, event.shiftKey ? event.key.toUpperCase() : event.key.toLowerCase());
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.code === 'AltRight') rightAlt = true;
    const prefs = current();
    if (!prefs || event.isComposing || event.metaKey) return;
    if (event.code === 'Space' && event.ctrlKey && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggle();
      return;
    }
    if (prefs.typing === 'english') return;
    const field = fieldAt(event.target);
    const edit = field && editFor(event, prefs, field);
    if (!edit) return;
    event.preventDefault();
    event.stopPropagation();
    field.apply(edit);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.code === 'AltRight') rightAlt = false;
  };
  const onBlur = () => (rightAlt = false);

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
  };
}
