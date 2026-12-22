import { useEffect, useMemo, useState } from 'react';
import { GRAPH_LABEL } from '../../app/commands';
import { useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Mark, MARK_PARTS } from '../../components/Mark';
import { HUES, type Hue } from '../../lib/colour';
import { useReturnFocus } from '../../lib/focus';
import { captureKeys, spaced } from '../../lib/shortcut';
import { Cover } from '../books/Cover';
import type { GraphNode } from '../graph/data';
import { GraphCanvas } from '../graph/GraphCanvas';
import type { SceneMode } from '../graph/scene';

const DAY = 86_400_000;
const VIEWS: SceneMode[] = ['galaxy', 'network', 'clusters', 'timeline'];
const VIEW_MS = 3400;

/** A small made-up map, so the tour looks the same in an empty vault. */
const PAIRS: [number, number][] = [
  [0, 1], [0, 2], [0, 3], [0, 4], [1, 5], [1, 6], [2, 7], [2, 8], [2, 9], [3, 10], [4, 11], [4, 12],
  [7, 13], [10, 14], [11, 15], [5, 16], [8, 17], [12, 18], [6, 7], [14, 15],
];
const NODES: GraphNode[] = Array.from({ length: 19 }, (_, index) => ({
  id: `t${index}`,
  title: '',
  hue: HUES[index % 4],
  group: ['Trips', 'Work', 'Reading', 'Home'][index % 4],
  degree: PAIRS.filter((pair) => pair.includes(index)).length,
  at: Date.UTC(2026, 0, 5 + ((index * 3) % 5)) + DAY / 2,
}));

/** Quick capture while Nodara itself is in front. */
const KEYS_INSIDE = 'Ctrl+Shift+N';

const COVERS: { title: string; author: string; hue: Hue }[] = [
  { title: 'The Ninth Crossing', author: 'A novel', hue: 'teal' },
  { title: 'Salt, Law and Trade', author: 'A thesis', hue: 'blue' },
  { title: 'What the River Kept', author: 'Poems', hue: 'orange' },
];

const STEPS: { title: string; body: string | ((keys: string | null) => string) }[] = [
  {
    title: 'Catch every thought',
    body: (keys: string | null) =>
      keys
        ? `Press ${spaced(keys)} in any Windows app and type. The note lands in your inbox, ready to file when you have a minute.`
        : `Press ${spaced(KEYS_INSIDE)} in Nodara and type. The note lands in your inbox. To do this from any Windows app, choose the keys in Settings.`,
  },
  {
    title: 'Link ideas together',
    body: 'Type two square brackets to link another note. Each note shows what it links to and what links back to it.',
  },
  {
    title: 'See your universe',
    body: 'The graph draws your links six ways: a turning galaxy, a network, clusters, rings, a mind map and a timeline.',
  },
  {
    title: 'Get things done',
    body: 'Any checklist item in any note shows up in Tasks. Give it a day with /due and it takes its place in the calendar.',
  },
  {
    title: 'Write a whole book',
    body: 'Books keeps chapters, people, sources and a timeline together, then turns them into a printed book, an e-book or a Word file.',
  },
  {
    title: 'Private by design',
    body: 'Notes, images and earlier versions are encrypted on this computer with your password. A backup is one encrypted file.',
  },
];

function MapScene() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTurn((current) => current + 1), VIEW_MS);
    return () => clearInterval(timer);
  }, []);
  const mode = VIEWS[turn % VIEWS.length];
  return (
    <>
      <div className="tour-map">
        <GraphCanvas nodes={NODES} edges={PAIRS} mode={mode} interactive={false} labels={false} label="An example map changing from one view to the next" />
      </div>
      <p>{GRAPH_LABEL[mode]}</p>
    </>
  );
}

