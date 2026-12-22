import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { Pop } from '../../components/Pop';
import { hueClass, HUES, type Hue } from '../../lib/colour';
import { imageId, imageUrl } from '../../lib/images';

export function Field({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`field${wide ? ' is-wide' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

interface TextProps {
  label: string;
  value: string;
  onChange(value: string): void;
  placeholder?: string;
  hint?: string;
  wide?: boolean;
  /** Grows with what is written in it. */
  long?: boolean;
  autoFocus?: boolean;
}

export function TextField({ label, value, onChange, placeholder, hint, wide, long, autoFocus }: TextProps) {
  const shared = { value, placeholder, autoFocus, onChange: (event: { target: { value: string } }) => onChange(event.target.value) };
  return (
    <Field label={label} hint={hint} wide={wide}>
      {long ? <textarea className="input" rows={2} {...shared} /> : <input className="input" {...shared} />}
    </Field>
  );
}

interface NumberProps {
  label: string;
  value: number | null;
  onChange(value: number | null): void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  placeholder?: string;
  /** Without a value there is nothing to fall back on, so an empty field keeps the old one. */
  required?: boolean;
}

/** A number, taken over when it is a sensible one. Half-typed values stay in the field. */
export function NumberField({ label, value, onChange, min = 0, max = 10_000_000, step = 1, unit, placeholder, required }: NumberProps) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => setText(value === null ? '' : String(value)), [value]);
  const read = (raw: string): number | null | undefined => {
    if (!raw.trim()) return required ? undefined : null;
    const number = Number(raw);
    return Number.isFinite(number) && number >= min && number <= max ? number : undefined;
  };
  return (
    <Field label={label}>
      <span className="with-unit">
        <input
          className="input"
          type="number"
          min={min}
          max={max}
          step={step}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            const next = read(event.target.value);
            if (next !== undefined) onChange(next);
          }}
          onBlur={() => setText(value === null ? '' : String(value))}
        />
        {unit && <i>{unit}</i>}
      </span>
    </Field>
  );
}

export interface Option<T extends string> {
  value: T;
  label: string;
  hue?: Hue;
}

/** One choice out of a list, in a menu. */
export function Choose<T extends string>({ label, value, options, onChange, className = 'choose' }: {
  label: string;
  value: T;
  options: Option<T>[];
  onChange(value: T): void;
  className?: string;
}) {
  const now = options.find((option) => option.value === value);
  const face = (option: Option<T>) => (
    <>
      {option.hue && <i className={`dot ${hueClass(option.hue)}`} />}
      <span className="label">{option.label}</span>
    </>
  );
  return (
    <Pop
      label={`${label}: ${now?.label ?? 'none'}`}
      className={className}
      trigger={
        <>
          {now && face(now)}
          <Icon name="down" size={13} />
        </>
      }
    >
      {(close) => (
        <div className="menu scroll">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={option.value === value}
              onClick={() => {
                close();
                onChange(option.value);
              }}
            >
              {face(option)}
            </button>
          ))}
        </div>
      )}
    </Pop>
  );
}

/** A labelled choice, laid out like the other fields. */
export function ChooseField<T extends string>(props: Parameters<typeof Choose<T>>[0]) {
  return (
    <div className="field">
      <span>{props.label}</span>
      <Choose {...props} />
    </div>
  );
}

export interface Pickable {
  id: string;
  label: string;
  hue?: Hue;
}

/** Several things out of a list, shown as tags that can be opened or taken away. */
export function Picks({ label, options, value, onChange, onOpen, none }: {
  label: string;
  options: Pickable[];
  value: string[];
  onChange(value: string[]): void;
  onOpen?(id: string): void;
  /** What to say when there is nothing to pick from. */
  none: string;
}) {
  const byId = new Map(options.map((option) => [option.id, option]));
  const chosen = value.flatMap((id) => byId.get(id) ?? []);
  const rest = options.filter((option) => !value.includes(option.id));
  return (
    <div className="picks">
      {chosen.map((option) => (
        <span key={option.id} className={`tag ${hueClass(option.hue ?? 'grey')}`}>
          {onOpen ? (
            <button type="button" className="tag-open" onClick={() => onOpen(option.id)}>
              {option.label}
            </button>
          ) : (
            option.label
          )}
          <button type="button" aria-label={`Remove ${option.label}`} onClick={() => onChange(value.filter((id) => id !== option.id))}>
            <Icon name="close" size={11} />
          </button>
        </span>
      ))}
      <Pop label={label} className="add-btn" trigger={<><Icon name="plus" size={13} />Add</>}>
        {(close) => (
          <div className="menu scroll">
            {rest.map((option) => (
              <button
                key={option.id}
                type="button"
                className={hueClass(option.hue ?? 'grey')}
                onClick={() => {
                  close();
                  onChange([...value, option.id]);
                }}
              >
                <i className="dot" />
                <span className="label">{option.label}</span>
              </button>
            ))}
            {rest.length === 0 && <p className="quiet">{options.length ? 'Everything is already here.' : none}</p>}
          </div>
        )}
      </Pop>
    </div>
  );
}

export function Hues({ label, value, onChange }: { label: string; value: Hue; onChange(hue: Hue): void }) {
  return (
    <div className="swatches" role="group" aria-label={label}>
      {HUES.map((hue) => (
        <button key={hue} type="button" className={`swatch ${hueClass(hue)}`} aria-label={hue} aria-pressed={value === hue} onClick={() => onChange(hue)} />
      ))}
    </div>
  );
}

/** A picture out of the vault. */
export function Picture({ source, alt, className }: { source: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    let gone = false;
    setUrl(null);
    setLost(false);
    const id = imageId(source);
    if (!id) return setLost(true);
    imageUrl(id).then(
      (found) => !gone && setUrl(found),
      () => !gone && setLost(true),
    );
    return () => {
      gone = true;
    };
  }, [source]);
  if (lost) return <span className={`is-lost ${className ?? ''}`}>This picture is not in the vault any more.</span>;
  return url ? <img className={className} src={url} alt={alt} /> : <span className={className} />;
}

/** Asks for files with the system's own dialog. */
export function pickFiles(types: string[], multiple: boolean, take: (files: File[]) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = multiple;
  input.accept = types.join(',');
  input.onchange = () => take([...(input.files ?? [])]);
  input.click();
}
