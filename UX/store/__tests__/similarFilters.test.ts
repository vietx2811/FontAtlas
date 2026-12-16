import { beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '../ui';

const initial = useUiStore.getState();
const face = { hashHex: 'ab', faceIndex: 0 };
const open = () => useUiStore.getState().openSimilar({ face, name: 'X', faces: [], scores: {}, loading: true });
beforeEach(() => useUiStore.setState(initial, true));

/** Bộ lọc đổi/reset TRONG lúc xem Similar phải còn nguyên khi quay lại (không bị ảnh chụp cũ ghi đè). */
describe('Similar: quay lại không khôi phục bộ lọc cũ', () => {
  it('reset trong Similar rồi Quay lại → vẫn không còn bộ lọc', () => {
    useUiStore.getState().setFilters({ italic: true, variable: true });
    open();
    useUiStore.getState().setFilters({});
    useUiStore.getState().closeSimilar();
    expect(useUiStore.getState().filters).toEqual({});
    expect(useUiStore.getState().similarScope).toBeNull();
  });
  it('đổi bộ lọc trong Similar rồi Quay lại → giữ bộ lọc mới', () => {
    useUiStore.getState().setFilters({ italic: true });
    open();
    useUiStore.getState().setFilters({ variable: true });
    useUiStore.getState().closeSimilar();
    expect(useUiStore.getState().filters).toEqual({ variable: true });
    expect(useUiStore.getState().viOnly).toBe(false);
  });
  it('vẫn trả view, ô tìm và phạm vi họ như trước khi mở', () => {
    useUiStore.setState({ view: 'star', query: 'abc' });
    open();
    useUiStore.getState().closeSimilar();
    expect(useUiStore.getState().view).toBe('star');
    expect(useUiStore.getState().query).toBe('abc');
  });
});
