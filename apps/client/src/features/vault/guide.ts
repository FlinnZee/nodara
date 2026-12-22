import { spaced } from '../../lib/shortcut';

/**
 * The notes a new vault opens with: a short guide that doubles as a first map of links.
 * `keys` open quick capture from any app; null while none do.
 */
export const guide = (keys: string | null): { title: string; body: string }[] => [
  {
    title: 'Keep it safe',
    body: `Every note, image and earlier version is encrypted on this computer. Your password opens the vault, and so does the recovery key. Nobody can reset either one, so keep the key away from this computer.

Settings, then Your data, writes the whole vault to one encrypted backup file. Put a copy on another disk now and then.

Nodara also keeps earlier versions of a note while you write. The clock above a note compares them with what it says now and brings one back. Go back to [[Start here]].`,
  },
  {
    title: 'Catch a thought',
    body: `Press ${keys ? `${spaced(keys)} in any Windows app` : 'Ctrl Shift N'}, type, and save. The thought waits in the inbox until you give it a folder.

Captured something with a deadline? Turn it into a checklist item, as in [[Tasks and dates]].`,
  },
  {
    title: 'Tasks and dates',
    body: `A checklist item in any note shows up in Tasks. Type \`/due\` at the end of it to pick a day, and it appears in the calendar too.

Daily notes are one note for each day. A task you add from the Tasks page goes into today's. See also [[Catch a thought]] and [[Find anything]].`,
  },
  {
    title: 'Find anything',
    body: `Ctrl K searches every note. Narrow it with \`tag:trip\`, \`folder:guide\`, \`is:favorite\` or \`modified:7d\`.

Start with \`>\` to run a command instead: change the colour theme, switch the map, lock the vault.`,
  },
  {
    title: 'See the graph',
    body: `Ctrl 5 draws your notes and their links in six ways: a galaxy you can turn, a network, clusters, rings, a mind map and a timeline.

The map is only as good as the links in it, so [[Link your notes]] as you write.`,
  },
  {
    title: 'Link your notes',
    body: `Type two square brackets and pick a note. A title that does not exist yet becomes a new note when you open the link.

- Rest the pointer on a link to read the note behind it.
- Ctrl click opens it, and Ctrl Shift click opens it beside this one.
- The panel on the right lists what links here.

Linked notes gather in [[See the graph]] and turn up faster when you [[Find anything]].`,
  },
  {
    title: 'Start here',
    body: `These seven notes are a short guide. Read what you need, then move them to the trash.

- [ ] Type \`/\` on an empty line to add a heading, table, image or checklist
- [ ] [[Link your notes]] with two square brackets
- [ ] Look at them in [[See the graph]]
- [ ] [[Catch a thought]] from another app
- [ ] Give a task a day in [[Tasks and dates]]
- [ ] Learn how to [[Keep it safe]]`,
  },
];
