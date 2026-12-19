import { ShieldCheck, UserX, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { Mark } from '../../components/Mark';

const POINT = { size: 16, strokeWidth: 1.6 } as const;

interface GateFrameProps {
  children: ReactNode;
  /** Changing this replays the card's entrance, so each step arrives rather than swaps. */
  step?: string;
}

/** The two-column frame shared by vault setup and unlock. */
export function GateFrame({ children, step }: GateFrameProps) {
  return (
    <div className="gate">
      <section className="gate-brand">
        <span className="gate-sky" aria-hidden="true" />
        <span className="gate-blob is-one" aria-hidden="true" />
        <span className="gate-blob is-two" aria-hidden="true" />
        <div className="lockup">
          <span className="brand-tile">
            <Mark size={24} />
          </span>
          Nodara
        </div>
        <Mark size={340} className="big-mark" title="Nodara" alive />
        <div className="gate-pitch">
          <p className="tagline">
            Your Ideas. <span>Your Universe.</span>
          </p>
          <p>A private, offline-first workspace for notes and connected ideas.</p>
          <ul className="gate-points">
            <li>
              <ShieldCheck {...POINT} />
              Encrypted on this device
            </li>
            <li>
              <WifiOff {...POINT} />
              Works offline
            </li>
            <li>
              <UserX {...POINT} />
              No account needed
            </li>
          </ul>
        </div>
      </section>
      <section className="gate-form">
        <div className="gate-card enter" key={step}>
          {children}
        </div>
      </section>
    </div>
  );
}
