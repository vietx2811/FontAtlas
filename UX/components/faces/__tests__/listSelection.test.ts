import { describe, expect, it } from 'vitest';
import { menuTargets, pickNext, selectAllOf } from '../listSelection';

const items = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }));
const key = (x: { id: string }) => x.id;
const none = { metaKey: false, ctrlKey: false, shiftKey: false };
const ids = (m: ReadonlyMap<string, unknown>) => [...m.keys()];

describe('listSelection', () => {
  it('click selects one and sets the anchor', () => {
    const r = pickNext(items, key, new Map(), null, 2, none);
    expect(ids(r.sel)).toEqual(['c']); expect(r.anchor).toBe(2);
  });
  it('⌘/Ctrl-click toggles', () => {
    const a = pickNext(items, key, new Map(), null, 1, none);
    const b = pickNext(items, key, a.sel, a.anchor, 3, { ...none, metaKey: true });
    expect(ids(b.sel)).toEqual(['b', 'd']);
    const c = pickNext(items, key, b.sel, b.anchor, 1, { ...none, ctrlKey: true });
    expect(ids(c.sel)).toEqual(['d']);
  });
  it('⇧-click selects the range from the anchor, in either direction; ⌘⇧ adds to the existing selection', () => {
    const a = pickNext(items, key, new Map(), null, 3, none);
    expect(ids(pickNext(items, key, a.sel, a.anchor, 1, { ...none, shiftKey: true }).sel)).toEqual(['b', 'c', 'd']);
    const s = pickNext(items, key, new Map([['a', items[0]]]), 3, 4, { ...none, shiftKey: true, metaKey: true });
    expect(ids(s.sel)).toEqual(['a', 'd', 'e']);
  });
  it('⇧-click without an anchor behaves like a click', () => {
    expect(ids(pickNext(items, key, new Map(), null, 2, { ...none, shiftKey: true }).sel)).toEqual(['c']);
  });
  it('⌘A selects everything', () => { expect(ids(selectAllOf(items, key))).toEqual(['a', 'b', 'c', 'd', 'e']); });
  it('right-click on a selected card targets the whole selection (display order); on an unselected one it selects only that', () => {
    const cur = new Map([['d', items[3]], ['b', items[1]]]);
    expect(menuTargets(items, key, cur, 3)).toEqual({ targets: [items[1], items[3]], sel: null });
    const r = menuTargets(items, key, cur, 0);
    expect(r.targets).toEqual([items[0]]); expect(ids(r.sel!)).toEqual(['a']);
  });
  it('keeps selected items that are no longer in the visible list', () => {
    const gone = { id: 'z' };
    const cur = new Map([['b', items[1]], ['z', gone]]);
    expect(menuTargets(items, key, cur, 1).targets).toEqual([items[1], gone]);
  });
});
