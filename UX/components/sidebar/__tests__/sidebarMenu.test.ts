import { beforeEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../../../i18n';
import { buildSidebarMenu, type SidebarMenuCtx } from '../sidebarMenu';

const ctx = (c: Partial<SidebarMenuCtx> = {}): SidebarMenuCtx => ({ open() {}, ...c });
const item = (kind: Parameters<typeof buildSidebarMenu>[0], c: Partial<SidebarMenuCtx>, id: string) => {
  const e = buildSidebarMenu(kind, ctx(c)).find(x => 'label' in x && x.id === id);
  if (!e || !('label' in e)) throw new Error(`no ${id}`);
  return e;
};

beforeEach(() => setLocale('vi'));

describe('source menu: each disabled item gives its own reason', () => {
  const loose = { sourceLoose: true, sourceAvailable: true, sourceAvailableForRead: true, hasPath: false };
  it('Loose fonts are connected: reveal/rescan say why they do not apply, not "not connected"', () => {
    const reveal = item('source', loose, 'reveal'), rescan = item('source', loose, 'rescan');
    expect(reveal.disabled).toBe(true);
    expect(reveal.reason).toBe(t('smenu.reveal.loose'));
    expect(rescan.disabled).toBe(true);
    expect(rescan.reason).toBe(t('smenu.rescan.loose'));
    expect(item('source', loose, 'reanalyze').disabled).toBeFalsy(); // font lẻ vẫn đọc được
    for (const e of [reveal, rescan]) expect(e.reason).not.toBe(t('smenu.reveal.off'));
  });
  it('a disconnected source: Rescan / Re-analyze / Download each have their own reason', () => {
    const off = { sourceAvailable: false, sourceAvailableForRead: false, hasPath: true, cloudSource: true, cloudLeft: 3 };
    expect(item('source', off, 'reveal').reason).toBe(t('smenu.reveal.off'));
    const reasons = ['rescan', 'reanalyze', 'download'].map(id => item('source', off, id).reason);
    expect(new Set([...reasons, t('smenu.reveal.off')]).size).toBe(4);
    for (const r of reasons) expect(r).toMatch(/nguồn chưa kết nối/);
  });
  it('a connected folder source enables reveal and rescan', () => {
    const ok = { sourceAvailable: true, sourceAvailableForRead: true, hasPath: true };
    expect(item('source', ok, 'reveal').disabled).toBe(false);
    expect(item('source', ok, 'rescan').disabled).toBe(false);
  });
  it('English reasons exist too', () => {
    setLocale('en');
    expect(item('source', loose, 'reveal').reason).toBe('Loose fonts are not in one folder to reveal');
  });
});

describe('Active menu: "Turn all off" while the count is unknown', () => {
  it('no number and stays enabled while counting; shows (N) once known; disabled only at 0', () => {
    const unknown = item('active', {}, 'off');
    expect(unknown.label).toBe('Tắt tất cả font');
    expect(unknown.disabled).toBeFalsy();
    expect(item('active', { activeCount: 7 }, 'off').label).toBe('Tắt tất cả (7)');
    expect(item('active', { activeCount: 0 }, 'off').disabled).toBe(true);
  });
});

describe('Tag menu toggles like clicking the tag', () => {
  it('label changes with the filter state (vi + en)', () => {
    expect(item('tag', { tagOn: false }, 'filter').label).toBe('Hiện font có thẻ này');
    expect(item('tag', { tagOn: true }, 'filter').label).toBe('Bỏ lọc thẻ');
    setLocale('en');
    expect(item('tag', { tagOn: false }, 'filter').label).toBe('Show fonts with this tag');
    expect(item('tag', { tagOn: true }, 'filter').label).toBe('Clear tag filter');
  });
});

describe('small menu fixes', () => {
  it('vi "Recent" strings use «» not straight quotes', () => {
    expect(t('smenu.clearRecent')).toBe('Xoá lịch sử «Gần đây»…');
    expect(t('smenu.clearRecent.title')).toBe('Xoá lịch sử «Gần đây»?');
  });
  it('Library menu: no separator, ellipsis on Re-analyze…', () => {
    const m = buildSidebarMenu('library', ctx());
    expect(m.map(e => ('label' in e ? e.id : 'sep'))).toEqual(['open', 'reanalyze']);
    expect(item('library', {}, 'reanalyze').label).toBe('Phân tích lại…');
  });
  it('Close comparison is not styled as danger', () => {
    expect(item('compare', {}, 'close').danger).toBeFalsy();
  });
});

const shape = (kind: Parameters<typeof buildSidebarMenu>[0], c: Partial<SidebarMenuCtx> = {}) => buildSidebarMenu(kind, ctx(c)).map(e => ('label' in e ? e.id : '|')).join(' ');

describe('menu order: open → edit → act → reveal → destructive last, with separators', () => {
  it('Font Set', () => {
    expect(shape('collection', { duplicate() {}, exportFonts() {} })).toBe('open | rename duplicate | activate deactivate | export | delete');
    expect(shape('collection')).toBe('open | rename | activate deactivate | delete'); // Nhân bản / Xuất chỉ hiện khi có cách làm thật
    expect(item('collection', { duplicate() {} }, 'duplicate').label).toBe('Nhân bản');
    expect(item('collection', { exportFonts() {}, colSize: 0 }, 'export').disabled).toBe(true);
  });
  it('Pairing', () => {
    expect(shape('case', { duplicate() {} })).toBe('open | rename duplicate | activate openWith | delete');
    expect(item('case', {}, 'delete').danger).toBe(true);
    expect(item('case', {}, 'delete').label).toBe('Xoá Pairing…');
    expect(item('case', { caseSize: 0 }, 'activate').disabled).toBe(true);
  });
  it('Watched folder', () => {
    const c = { cloudSource: true, syncToLibrary() {}, syncCount: 2, sourceAvailable: true, sourceAvailableForRead: true, hasPath: true };
    expect(shape('source', c)).toBe('open | activate deactivate | reveal rescan reanalyze download sync | remove');
    expect(item('source', c, 'reanalyze').label).toBe('Phân tích lại…');
    expect(item('source', { ...c, syncCount: 0 }, 'sync').disabled).toBe(true);
    expect(item('source', { ...c, sourceAvailable: false }, 'sync').reason).toBe('Không đồng bộ được: nguồn chưa kết nối');
    expect(shape('source', { sourceAvailable: true })).not.toContain('sync');
  });
  it('Tag: system tags have no Rename / Colour / Delete', () => {
    expect(shape('tag', { renameTag() {}, deleteTag() {}, changeColour() {} })).toBe('filter | rename colour activate | delete');
    expect(shape('tag')).toBe('filter | activate');
    expect(item('tag', { tagSize: 4 }, 'activate').label).toBe('Bật tất cả font có thẻ này (4)');
    expect(item('tag', { tagSize: 0 }, 'activate').disabled).toBe(true);
  });
  it('Favorites and Active', () => {
    expect(shape('favorites', { activateFavorites() {}, deactivateFavorites() {} })).toBe('open activate deactivate');
    expect(shape('active')).toBe('open | off');
  });
  it('English labels follow the same order', () => {
    setLocale('en');
    expect(item('collection', { duplicate() {} }, 'duplicate').label).toBe('Duplicate');
    expect(item('case', {}, 'delete').label).toBe('Delete Pairing…');
    expect(item('source', { syncToLibrary() {} }, 'sync').label).toBe('Sync to Library');
    expect(item('tag', {}, 'activate').label).toBe('Activate all fonts with this tag');
  });
});