function Scene({ step, keys }: { step: number; keys: string | null }) {
  if (step === 0) {
    return (
      <div className="tour-scene">
        <div className="tour-press">
          {(keys ?? KEYS_INSIDE).split('+').map((key) => (
            <kbd key={key}>{key}</kbd>
          ))}
        </div>
        <div className="tour-piece" style={{ ['--i' as string]: 1 }}>
          <p className="prose-line">Ask Mira about the ferry times before Friday</p>
        </div>
        <div className="tour-piece tour-tray" style={{ ['--i' as string]: 3 }}>
          <Icon name="inbox" filled />
          Inbox
          <span className="nav-count">1</span>
        </div>
      </div>
    );
  }
  if (step === 1) {
    return (
      <div className="tour-scene">
        <div className="tour-piece">
          <p className="prose-line">
            The crossing takes nine hours. Pack light, see <u>[[Packing list]]</u>, and book the cabin from <u>[[Ferry times]]</u>.
          </p>
        </div>
        <div className="tour-piece" style={{ ['--i' as string]: 2 }}>
          <strong>Packing list</strong>
          <p className="quiet">Linked from Two weeks north</p>
        </div>
        <div className="tour-piece" style={{ ['--i' as string]: 3 }}>
          <strong>Ferry times</strong>
          <p className="quiet">Linked from Two weeks north</p>
        </div>
      </div>
    );
  }
  if (step === 2) return <MapScene />;
  if (step === 3) {
    return (
      <div className="tour-scene">
        {[
          ['Book the cabin', 'Today'],
          ['Renew the passport', 'Tomorrow'],
          ['Return the library books', 'In a week'],
        ].map(([task, day], index) => (
          <div key={task} className="tour-piece tour-tray" style={{ ['--i' as string]: index }}>
            <input type="checkbox" className="tick" tabIndex={-1} aria-label={task} defaultChecked={index === 0} />
            {task}
            <span className="spacer" />
            <span className="task-due">{day}</span>
          </div>
        ))}
      </div>
    );
  }
  if (step === 4) {
    return (
      <div className="tour-scene tour-covers">
        {COVERS.map((cover, index) => (
          <div key={cover.title} style={{ ['--i' as string]: index }}>
            <Cover book={{ subtitle: '', cover: null, ...cover }} />
          </div>
        ))}
      </div>
    );
  }
  return <LockScene />;
}

/** The mark draws itself from the centre outward. */
function LockScene() {
  const [parts, setParts] = useState(1);
  useEffect(() => {
    if (parts >= MARK_PARTS) return;
    const timer = setTimeout(() => setParts(parts + 1), 90);
    return () => clearTimeout(timer);
  }, [parts]);
  return (
    <div className="tour-scene">
      <Mark size={230} parts={parts} />
      <div className="tour-facts">
        <span>Encrypted with XChaCha20-Poly1305</span>
        <span>Your password becomes the key with Argon2id</span>
      </div>
    </div>
  );
}

export function Tour() {
  const [step, setStep] = useState(0);
  useReturnFocus();
  const close = () => useStore.getState().setTourOpen(false);
  const last = step === STEPS.length - 1;
  // Which keys work depends on what other apps have taken, so the tour asks before it names any.
  const [keys, setKeys] = useState<string | null>();
  useEffect(() => void captureKeys().then(setKeys), []);
  const scene = useMemo(() => keys !== undefined && <Scene key={step} step={step} keys={keys} />, [step, keys]);
  const { title, body } = STEPS[step];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      else if (event.key === 'ArrowRight') setStep((current) => Math.min(current + 1, STEPS.length - 1));
      else if (event.key === 'ArrowLeft') setStep((current) => Math.max(current - 1, 0));
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="Welcome tour">
      <div className="tour-card">
        <div className="tour-art" aria-hidden="true">
          {scene}
        </div>
        <div className="tour-text">
          <div className="tour-dots" role="group" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((item, index) => (
              <button key={item.title} type="button" aria-label={item.title} aria-current={index === step ? 'step' : undefined} onClick={() => setStep(index)} />
            ))}
          </div>
          <div aria-live="polite">
            <div key={step} className="tour-step">
              <h1>{title}</h1>
              {keys !== undefined && <p className="lead">{typeof body === 'string' ? body : body(keys)}</p>}
            </div>
          </div>
          <div className="tour-foot">
            {step > 0 && (
              <button type="button" className="btn is-large" onClick={() => setStep(step - 1)}>
                Back
              </button>
            )}
            <button type="button" className="btn btn-primary is-large" autoFocus onClick={() => (last ? close() : setStep(step + 1))}>
              {last ? 'Start writing' : 'Next'}
            </button>
            {!last && (
              <button type="button" className="text-btn" onClick={close}>
                Skip
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
