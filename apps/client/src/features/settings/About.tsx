import { useStore } from '../../app/store';
import { Mark } from '../../components/Mark';
import { UpdateSettings } from '../updates/Updates';
import { Section } from './Section';

const LICENSES: [string, string][] = [
  ['Tauri', 'MIT or Apache-2.0'],
  ['React', 'MIT'],
  ['Tiptap and ProseMirror', 'MIT'],
  ['CodeMirror', 'MIT'],
  ['Marked', 'MIT'],
  ['Zustand', 'MIT'],
  ['Phosphor Icons', 'MIT'],
  ['Onest, Literata and Commit Mono', 'SIL OFL 1.1'],
  ['SQLite', 'Public domain'],
  ['rusqlite', 'MIT'],
  ['RustCrypto: argon2, chacha20poly1305', 'MIT or Apache-2.0'],
];

export function About() {
  return (
    <>
      <Section title="Nodara" about={`Version ${__APP_VERSION__} for Windows.`}>
        <div className="credit">
          <Mark size={92} title="Nodara" />
          <div>
            <strong>
              Your ideas.
              <br />
              Your universe.
            </strong>
            <p>Created and developed by TK NiRMAL</p>
          </div>
        </div>
        <button type="button" className="btn" onClick={() => useStore.getState().setTourOpen(true)}>
          Take the tour again
        </button>
      </Section>
      <UpdateSettings />
      <Section title="Built with" about="Open-source projects, each under its own licence.">
        <table className="licenses">
          <thead>
            <tr>
              <th>Project</th>
              <th>Licence</th>
            </tr>
          </thead>
          <tbody>
            {LICENSES.map(([name, license]) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{license}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </>
  );
}
