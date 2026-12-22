import { useEffect, useState, type KeyboardEvent } from 'react';

/** For something laid over the workspace: gives the focus back to where it was once this closes. */
export function useReturnFocus(): void {
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    },
    [opener],
  );
}

/** Enter in a title goes on to the start of the text below it. */
export function toTextOnEnter(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
  event.preventDefault();
  event.currentTarget.closest('.sheet')?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
}
