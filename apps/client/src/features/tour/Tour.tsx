import { ArrowLeft, ArrowRight, Check, Inbox, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useStore } from '../../app/store';
import { hueClass, type Hue } from '../../lib/colour';

function CaptureArt() {
  return (
    <div className="art art-capture">
      <div className="keys">
        <kbd>Ctrl</kbd>
        <kbd>Alt</kbd>
        <kbd>Space</kbd>
      </div>
      <div className="sheet">
        <i />
        <i />
        <i />
      </div>
      <div className="tray">
        <Inbox size={18} strokeWidth={1.6} />
        Inbox
        <b>1</b>
      </div>
    </div>
  );
}

function WriteArt() {
  return (
    <div className="art art-write">
      <div className="doc">
        <b />
        <i style={{ width: '82%' }} />
        <i style={{ width: '64%' }} />
        <span>
          <em className="is-done">
            <Check size={11} strokeWidth={3} />
          </em>
          <i style={{ width: '52%' }} />
        </span>
        <span>
          <em />
          <i style={{ width: '40%' }} />
        </span>
      </div>
      <div className="switch">
        <span>Rich text</span>
        <span>Markdown</span>
      </div>
    </div>
  );
}

const LINK_NODES: [number, number, number][] = [
  [160, 100, 15],
  [70, 50, 9],
  [252, 46, 9],
  [58, 150, 9],
  [262, 152, 9],
  [160, 22, 7],
];

function LinkArt() {
  return (
    <div className="art art-link">
      <svg viewBox="0 0 320 200" aria-hidden="true">
        {LINK_NODES.slice(1).map(([x, y], index) => (
          <line key={index} x1="160" y1="100" x2={x} y2={y} pathLength="1" style={{ ['--i' as string]: index }} />
        ))}
        {LINK_NODES.map(([x, y, radius], index) => (
          <circle key={index} cx={x} cy={y} r={radius} style={{ ['--i' as string]: index }} />
        ))}
      </svg>
      <code>[[Note title]]</code>
    </div>
  );
}

function MapArt() {
  return (
    <div className="art art-map">
      <figure style={{ ['--i' as string]: 0 }}>
        <svg viewBox="0 0 60 60" aria-hidden="true">
          <ellipse cx="30" cy="30" rx="24" ry="9" />
          <ellipse cx="30" cy="30" rx="24" ry="9" transform="rotate(60 30 30)" />
          <ellipse cx="30" cy="30" rx="24" ry="9" transform="rotate(120 30 30)" />
          <circle cx="30" cy="30" r="5" />
        </svg>
        <figcaption>Galaxy</figcaption>
      </figure>
      <figure style={{ ['--i' as string]: 1 }}>
        <svg viewBox="0 0 60 60" aria-hidden="true">
          <path d="M12 16L32 26L48 12M32 26L22 46L46 44L32 26" />
          <circle cx="12" cy="16" r="4" />
          <circle cx="48" cy="12" r="4" />
          <circle cx="32" cy="26" r="5" />
          <circle cx="22" cy="46" r="4" />
          <circle cx="46" cy="44" r="4" />
        </svg>
        <figcaption>Network</figcaption>
      </figure>
      <figure style={{ ['--i' as string]: 2 }}>
        <svg viewBox="0 0 60 60" aria-hidden="true">
          <circle className="ring" cx="30" cy="30" r="13" />
          <circle className="ring" cx="30" cy="30" r="24" />
          <circle cx="30" cy="30" r="5" />
          <circle cx="43" cy="30" r="3.5" />
          <circle cx="23" cy="19" r="3.5" />
          <circle cx="13" cy="47" r="3.5" />
          <circle cx="50" cy="16" r="3.5" />
        </svg>
        <figcaption>Radial</figcaption>
      </figure>
      <figure style={{ ['--i' as string]: 3 }}>
        <svg viewBox="0 0 60 60" aria-hidden="true">
          <path d="M22 30C34 30 32 14 46 14M22 30H46M22 30C34 30 32 46 46 46" />
          <rect x="6" y="24" width="18" height="12" rx="6" />
          <circle cx="48" cy="14" r="4" />
          <circle cx="48" cy="30" r="4" />
          <circle cx="48" cy="46" r="4" />
        </svg>
        <figcaption>Mind map</figcaption>
      </figure>
    </div>
  );
}

function LockArt() {
  return (
    <div className="art art-lock">
      <div className="shield">
        <span className="orbit" />
        <ShieldCheck size={64} strokeWidth={1.3} />
      </div>
      <div className="facts">
        <span>Argon2id</span>
        <span>XChaCha20-Poly1305</span>
        <span>This device only</span>
      </div>
    </div>
  );
}

const SLIDES: { hue: Hue; title: string; body: string; art: ReactNode }[] = [
  {
    hue: 'orange',
    title: 'Catch every thought',
    body: 'Press the capture shortcut, Ctrl Alt Space unless you change it, in any Windows app. The note lands in your inbox to file later.',
    art: <CaptureArt />,
  },
  {
    hue: 'blue',
    title: 'Write your way',
    body: 'Rich text with headings, lists and checklists, or the same note as plain Markdown. Switch whenever you like.',
    art: <WriteArt />,
  },
  {
    hue: 'violet',
    title: 'Link ideas together',
    body: 'Wrap a title in double square brackets to link two notes. Every note shows what it links to and what links back.',
    art: <LinkArt />,
  },
  {
    hue: 'cyan',
    title: 'See your universe',
    body: 'The Graph draws your links four ways: a turning galaxy, a flat network, rings around one note, or a mind map. Press Ctrl G.',
    art: <MapArt />,
  },
  {
    hue: 'green',
    title: 'Private by design',
    body: 'Everything is encrypted on this device with your password. There is no account, and nothing is sent anywhere.',
    art: <LockArt />,
  },
];

export function Tour() {
  const close = () => useStore.getState().setTourOpen(false);
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index];
  const last = index === SLIDES.length - 1;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowRight') setIndex((current) => Math.min(SLIDES.length - 1, current + 1));
      if (event.key === 'ArrowLeft') setIndex((current) => Math.max(0, current - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="overlay tour-overlay" role="dialog" aria-modal="true" aria-label="Welcome tour">
      <div className={`dialog tour ${hueClass(slide.hue)}`}>
        <div className="tour-art" key={`art-${index}`}>
          {slide.art}
        </div>
        <div className="tour-body" key={`body-${index}`}>
          <p className="tour-step num">
            {index + 1} of {SLIDES.length}
          </p>
          <h2>{slide.title}</h2>
          <p>{slide.body}</p>
        </div>
        <div className="tour-foot">
          <div className="tour-dots">
            {SLIDES.map((item, position) => (
              <button
                key={item.title}
                type="button"
                aria-label={`Slide ${position + 1}: ${item.title}`}
                aria-current={position === index ? 'step' : undefined}
                onClick={() => setIndex(position)}
              />
            ))}
          </div>
          {!last && (
            <button type="button" className="btn-text" onClick={close}>
              Skip
            </button>
          )}
          {index > 0 && (
            <button type="button" className="btn" onClick={() => setIndex(index - 1)}>
              <ArrowLeft size={16} strokeWidth={1.6} />
              Back
            </button>
          )}
          <button type="button" className="btn btn-primary" autoFocus onClick={() => (last ? close() : setIndex(index + 1))}>
            {last ? 'Start writing' : 'Next'}
            {!last && <ArrowRight size={16} strokeWidth={1.6} />}
          </button>
        </div>
      </div>
    </div>
  );
}
