import { describe, expect, it } from 'vitest';
import { docFromText } from '../text';
import { itemInfo, toBook, toEntry, type BookItem, type Tree } from './model';
import { netWords, progressOf, recordWriting } from './progress';
import { allLines, holders, insertBranch, moveBranch, reconcile, removeBranch, stepFrom } from './tree';

const leaf = (id: string) => ({ id, children: [] });
const tree: Tree = {
  front: [leaf('title')],
  manuscript: [{ id: 'p1', children: [{ id: 'c1', children: [leaf('s1'), leaf('s2')] }, leaf('c2')] }, { id: 'p2', children: [leaf('c3')] }],
  back: [],
  research: [leaf('r1')],
  aside: [],
};
const order = (value: Tree) => allLines(value).map((line) => `${'-'.repeat(line.depth)}${line.id}`);
const ids = (value: Tree) => allLines(value).map((line) => line.id).sort();
const item = (id: string, text = '', createdAt = 1): BookItem => ({
  id, title: id, doc: docFromText(text), text, tags: [], folderId: null, favorite: false, inbox: false,
  revision: 1, createdAt, updatedAt: 1, deletedAt: null, book: itemInfo('b', 'scene'),
});

describe('the binder', () => {
  it('moves an item with everything below it and loses nothing', () => {
    const moved = moveBranch(tree, 'c1', { section: 'manuscript', parentId: 'p2', index: 0 });
    expect(order(moved)).toEqual(['title', 'p1', '-c2', 'p2', '-c1', '--s1', '--s2', '-c3', 'r1']);
    expect(ids(moved)).toEqual(ids(tree));
  });

  it('counts places as they are on screen when moving down among siblings', () => {
    const moved = moveBranch(tree, 's1', { section: 'manuscript', parentId: 'c1', index: 2 });
    expect(order(moved)).toEqual(['title', 'p1', '-c1', '--s2', '--s1', '-c2', 'p2', '-c3', 'r1']);
  });

  it('refuses to put an item inside itself', () => {
    expect(moveBranch(tree, 'p1', { section: 'manuscript', parentId: 's1', index: 0 })).toBe(tree);
    expect(moveBranch(tree, 'p1', { section: 'manuscript', parentId: 'p1', index: 0 })).toBe(tree);
  });

  it('steps up, down, in and out', () => {
    const step = (id: string, way: 'up' | 'down' | 'in' | 'out') => {
      const place = stepFrom(tree, id, way);
      return place && order(moveBranch(tree, id, place));
    };
    expect(step('p1', 'up')).toBeNull();
    expect(step('p1', 'down')).toEqual(['title', 'p2', '-c3', 'p1', '-c1', '--s1', '--s2', '-c2', 'r1']);
    expect(step('c2', 'in')).toEqual(['title', 'p1', '-c1', '--s1', '--s2', '--c2', 'p2', '-c3', 'r1']);
    expect(step('s1', 'out')).toEqual(['title', 'p1', '-c1', '--s2', '-s1', '-c2', 'p2', '-c3', 'r1']);
    expect(step('c1', 'in')).toBeNull();
  });

  it('removes and puts back a branch in the same place', () => {
    const { tree: rest, branch } = removeBranch(tree, 'c1');
    expect(ids(rest)).not.toContain('s1');
    expect(insertBranch(rest, branch!, { section: 'manuscript', parentId: 'p1', index: 0 })).toEqual(tree);
    expect(holders(tree, 's2')).toEqual(['p1', 'c1']);
  });

  it('mends a tree that does not match the documents', () => {
    const broken: Tree = { ...tree, back: [leaf('s1')] };
    const items = ['title', 'p1', 's1', 's2', 'c2', 'c3', 'r1', 'lost'].map((id) => item(id));
    const mended = reconcile(broken, items);
    expect(ids(mended)).toEqual(items.map((one) => one.id).sort());
    expect(order(mended)).toEqual(['title', 'p1', '-s1', '-s2', '-c2', 'c3', 'lost', 'r1']);
  });
});

describe('progress', () => {
  const book = (payload: object) => toBook({ id: 'b', revision: 1, createdAt: 0, updatedAt: 0, deletedAt: null, payload });

  it('counts net words by day', () => {
    const totals = { '2026-12-18': 900, '2026-12-20': 1500, '2026-12-21': 1400 };
    expect(netWords(totals, '2026-12-18')).toBe(900);
    expect(netWords(totals, '2026-12-19')).toBe(0);
    expect(netWords(totals, '2026-12-20')).toBe(600);
    expect(netWords(totals, '2026-12-21')).toBe(-100);
  });

  it('joins edits close together into one session', () => {
    let state = book({});
    const write = (total: number, now: number, writing = true) => {
      state = { ...state, ...recordWriting(state, total, '2026-12-22', now, writing) };
    };
    write(10, 1000);
    write(25, 61_000);
    write(20, 90_000);
    write(80, 100_000, false);
    write(90, 10_000_000);
    expect(state.sessions).toEqual([
      { from: 1000, to: 90_000, words: 20 },
      { from: 10_000_000, to: 10_000_000, words: 10 },
    ]);
    expect(state.totals).toEqual({ '2026-12-22': 90 });
  });

  it('works out pace, finish and streak', () => {
    const totals = { '2026-12-19': 1000, '2026-12-20': 2000, '2026-12-21': 3000 };
    const now = new Date(2026, 11, 22, 9).getTime();
    const progress = progressOf(book({ totals, targetWords: 6000, dueDay: '2026-12-31' }), 3000, '2026-12-22', now);
    expect(progress).toMatchObject({ today: 0, week: 3000, left: 3000, pace: 750, finish: '2026-12-26', needed: 300, daysLeft: 9, streak: 3 });
    expect(progressOf(book({}), 0, '2026-12-22', now)).toMatchObject({ left: null, pace: 0, finish: null, needed: null, streak: 0 });
  });
});

it('reads old and broken records without losing what is there', () => {
  const book = toBook({ id: 'b', revision: 1, createdAt: 1, updatedAt: 2, deletedAt: null, payload: { title: 'T', layout: { size: 12 }, tree: { front: [{ id: 'a' }, 7] } } });
  expect(book.layout.size).toBe(12);
  expect(book.layout.margins.inner).toBe(20);
  expect(book.tree.front).toEqual([{ id: 'a', children: [] }]);
  expect(book.kind).toBe('custom');
  expect(toEntry({ id: 'x', revision: 1, createdAt: 1, updatedAt: 1, deletedAt: null, payload: 'nonsense' })).toBeNull();
});
