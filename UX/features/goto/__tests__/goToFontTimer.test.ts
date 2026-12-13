import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { goToFont } from '../goToFont';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('goToFont: nhịp thử lại của nháy ô', () => {
  it('không ném lỗi khi timer chạy sau lúc DOM đã gỡ (môi trường test đóng, cửa sổ đóng)', async () => {
    const api = createMockApi();
    const row = (await api.queryFaces({ limit: 1 })).items[0];
    vi.useFakeTimers();
    await goToFont(api, row); // không có ô nào trong DOM → còn nhịp thử lại đang chờ
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    vi.stubGlobal('document', undefined);
    expect(() => vi.runAllTimers()).not.toThrow();
  });
});
