import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../windowShell.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (sel: string) => css.split('}').map(r => r.trim()).filter(r => r.startsWith(sel + ' {')).join(' ');

describe('cuộn ngang tới cuối không làm khung app nhún', () => {
  it('trang gốc không tự cuộn và không đàn hồi', () => {
    const root = rule('html, body, #root');
    expect(root).toContain('overflow: hidden');
    expect(root).toContain('overscroll-behavior: none');
  });
  it('mọi vùng cuộn tắt chuyền/nảy ở trục X, không đụng trục dọc', () => {
    const all = rule('*');
    expect(all).toContain('overscroll-behavior-x: none');
    expect(all).not.toMatch(/overscroll-behavior-y|overscroll-behavior:/);
  });
});
