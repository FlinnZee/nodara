import type { ReactNode } from 'react';
import { useStore } from '../../app/store';
import { Segmented } from '../../components/Segmented';
import type { SettingsTab } from '../../lib/types';
import { About } from './About';
import { Appearance } from './Appearance';
import { Capture } from './Capture';
import { Data } from './Data';
import { Security } from './Security';
import { Section } from './Section';

const TABS: { value: SettingsTab; label: string }[] = [
  { value: 'appearance', label: 'Appearance' },
  { value: 'capture', label: 'Quick capture' },
  { value: 'security', label: 'Security' },
  { value: 'data', label: 'Your data' },
  { value: 'keys', label: 'Shortcuts' },
  { value: 'about', label: 'About' },
];

const KEYS: { title: string; about: string; keys: [string, string][] }[] = [
  {
    title: 'Anywhere in Nodara',
    about: 'These work on every page, once any open window such as search is closed.',
    keys: [
      ['Ctrl K', 'Search notes and run commands'],
      ['Ctrl N', 'New note'],
      ['Ctrl Shift N', 'Quick capture'],
      ['Ctrl 1 to Ctrl 5', 'Home, Notes, Tasks, Calendar, Graph'],
      ['Ctrl ,', 'Settings'],
      ['Ctrl Shift L', 'Lock the vault'],
    ],
  },
  {
    title: 'In a note',
    about: 'Markdown works as you type, too: # for a heading, - for a list, [ ] for a checklist.',
    keys: [
      ['/', 'Add a heading, list, table, image or due date'],
      ['[[', 'Link another note'],
      ['Ctrl click', 'Open the link under the pointer'],
      ['Ctrl Shift click', 'Open it beside this note'],
      ['Ctrl B, Ctrl I', 'Bold, italic'],
      ['Ctrl Z, Ctrl Y', 'Undo, redo'],
      ['Ctrl .', 'Focus on this note'],
    ],
  },
  {
    title: 'In the graph',
    about: 'Click the map first, or reach it with Tab.',
    keys: [
      ['Arrow keys', 'Go from note to note'],
      ['Enter', 'Open the chosen note'],
      ['Esc', 'Let go of it'],
      ['+, - and 0', 'Zoom in, zoom out, fit the map to the window'],
      ['Double click', 'Open a note, or fit the map to the window'],
    ],
  },
];

export function Settings({ tab }: { tab: SettingsTab }) {
  const go = useStore((state) => state.go);
  const panels: Record<SettingsTab, ReactNode> = {
    appearance: <Appearance />,
    capture: <Capture />,
    security: <Security />,
    data: <Data />,
    about: <About />,
    keys: KEYS.map(({ title, about, keys }) => (
      <Section key={title} title={title} about={about}>
        <dl className="keys">
          {keys.map(([key, action]) => (
            <div key={key}>
              <dt>
                <kbd>{key}</kbd>
              </dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
      </Section>
    )),
  };
  return (
    <div className="page settings scroll">
      <div className="page-column">
        <h1>Settings</h1>
        <Segmented label="Settings areas" className="is-large" value={tab} options={TABS} onChange={(next) => go({ kind: 'settings', tab: next })} />
        {panels[tab]}
      </div>
    </div>
  );
}
