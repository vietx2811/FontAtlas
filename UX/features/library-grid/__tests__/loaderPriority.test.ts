import { describe, expect, it } from 'vitest';
import { FontFaceLoader, familyName, type LoaderDeps } from '../fontFaceLoader';

const row = (n: number) => ({ hashHex: String(n).padStart(64, '0'), faceIndex: 0, fileSize: 10 });

describe('thứ tự nạp font', () => {
  it('rê tới đứng đầu hàng, trước font đang chờ; nạp trước đi sau cùng', async () => {
    const started: string[] = [];
    const done: (() => void)[] = [];
    const deps: LoaderDeps = {
      createFace: family => ({ load: () => { started.push(family); return new Promise<void>(r => done.push(r)); } }),
      fonts: { add: () => {}, delete: () => true }, fontUrl: () => 'x', now: () => 0, velocity: () => 0,
      setTimer: () => 0, clearTimer: () => {},
    };
    const l = new FontFaceLoader(deps, { MAX_ACTIVE: 1, NAME_MAX_ACTIVE: 0 } as never);
    void l.acquire(row(1)); void l.acquire(row(2)); void l.acquire(row(3), { soft: true }); void l.acquire(row(4));
    void l.acquire(row(4), { urgent: true });
    for (let i = 0; i < 2; i++) { done[i](); await new Promise(r => setTimeout(r, 0)); }
    expect(started).toEqual([row(1), row(4), row(2)].map(familyName));
  });
});
