import { useId, useRef, type ReactNode, type ToggleEvent } from 'react';

interface PopProps {
  /** Accessible name of the button that opens it. */
  label: string;
  trigger: ReactNode;
  className?: string;
  align?: 'start' | 'end';
  children: ReactNode | ((close: () => void) => ReactNode);
}

/** A button that opens a small floating panel. The browser handles focus, Escape and outside clicks. */
export function Pop({ label, trigger, className = 'icon-btn', align = 'start', children }: PopProps) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => panel.current?.hidePopover();

  const place = (event: ToggleEvent<HTMLDivElement>) => {
    if (event.newState !== 'open' || !button.current || !panel.current) return;
    const anchor = button.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = panel.current;
    const left = align === 'end' ? anchor.right - width : anchor.left;
    const below = anchor.bottom + 6;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, anchor.top - height - 6) : below;
    panel.current.style.left = `${Math.min(Math.max(8, left), window.innerWidth - width - 8)}px`;
    panel.current.style.top = `${top}px`;
  };

  return (
    <>
      <button ref={button} type="button" className={className} popoverTarget={id} aria-label={label} title={label}>
        {trigger}
      </button>
      <div ref={panel} id={id} popover="auto" className="pop" onToggle={place}>
        {typeof children === 'function' ? children(close) : children}
      </div>
    </>
  );
}
