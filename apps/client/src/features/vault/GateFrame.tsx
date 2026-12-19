import type { ReactNode } from 'react';
import { Mark } from '../../components/Mark';

/** The two-column frame shared by vault setup and unlock. */
export function GateFrame({ children }: { children: ReactNode }) {
  return (
    <div className="gate">
      <section className="gate-brand">
        <div className="lockup">
          <Mark size={30} />
          Nodara
        </div>
        <Mark size={360} className="big-mark" title="Nodara" />
        <div>
          <p className="tagline">Your Ideas. Your Universe.</p>
          <p>A private, offline-first workspace for notes and connected ideas.</p>
        </div>
      </section>
      <section className="gate-form">
        <div className="gate-card">{children}</div>
      </section>
    </div>
  );
}
