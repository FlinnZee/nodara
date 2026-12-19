import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { liveNotes, useStore } from '../../app/store';
import { Mark } from '../../components/Mark';
import { backend } from '../../lib/backend';
import { noteToMarkdownFile, parseMarkdownFile, safeFileName, toMarkdown } from '../../lib/markdown';
import { displayTitle, plural } from '../../lib/text';
import type { Accent, Density, EditorWidth, Folder, SettingsTab, ShortcutStatus, Theme } from '../../lib/types';

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'capture', label: 'Quick capture' },
  { id: 'security', label: 'Security' },
  { id: 'data', label: 'Your data' },
  { id: 'about', label: 'About' },
];

const MIN_PASSWORD = 8;

interface SectionProps {
  title: string;
  description: ReactNode;
  children: ReactNode;
}

function Section({ title, description, children }: SectionProps) {
  return (
    <section className="setting">
      <div className="setting-label">
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <div className="setting-panel">{children}</div>
    </section>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange(value: T): void;
}

function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Swatch colours are fixed so each choice shows its own palette, whichever one is active. */
const ACCENTS: { id: Accent; label: string; from: string; to: string }[] = [
  { id: 'iris', label: 'Iris', from: '#6a5cf2', to: '#22b4e4' },
  { id: 'ocean', label: 'Ocean', from: '#2b78e4', to: '#1fc4b0' },
  { id: 'emerald', label: 'Emerald', from: '#12956b', to: '#8fc92c' },
  { id: 'sunset', label: 'Sunset', from: '#e2552a', to: '#f5ad24' },
  { id: 'rose', label: 'Rose', from: '#e23c80', to: '#8c6cf5' },
];

function Appearance() {
  const prefs = useStore((state) => state.prefs);
  const setPref = useStore((state) => state.setPref);
  return (
    <>
      <Section title="Theme" description="System follows Windows. The Nodara mark and every surface switch together.">
        <Choice<Theme>
          label="Theme"
          value={prefs.theme}
          onChange={(value) => setPref('theme', value)}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
      </Section>
      <Section title="Accent" description="The colour of buttons, links between notes, highlights and the Graph. It works in both themes.">
        <div className="swatches" role="group" aria-label="Accent colour">
          {ACCENTS.map((accent) => (
            <button
              key={accent.id}
              type="button"
              className="swatch"
              aria-pressed={prefs.accent === accent.id}
              onClick={() => setPref('accent', accent.id)}
            >
              <i style={{ ['--a' as string]: accent.from, ['--b' as string]: accent.to }} />
              {accent.label}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Density" description="Compact fits more notes and folders on screen.">
        <Choice<Density>
          label="Density"
          value={prefs.density}
          onChange={(value) => setPref('density', value)}
          options={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' },
          ]}
        />
      </Section>
      <Section title="Editor width" description="The widest line of text in a note. Narrow is easiest on long reads.">
        <Choice<EditorWidth>
          label="Editor width"
          value={prefs.editorWidth}
          onChange={(value) => setPref('editorWidth', value)}
          options={[
            { value: 'narrow', label: 'Narrow' },
            { value: 'medium', label: 'Medium' },
            { value: 'wide', label: 'Wide' },
          ]}
        />
      </Section>
    </>
  );
}

/** Turns a key press into a shortcut such as "Ctrl+Alt+Space", or null if it cannot be one. */
function acceleratorFrom(event: React.KeyboardEvent): string | null {
  const code = event.code;
  const key = /^Key[A-Z]$/.test(code)
    ? code.slice(3)
    : /^Digit\d$/.test(code)
      ? code.slice(5)
      : /^F\d{1,2}$/.test(code) || code === 'Space'
        ? code
        : null;
  // Shift alone would swallow ordinary typing in every other app.
  if (!key || !(event.ctrlKey || event.altKey)) return null;
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', key].filter(Boolean).join('+');
}

function Capture() {
  const [status, setStatus] = useState<ShortcutStatus | null>(null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void backend().captureShortcut().then(setStatus);
  }, []);

  const apply = async (accelerator: string) => {
    setRecording(false);
    setError('');
    try {
      setStatus(await backend().captureShortcutSet(accelerator));
    } catch (failure) {
      setError(String(failure));
      setStatus(await backend().captureShortcut());
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!recording) return;
    event.preventDefault();
    if (event.key === 'Escape') {
      setRecording(false);
      return;
    }
    const accelerator = acceleratorFrom(event);
    if (accelerator) void apply(accelerator);
  };

  const off = status?.accelerator === '';
  return (
    <Section
      title="Capture from anywhere"
      description="Press this shortcut in any Windows app while Nodara is running. Nodara comes forward with a capture sheet, and the note is saved to the inbox."
    >
      <div className="row">
        <button
          type="button"
          className={`shortcut-box${recording ? ' is-recording' : ''}`}
          aria-label="Quick capture shortcut"
          onClick={() => setRecording(true)}
          onBlur={() => setRecording(false)}
          onKeyDown={onKeyDown}
        >
          {recording ? 'Press a shortcut…' : off ? 'Off' : (status?.accelerator.replace(/\+/g, ' + ') ?? '')}
        </button>
        {status && !off && (
          <span className={`pill ${status.registered ? 'pill-positive' : 'pill-warning'}`}>
            {status.registered ? 'Active' : 'In use by another app'}
          </span>
        )}
      </div>
      <p className="hint">
        Click the box, then press a combination that includes Ctrl or Alt. Inside Nodara, Ctrl Shift N opens the same
        sheet.
      </p>
      {error && <p className="error">{error}</p>}
      <div className="button-row">
        {!off && (
          <button type="button" className="btn" onClick={() => void apply('')}>
            Turn off
          </button>
        )}
        <button type="button" className="btn" onClick={() => void apply('Ctrl+Alt+Space')}>
          Reset to Ctrl + Alt + Space
        </button>
      </div>
    </Section>
  );
}

function Security() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const ready = current.length > 0 && next.length >= MIN_PASSWORD && next === confirm;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await backend().vaultChangePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setMessage({ ok: true, text: 'Password changed. Your recovery key stays the same.' });
    } catch (failure) {
      setMessage({ ok: false, text: String(failure) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Section
        title="Vault"
        description="Every note, title, tag and folder name is encrypted before it is written to disk. Only timestamps and record ids are stored unencrypted."
      >
        <dl className="kv">
          <dt>Encryption</dt>
          <dd>XChaCha20-Poly1305</dd>
          <dt>Key derivation</dt>
          <dd>Argon2id, 64 MiB, 3 passes</dd>
          <dt>Stored</dt>
          <dd>On this device only</dd>
        </dl>
        <div className="row">
          <div>
            <strong>Lock the vault</strong>
            <span className="hint">Closes every note until the password is entered again.</span>
          </div>
          <button type="button" className="btn" onClick={() => void useStore.getState().lock()}>
            Lock now
          </button>
        </div>
      </Section>
      <Section
        title="Password"
        description="Changing the password re-wraps your vault key. Notes are not re-encrypted and the recovery key does not change."
      >
        <form className="field" style={{ gap: 16 }} onSubmit={(event) => void submit(event)}>
          <div className="field">
            <label htmlFor="current-password">Current password</label>
            <input id="current-password" className="input" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="next-password">New password</label>
            <input id="next-password" className="input" type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} />
            <p className="hint">At least {MIN_PASSWORD} characters.</p>
          </div>
          <div className="field">
            <label htmlFor="confirm-next-password">Confirm new password</label>
            <input id="confirm-next-password" className="input" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
            {confirm.length > 0 && next !== confirm && <p className="error">The passwords do not match.</p>}
          </div>
          {message && <p className={message.ok ? 'hint' : 'error'}>{message.text}</p>}
          <div className="button-row">
            <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
              {busy ? 'Changing…' : 'Change password'}
            </button>
          </div>
        </form>
      </Section>
      <Section
        title="Recovery key"
        description="The key you saved when you created the vault. It is the only way back in if the password is lost."
      >
        <p className="hint">
          Nodara keeps no readable copy, so the key cannot be shown again. On the unlock screen, choose “Use the
          recovery key” to set a new password with it.
        </p>
      </Section>
    </>
  );
}

function folderPath(folder: Folder | undefined, folders: Folder[]): string[] {
  if (!folder) return [];
  const parent = folders.find((item) => item.id === folder.parentId);
  return [...folderPath(parent, folders), safeFileName(folder.name)];
}

function exportStamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function Data() {
  const notes = useStore((state) => state.notes);
  const folders = useStore((state) => state.folders);
  const damaged = useStore((state) => state.damaged);
  const [busy, setBusy] = useState(false);
  const [exported, setExported] = useState('');
  const [error, setError] = useState('');
  const [report, setReport] = useState<{ imported: string[]; skipped: { name: string; reason: string }[] } | null>(null);

  const live = liveNotes(notes);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  };

  const exportAll = (format: 'markdown' | 'json') =>
    run(async () => {
      const directory = await backend().pickFolder();
      if (!directory) return;
      const root = `Nodara export ${exportStamp()}`;
      let files: { path: string; content: string }[];
      if (format === 'json') {
        const payload = {
          format: 'nodara-export',
          version: 1,
          exportedAt: new Date().toISOString(),
          folders: folders.map(({ id, name, parentId }) => ({ id, name, parentId })),
          notes: live.map(({ text: _text, deletedAt: _deletedAt, ...note }) => ({ ...note, markdown: toMarkdown(note.doc) })),
        };
        files = [{ path: `${root}/nodara-export.json`, content: JSON.stringify(payload, null, 2) }];
      } else {
        const used = new Set<string>();
        files = live.map((note) => {
          const folder = folders.find((item) => item.id === note.folderId);
          const parts = [root, ...folderPath(folder, folders)];
          const base = safeFileName(displayTitle(note));
          let name = base;
          for (let copy = 2; used.has([...parts, name].join('/').toLowerCase()); copy += 1) name = `${base} (${copy})`;
          used.add([...parts, name].join('/').toLowerCase());
          return { path: `${[...parts, name].join('/')}.md`, content: noteToMarkdownFile(note) };
        });
      }
      const written = await backend().exportWrite(directory, files);
      setExported(`${plural(written, 'file')} written to “${root}” in the folder you chose.`);
    });

  const importFiles = () =>
    run(async () => {
      const paths = await backend().pickImportFiles();
      if (!paths.length) return;
      const result = await backend().importRead(paths);
      const imported: string[] = [];
      for (const file of result.files) {
        const parsed = parseMarkdownFile(file.name, file.content);
        await useStore.getState().createNote({ title: parsed.title, doc: parsed.doc, tags: parsed.tags });
        imported.push(parsed.title);
      }
      setReport({ imported, skipped: result.skipped });
    });

  return (
    <>
      <Section
        title="Export"
        description="Take everything with you. Markdown keeps your folders as directories; JSON keeps every field. Notes in the trash are left out, and exported files are not encrypted."
      >
        <div className="row">
          <div>
            <strong>{plural(live.length, 'note')} ready to export</strong>
            <span className="hint">A new dated folder is created; nothing is overwritten.</span>
          </div>
        </div>
        <div className="button-row">
          <button type="button" className="btn" disabled={busy || live.length === 0} onClick={() => void exportAll('json')}>
            Export as JSON
          </button>
          <button type="button" className="btn" disabled={busy || live.length === 0} onClick={() => void exportAll('markdown')}>
            Export as Markdown
          </button>
        </div>
        {exported && <p className="hint">{exported}</p>}
      </Section>
      <Section
        title="Import"
        description="Bring in Markdown or plain-text files. Front matter titles and tags are kept, and [[links]] connect once both notes exist. Files up to 5 MB each."
      >
        <div className="button-row">
          <button type="button" className="btn" disabled={busy} onClick={() => void importFiles()}>
            Choose files to import
          </button>
        </div>
        {report && (
          <ul className="report">
            <li>
              <strong>{plural(report.imported.length, 'note')} imported.</strong>
            </li>
            {report.skipped.map((item) => (
              <li key={item.name}>
                Skipped {item.name}: {item.reason}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {error && <p className="error">{error}</p>}
      {damaged.length > 0 && (
        <p className="notice">
          {plural(damaged.length, 'record')} could not be decrypted and {damaged.length === 1 ? 'is' : 'are'} not
          shown. The encrypted data is still on disk and has not been changed.
        </p>
      )}
    </>
  );
}

const LICENSES: [string, string][] = [
  ['Tauri', 'MIT or Apache-2.0'],
  ['React', 'MIT'],
  ['Tiptap and ProseMirror', 'MIT'],
  ['CodeMirror', 'MIT'],
  ['Marked', 'MIT'],
  ['Zustand', 'MIT'],
  ['Lucide icons', 'ISC'],
  ['Geist and Geist Mono typefaces', 'SIL OFL 1.1'],
  ['SQLite', 'Public domain'],
  ['rusqlite', 'MIT'],
  ['RustCrypto: argon2, chacha20poly1305', 'MIT or Apache-2.0'],
];

function About() {
  return (
    <>
      <Section title="Nodara" description={`Version ${__APP_VERSION__} for Windows.`}>
        <div className="about">
          <Mark size={64} title="Nodara" />
          <p className="name">Nodara</p>
          <p>Your Ideas. Your Universe.</p>
          <p className="muted">
            Created and developed by <strong style={{ color: 'var(--text)' }}>TK NiRMAL</strong>.
          </p>
          <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => useStore.getState().setTourOpen(true)}>
            Replay the welcome tour
          </button>
        </div>
      </Section>
      <Section title="Open-source software" description="Nodara is built with these projects. Each keeps its own license.">
        <table className="licenses">
          <thead>
            <tr>
              <th>Project</th>
              <th>License</th>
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

export function Settings({ tab }: { tab: SettingsTab }) {
  const go = useStore((state) => state.go);
  const current = TABS.find((item) => item.id === tab) ?? TABS[0];
  return (
    <div className="canvas scroll">
      <div className="canvas-inner">
        <div className="title-row" style={{ marginBottom: 16 }}>
          <h1>Settings</h1>
        </div>
        <div className="tabs" role="tablist" aria-label="Settings areas">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={item.id === current.id}
              onClick={() => go({ kind: 'settings', tab: item.id })}
            >
              {item.label}
            </button>
          ))}
        </div>
        {current.id === 'appearance' && <Appearance />}
        {current.id === 'capture' && <Capture />}
        {current.id === 'security' && <Security />}
        {current.id === 'data' && <Data />}
        {current.id === 'about' && <About />}
      </div>
    </div>
  );
}
