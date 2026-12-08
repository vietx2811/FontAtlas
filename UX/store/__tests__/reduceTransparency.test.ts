import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchReduceTransparency } from '../reduceTransparency';

const flush = () => new Promise(r => setTimeout(r, 0));
const flag = () => document.documentElement.dataset.reduceTransparency;

describe('Reduce Transparency của macOS', () => {
  afterEach(() => { delete document.documentElement.dataset.reduceTransparency; });

  it('đặt cờ trên <html>, đọc lại khi cửa sổ được focus, gỡ khi dừng', async () => {
    let on = true;
    const reduceTransparency = vi.fn(async () => on);
    const stop = watchReduceTransparency({ reduceTransparency });
    await flush();
    expect(flag()).toBe('true');
    on = false;
    window.dispatchEvent(new Event('focus'));
    await flush();
    expect(flag()).toBeUndefined();
    stop();
    window.dispatchEvent(new Event('focus'));
    expect(reduceTransparency).toHaveBeenCalledTimes(2);
  });

  it('lệnh lỗi thì giữ nguyên, không ném', async () => {
    const stop = watchReduceTransparency({ reduceTransparency: async () => { throw new Error('x'); } });
    await flush();
    expect(flag()).toBeUndefined();
    stop();
  });
});
