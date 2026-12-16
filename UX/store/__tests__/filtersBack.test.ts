import { beforeEach, describe, expect, it } from 'vitest';
import { useNoticeStore } from '../notices';
import { useUiStore } from '../ui';
import { noticeLibraryFiltersBack } from '../filtersBack';

const initial = useUiStore.getState();
beforeEach(() => { useUiStore.setState(initial, true); useNoticeStore.setState({ notices: [] }); });

describe('quay về Library từ Google Fonts', () => {
  it('còn bộ lọc Library thì báo số bộ lọc đang bật, kèm nút xoá', () => {
    useUiStore.setState({ view: 'all', filters: { italic: true, variable: true } });
    noticeLibraryFiltersBack();
    const n = useNoticeStore.getState().notices.find(x => x.key === 'lib-filters-back');
    expect(n?.text).toContain('2');
    n?.action?.run();
    expect(useUiStore.getState().filters).toEqual({});
  });
  it('không có bộ lọc thì không báo; đang ở GF thì không báo', () => {
    noticeLibraryFiltersBack();
    useUiStore.setState({ view: 'gf', filters: { italic: true } });
    noticeLibraryFiltersBack();
    expect(useNoticeStore.getState().notices.some(x => x.key === 'lib-filters-back')).toBe(false);
  });
});
