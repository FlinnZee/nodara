import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { addItem, duplicateItem, moveItem, placeFor, purgeItems, restoreItem, setAside, trashItem, updateItem, type BookData } from '../../app/books';
import { report, useStore } from '../../app/store';
import { Icon } from '../../components/Icon';
import { Pop } from '../../components/Pop';
import { backend } from '../../lib/backend';
import { BACK_ROLES, FRONT_ROLES, KINDS, ROLE_LABEL, SECTIONS, type ItemKind, type PageRole, type Section } from '../../lib/book/model';
import { wordsBelow } from '../../lib/book/progress';
import { linesOf, stepFrom, within, type Line, type Place, type Step } from '../../lib/book/tree';
import { hueClass } from '../../lib/colour';
import { formatCount, plural } from '../../lib/text';
import { nameOf, namesOf, SECTION_LABEL, STATUS } from './labels';

const STEPS: Record<string, Step> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'out', ArrowRight: 'in' };

/** Folded lines and sections, remembered while the app is open. */
const folded = new Set<string>();

type Half = 'before' | 'inside' | 'after';

export function Binder({ data, selectedId, onSelect }: { data: BookData; selectedId: string | null; onSelect(id: string): void }) {
  const { book, items, deleted } = data;
  const [, redraw] = useState(0);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [target, setTarget] = useState<{ id: string; half: Half } | null>(null);
  const tree = useRef<HTMLDivElement>(null);
  const { names, numbers } = useMemo(() => namesOf(data), [data]);
  const words = KINDS[book.kind].words;

  const fold = (key: string, closed: boolean) => {
    if (closed) folded.add(key);
    else folded.delete(key);
    redraw((count) => count + 1);
  };
  const isOpen = (section: Section) => !folded.has(`${book.id} ${section}`);

  /** The lines on screen: nothing under a folded one. */
  const visible = (section: Section): Line[] => {
    const hidden = new Set<string>();
    return linesOf(section, book.tree[section]).filter((line) => {
      if (line.parentId && (hidden.has(line.parentId) || folded.has(line.parentId))) {
        hidden.add(line.id);
        return false;
      }
      return items[line.id] !== undefined;
    });
  };
  const shown = SECTIONS.flatMap((section) => (isOpen(section) ? visible(section) : []));
  /** The one line Tab reaches; the arrow keys go on from there. */
  const reach = shown.some((line) => line.id === selectedId) ? selectedId : shown[0]?.id;

  const focusLine = (id: string) => requestAnimationFrame(() => tree.current?.querySelector<HTMLElement>(`[data-line="${id}"]`)?.focus());

  const add = async (kind: ItemKind, near: string | null, role?: PageRole, inside?: Place) => {
    const id = await addItem(book.id, kind, inside ?? placeFor(book, items, kind, near, role), { role });
    if (inside?.parentId) fold(inside.parentId, false);
    onSelect(id);
  };

  const step = (id: string, way: Step) => {
    const place = stepFrom(book.tree, id, way);
    if (!place) return;
    if (way === 'in' && place.parentId) fold(place.parentId, false);
    moveItem(book.id, id, place);
    focusLine(id);
  };

  const onKeyDown = (event: KeyboardEvent, line: Line) => {
    if (event.target !== event.currentTarget) return;
    const at = shown.findIndex((other) => other.id === line.id);
    const go = (id: string | undefined | null) => id && focusLine(id);
    if (event.altKey && STEPS[event.key]) step(line.id, STEPS[event.key]);
    else if (event.altKey || event.ctrlKey) return;
    else if (event.key === 'ArrowDown') go(shown[at + 1]?.id);
    else if (event.key === 'ArrowUp') go(shown[at - 1]?.id);
    else if (event.key === 'ArrowRight' && line.children.length) {
      if (folded.has(line.id)) fold(line.id, false);
      else go(shown[at + 1]?.id);
    } else if (event.key === 'ArrowLeft') {
      if (line.children.length && !folded.has(line.id)) fold(line.id, true);
      else go(line.parentId);
    } else if (event.key === 'Enter' || event.key === ' ') onSelect(line.id);
    else if (event.key === 'F2') setRenaming(line.id);
    else if (event.key === 'Delete') report(trashItem(book.id, line.id));
    else return;
    event.preventDefault();
  };

  const onDragOver = (event: DragEvent, line: Line) => {
    if (!dragged || within({ id: dragged, children: lineChildren(dragged) }).includes(line.id)) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    const part = (event.clientY - box.top) / box.height;
    const half: Half = part < 0.28 ? 'before' : part > 0.72 ? 'after' : 'inside';
    if (target?.id !== line.id || target.half !== half) setTarget({ id: line.id, half });
  };
  const lineChildren = (id: string) => SECTIONS.flatMap((section) => linesOf(section, book.tree[section])).find((line) => line.id === id)?.children ?? [];

  const drop = (line: Line) => {
    if (dragged && target) {
      const { section, parentId, index, id } = line;
      const place: Place = target.half === 'inside' ? { section, parentId: id, index: line.children.length } : { section, parentId, index: index + (target.half === 'after' ? 1 : 0) };
      if (target.half === 'inside') fold(id, false);
      moveItem(book.id, dragged, place);
    }
    setDragged(null);
    setTarget(null);
  };
  const dropOnSection = (section: Section) => {
    if (dragged) moveItem(book.id, dragged, { section, parentId: null, index: book.tree[section].length });
    setDragged(null);
    setTarget(null);
  };

  const menuFor = (line: Line) => {
    const item = items[line.id];
    const inside: ItemKind | null = item.book.kind === 'part' ? 'chapter' : item.book.kind === 'chapter' ? 'scene' : null;
    return (close: () => void) => {
      const act = (action: () => void) => () => {
        close();
        action();
      };
      return (
        <div className="menu">
          {inside && (
            <button type="button" onClick={act(() => report(add(inside, line.id, undefined, { section: line.section, parentId: line.id, index: line.children.length })))}>
              Add a {words[inside as 'chapter' | 'scene'].toLowerCase()} inside
            </button>
          )}
          <button type="button" onClick={act(() => setRenaming(line.id))}>
            Rename
          </button>
          <button type="button" onClick={act(() => report(duplicateItem(book.id, line.id).then(onSelect)))}>
            Duplicate
          </button>
          {(['up', 'down'] as const).map(
            (way) =>
              stepFrom(book.tree, line.id, way) && (
                <button key={way} type="button" onClick={act(() => step(line.id, way))}>
                  Move {way}
                </button>
              ),
          )}
          <button type="button" onClick={act(() => updateItem(line.id, { leftOut: !item.book.leftOut }))}>
            {item.book.leftOut ? 'Print it in the book' : 'Leave out of the finished book'}
          </button>
          <button type="button" onClick={act(() => setAside(book.id, line.id, line.section !== 'aside'))}>
            {line.section === 'aside' ? 'Put back in the book' : 'Set aside'}
          </button>
          <button type="button" className="is-danger" onClick={act(() => report(trashItem(book.id, line.id)))}>
            Delete
          </button>
        </div>
      );
    };
  };

  const row = (line: Line): ReactNode => {
    const item = items[line.id];
    const open = !folded.has(line.id);
    const count = wordsBelow(within({ id: line.id, children: line.children }), items);
    const rename = (value: string) => {
      setRenaming(null);
      useStore.getState().updateNote(line.id, { title: value.trim() }, true, false);
      focusLine(line.id);
    };
    const drops = target?.id === line.id ? ` is-${target.half}` : '';
    return (
      <div
        key={line.id}
        data-line={line.id}
        role="treeitem"
        aria-level={line.depth + 1}
        aria-expanded={line.children.length ? open : undefined}
        aria-selected={line.id === selectedId}
        tabIndex={line.id === reach ? 0 : -1}
        className={`line is-${item.book.kind}${item.book.leftOut ? ' is-out' : ''}${dragged === line.id ? ' is-dragged' : ''}${drops}`}
        style={{ ['--depth' as string]: line.depth }}
        draggable={renaming !== line.id}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', names[line.id]);
          setDragged(line.id);
        }}
        onDragEnd={() => {
          setDragged(null);
          setTarget(null);
        }}
        onDragOver={(event) => onDragOver(event, line)}
        onDrop={(event) => {
          event.preventDefault();
          drop(line);
        }}
        onKeyDown={(event) => onKeyDown(event, line)}
        onClick={() => onSelect(line.id)}
        onDoubleClick={() => setRenaming(line.id)}
      >
        <button
          type="button"
          className="line-fold"
          tabIndex={-1}
          aria-hidden={line.children.length === 0}
          aria-label={open ? 'Fold' : 'Unfold'}
          onClick={(event) => {
            event.stopPropagation();
            fold(line.id, open);
          }}
        >
          {line.children.length > 0 && <Icon name={open ? 'down' : 'right'} size={12} />}
        </button>
        {['chapter', 'scene'].includes(item.book.kind) && line.section === 'manuscript' && (
          <i className={`dot ${hueClass(STATUS[item.book.status].hue)}`} title={STATUS[item.book.status].label} />
        )}
        {renaming === line.id ? (
          <input
            className="line-input"
            aria-label="Name"
            defaultValue={item.title}
            autoFocus
            onClick={(event) => event.stopPropagation()}
            onFocus={(event) => event.target.select()}
            onBlur={(event) => rename(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                event.preventDefault();
                event.currentTarget.value = item.title;
                event.currentTarget.blur();
              }
            }}
          />
        ) : (
          <span className={`line-name${item.title.trim() ? '' : ' is-unnamed'}`}>
            {numbers[line.id] && item.title.trim() ? <b>{numbers[line.id]}</b> : null}
            {names[line.id]}
          </span>
        )}
        {count > 0 && <span className="line-count">{formatCount(count)}</span>}
        <span onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
          <Pop label={`Options for ${names[line.id]}`} className="line-more" trigger={<Icon name="more" size={17} />}>
            {menuFor(line)}
          </Pop>
        </span>
      </div>
    );
  };

  const taken = new Set(Object.values(items).map((item) => item.book.role));
  const pageChoices = (roles: PageRole[], close: () => void) =>
    roles
      .filter((role) => ['other', 'appendix'].includes(role) || !taken.has(role))
      .map((role) => (
        <button
          key={role}
          type="button"
          onClick={() => {
            close();
            report(add('page', null, role, role === 'other' ? { section: roles === BACK_ROLES ? 'back' : 'front', parentId: null, index: book.tree[roles === BACK_ROLES ? 'back' : 'front'].length } : undefined));
          }}
        >
          {role === 'other' ? 'Another page' : ROLE_LABEL[role]}
        </button>
      ));
  const itemChoices = (kinds: ItemKind[], close: () => void) =>
    kinds.map((kind) => (
      <button
        key={kind}
        type="button"
        onClick={() => {
          close();
          report(add(kind, selectedId));
        }}
      >
        {kind === 'note' ? 'Research note' : words[kind as 'part' | 'chapter' | 'scene']}
      </button>
    ));
  const adders: Partial<Record<Section, (close: () => void) => ReactNode>> = {
    front: (close) => pageChoices(FRONT_ROLES, close),
    manuscript: (close) => itemChoices(['chapter', 'scene', 'part'], close),
    back: (close) => pageChoices(BACK_ROLES, close),
    research: (close) => itemChoices(['note'], close),
  };

  const purge = async (ids: string[], what: string) => {
    const sure = await backend().confirm(`Delete ${what} forever? This cannot be undone.`, 'Delete forever');
    if (sure) await purgeItems(ids);
  };

  return (
    <aside className="binder scroll" aria-label="Binder">
      <div role="tree" aria-label="Everything in this book" ref={tree}>
        {SECTIONS.map((section) => {
          const lines = visible(section);
          const key = `${book.id} ${section}`;
          if (section === 'aside' && lines.length === 0) return null;
          return (
            <div key={section} role="group" aria-label={SECTION_LABEL[section]} className="binder-section">
              <div
                className="binder-head"
                onDragOver={(event) => dragged && event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  dropOnSection(section);
                }}
              >
                <button type="button" aria-expanded={isOpen(section)} onClick={() => fold(key, isOpen(section))}>
                  {SECTION_LABEL[section]}
                  <Icon name={isOpen(section) ? 'down' : 'right'} size={12} />
                </button>
                {adders[section] && (
                  <Pop label={`Add to ${SECTION_LABEL[section].toLowerCase()}`} className="line-more is-shown" trigger={<Icon name="plus" size={16} />} align="end">
                    {(close) => <div className="menu">{adders[section]!(close)}</div>}
                  </Pop>
                )}
              </div>
              {isOpen(section) && lines.map(row)}
              {isOpen(section) && lines.length === 0 && section === 'manuscript' && (
                <p className="binder-empty">
                  Nothing here yet.{' '}
                  <button type="button" className="text-btn" onClick={() => report(add('chapter', null))}>
                    Add a {words.chapter.toLowerCase()}
                  </button>
                </p>
              )}
            </div>
          );
        })}
      </div>
      {deleted.length > 0 && (
        <div className="binder-section">
          <div className="binder-head">
            <button type="button" aria-expanded={folded.has(`${book.id} deleted`)} onClick={() => fold(`${book.id} deleted`, !folded.has(`${book.id} deleted`))}>
              Deleted
              <Icon name={folded.has(`${book.id} deleted`) ? 'down' : 'right'} size={12} />
            </button>
            <button type="button" className="text-btn" onClick={() => report(purge(deleted.map((item) => item.id), plural(deleted.length, 'deleted item')))}>
              Empty
            </button>
          </div>
          {folded.has(`${book.id} deleted`) &&
            deleted.map((item) => (
              <div key={item.id} className="line is-gone">
                <span className="line-name">{nameOf(item, data)}</span>
                <button type="button" className="text-btn" onClick={() => report(restoreItem(item))}>
                  Restore
                </button>
              </div>
            ))}
        </div>
      )}
    </aside>
  );
}
