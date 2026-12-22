import { flushSync } from 'react-dom';

const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export const reducedMotion = (): boolean => reduced?.matches === true;

/**
 * Applies a state change as one continuous move: shared elements travel, the rest cross over.
 * The browser ignores clicks on what is moving, so this is for rare layout changes only; screens
 * and months, which people click through quickly, animate with CSS instead.
 */
export function morph(update: () => void): void {
  if (reducedMotion() || !document.startViewTransition || document.visibilityState === 'hidden') {
    update();
    return;
  }
  const transition = document.startViewTransition(() => flushSync(update));
  // A newer transition skips this one; the state change itself has still been applied.
  transition.finished.catch(() => undefined);
  transition.ready.catch(() => undefined);
}
