import { useLayoutEffect, useRef, type ReactNode } from 'react';

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange(value: T): void;
  className?: string;
}

/** One choice out of a few. The highlight slides to whichever option is on. */
export function Segmented<T extends string>({ label, value, options, onChange, className }: SegmentedProps<T>) {
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const host = root.current;
    if (!host) return;
    const move = () => {
      const active = host.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!active) return;
      host.style.setProperty('--at', `${active.offsetLeft}px`);
      host.style.setProperty('--wide', `${active.offsetWidth}px`);
    };
    move();
    // Text widths change once the typeface has loaded and with the window.
    const watch = new ResizeObserver(move);
    watch.observe(host);
    return () => watch.disconnect();
  }, [value, options.length]);

  return (
    <div ref={root} className={`segmented${className ? ` ${className}` : ''}`} role="group" aria-label={label}>
      {options.some((option) => option.value === value) && <i aria-hidden="true" />}
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
