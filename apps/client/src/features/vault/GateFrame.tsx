import type { ReactNode } from 'react';
import { Titlebar } from '../../app/Titlebar';
import { Mark } from '../../components/Mark';

interface GateFrameProps {
  children: ReactNode;
  /** Changing this replays the form's entrance, so each step arrives rather than swaps. */
  step: string;
  /** How much of the mark is drawn, from 0 to MARK_PARTS. */
  parts?: number;
  /** What the mark is doing about the last thing that was tried. */
  mood?: 'busy' | 'wrong';
}

/** The two halves shared by vault setup and unlock: the mark on the frame's colour, and the form. */
export function GateFrame({ children, step, parts, mood }: GateFrameProps) {
  return (
    <div className="gate">
      <Titlebar bare />
      <section className={`gate-brand${mood ? ` is-${mood}` : ''}`}>
        <div className="gate-mark">
          {parts !== undefined && <Mark size={380} className="is-outline" />}
          <Mark size={380} parts={parts} title="Nodara" />
        </div>
        <div>
          <h2>
            Your ideas.
            <br />
            Your universe.
          </h2>
          <p>Notes and the links between them, encrypted on this computer. No account, no internet needed.</p>
        </div>
      </section>
      <div className="gate-page scroll">
        <main className="gate-form" key={step}>
          {children}
        </main>
      </div>
    </div>
  );
}
