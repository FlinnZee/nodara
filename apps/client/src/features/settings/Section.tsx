import type { ReactNode } from 'react';

export function Section({ title, about, children }: { title: string; about: ReactNode; children: ReactNode }) {
  return (
    <section className="setting">
      <div>
        <h2>{title}</h2>
        <p className="setting-about">{about}</p>
      </div>
      <div className="setting-body">{children}</div>
    </section>
  );
}
