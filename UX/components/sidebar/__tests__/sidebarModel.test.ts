import { beforeEach, describe, expect, it } from 'vitest';
import type { CollectionDto } from '../../../api';
import { createMockApi } from '../../../api/mock';
import { fold, groupSets, searchSets, splitTail } from '../setsGroups';
import { areaForView, loadSetPrefs, SETS_KEY, useSidebarStore } from '../../../store/sidebar';

const set = (id: number, name: string): CollectionDto => ({ id, name, color: null, itemCount: id });
const sets = [set(1, 'Tạp chí Tết'), set(2, 'Menu mùa hè'), set(3, 'Đám cưới'), set(4, 'Poster'), set(5, 'Bao bì'), set(6, 'Catalogue'), set(7, 'Lịch'), set(8, 'Bảng hiệu')];
const DAY = 86_400_000;
const now = 100 * DAY;
const names = (l: readonly CollectionDto[]) => l.map(s => s.id);

describe('groupSets', () => {
  it('lists every set exactly once: pinned, then in use, then the rest', () => {
    const g = groupSets(sets, { pins: [4], opened: { 2: now - DAY }, active: new Set([3]), now });
    expect(names(g.pinned)).toEqual([4]);
    expect(names(g.inUse)).toEqual([3, 2]); // đang bật trước, rồi mới mở
    expect([...names(g.pinned), ...names(g.inUse), ...names(g.rest)].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it('"in use" forgets sets opened more than 14 days ago and keeps at most 5', () => {
    const opened = Object.fromEntries(sets.map((s, i) => [s.id, now - i * DAY]));
    const g = groupSets(sets, { pins: [], opened: { ...opened, 8: now - 15 * DAY }, active: new Set(), now });
    expect(names(g.inUse)).toEqual([1, 2, 3, 4, 5]);
    expect(names(g.rest)).toContain(8);
  });
  it('a pinned set is not repeated under "in use"', () => {
    const g = groupSets(sets, { pins: [1], opened: { 1: now }, active: new Set([1]), now });
    expect(names(g.inUse)).toEqual([]);
  });
  it('sets imported from FontExplorer X get their own group and are not repeated in "the rest"', () => {
    const fx = (id: number): CollectionDto => ({ ...set(id, `FEX ${id}`), fromFex: true });
    const all = [...sets, fx(20), fx(21)];
    const g = groupSets(all, { pins: [], opened: {}, active: new Set(), now });
    expect(names(g.fex)).toEqual([20, 21]);
    expect(names(g.rest)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(names(groupSets(sets, { pins: [], opened: {}, active: new Set(), now }).fex)).toEqual([]);
  });
  it('a pinned or in-use FontExplorer X set stays under pinned / in use, listed once', () => {
    const fx = (id: number): CollectionDto => ({ ...set(id, `FEX ${id}`), fromFex: true });
    const g = groupSets([...sets, fx(20), fx(21), fx(22)], { pins: [20], opened: {}, active: new Set([21]), now });
    expect(names(g.pinned)).toEqual([20]);
    expect(names(g.inUse)).toEqual([21]);
    expect(names(g.fex)).toEqual([22]);
  });
});

describe('set search', () => {
  it('ignores Vietnamese accents and đ, and returns the matched range in the original name', () => {
    expect(fold('Đám Cưới')).toBe('dam cuoi');
    const [hit] = searchSets(sets, 'cuoi');
    expect(hit.set.id).toBe(3);
    expect(hit.set.name.slice(hit.from, hit.to)).toBe('cưới');
  });
  it('keeps the range right for decomposed (NFD) names', () => {
    const [hit] = searchSets([set(9, 'Tạp chí'.normalize('NFD'))], 'chi');
    expect(hit.set.name.slice(hit.from, hit.to).normalize('NFC')).toBe('chí');
  });
  it('an empty query matches nothing', () => { expect(searchSets(sets, '  ')).toEqual([]); });
  it('splits a trailing number so truncation keeps it', () => {
    expect(splitTail('Tạp chí thời trang 7')).toEqual(['Tạp chí thời trang', ' 7']);
    expect(splitTail('Catalogue 2019')).toEqual(['Catalogue 2019', '']);
    expect(splitTail('Poster')).toEqual(['Poster', '']);
  });
});

describe('sidebar store', () => {
  beforeEach(() => useSidebarStore.setState(useSidebarStore.getInitialState(), true));

  it('derives the area from what the main view shows', () => {
    const area = (view: string, studio = false, lib: number | null = 1) => areaForView(view as never, studio, lib);
    expect(['all', 'star', 'recent', 'active', 'dups'].map(v => area(v))).toEqual(Array(5).fill('library'));
    expect(area('col:3')).toBe('sets');
    expect(area('fontlists')).toBe('sets');
    expect(area('gf')).toBe('sources');
    expect(area('adobe')).toBe('sources');
    expect(area('src:1')).toBe('library');
    expect(area('src:2')).toBe('sources');
    expect(area('all', true)).toBe('pairing');
  });
  it('picking the same rail item again closes the floating panel', () => {
    const s = () => useSidebarStore.getState();
    s().pick('sets', true);
    expect([s().area, s().fly]).toEqual(['sets', true]);
    s().pick('sources', true);
    expect([s().area, s().fly]).toEqual(['sources', true]);
    s().pick('sources', true);
    expect(s().fly).toBe(false);
  });
  it('picking while the sidebar is open never opens a floating panel', () => {
    useSidebarStore.getState().pick('sets', false);
    expect(useSidebarStore.getState().fly).toBe(false);
  });
  it('pins and opened times are saved and loaded back', async () => {
    const api = createMockApi();
    await loadSetPrefs(api);
    useSidebarStore.getState().togglePin(3);
    useSidebarStore.getState().markOpened(5, 1234);
    await new Promise(r => setTimeout(r, 0));
    expect(JSON.parse((await api.getSetting(SETS_KEY))!)).toEqual({ pins: [3], opened: { 5: 1234 } });
    useSidebarStore.setState(useSidebarStore.getInitialState(), true);
    await loadSetPrefs(api);
    expect(useSidebarStore.getState().pins).toEqual([3]);
    useSidebarStore.getState().togglePin(3);
    expect(useSidebarStore.getState().pins).toEqual([]);
  });
  it('a change made while still loading does not wipe what was saved', async () => {
    const api = createMockApi();
    await api.setSetting(SETS_KEY, JSON.stringify({ pins: [7], opened: { 1: 10 } }));
    const loading = loadSetPrefs(api);
    useSidebarStore.getState().markOpened(2, 20);
    await loading;
    await new Promise(r => setTimeout(r, 0));
    expect(JSON.parse((await api.getSetting(SETS_KEY))!)).toEqual({ pins: [7], opened: { 1: 10, 2: 20 } });
  });
  it('a corrupt stored value is ignored', async () => {
    const api = createMockApi();
    await api.setSetting(SETS_KEY, '{nope');
    await loadSetPrefs(api);
    expect(useSidebarStore.getState().pins).toEqual([]);
  });
});
