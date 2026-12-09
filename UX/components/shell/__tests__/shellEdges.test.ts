import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');
const rule = (css: string, sel: string) => css.split('}').map(r => r.trim()).find(r => r.startsWith(sel + ' {') || r.startsWith(sel + '{')) ?? '';

describe('sidebar sát mép, ngăn bằng hairline (0.9.0)', () => {
  const shell = read('../windowShell.css');
  const detail = read('../../detail/detail.css');

  it('tờ nội dung có hairline ở mép trái, cùng màu với viền Side Peek', () => {
    expect(rule(shell, '.fa-shell-sheet')).toContain('border-left: 1px solid var(--border)');
    expect(rule(detail, '.fa-panel')).toContain('border-left: 1px solid var(--border)');
  });

  it('sidebar cao hết cửa sổ, không có lề hay bo góc như tấm nổi', () => {
    const side = rule(shell, '.fa-shell-sidebar');
    expect(side).not.toMatch(/border-radius|margin|box-shadow/);
    expect(rule(shell, '.fa-shell')).toContain('height: 100vh');
  });
});
