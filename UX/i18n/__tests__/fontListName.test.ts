import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { setLocale, t } from '..';

/** Từ 2026-12-03: nhóm font gom để bật cùng lúc tên là "Font Set". Công tắc tiếng Việt tên là "Cần tiếng Việt" (không dùng chữ "Dự án"). */
const ALLOWED = new Set(['ai.share.cases.note']);
const files = (dir: string) => require('node:fs').readdirSync(resolve(__dirname, dir)).filter((f: string) => f.endsWith('.ts')).map((f: string) => resolve(__dirname, dir, f)) as string[];
const offending = (paths: string[], re: RegExp) => paths.flatMap(p => [...readFileSync(p, 'utf8').matchAll(/'([\w.-]+)':\s*'((?:[^'\\]|\\.)*)'/g)].filter(m => !ALLOWED.has(m[1]) && re.test(m[2])).map(m => `${m[1]}: ${m[2]}`));

describe('tên hiển thị Font Set', () => {
  it('vi và en không còn "Dự án" / "Project" cho danh sách font', () => {
    expect(offending(files('..'), /[Dd]ự án/)).toEqual([]);
    expect(offending(files('../en'), /\b[Pp]rojects?\b/)).toEqual([]);
  });
  it('(2026-12-11) không còn "Font List" / "Danh sách font" chỉ nhóm font gom để bật cùng lúc, vi và en', () => {
    expect(offending([...files('..'), ...files('../en')], /Font Lists?\b/)).toEqual([]);
    expect(offending(files('..'), /Danh sách Font|Font List/)).toEqual([]);
    setLocale('vi'); expect(t('side.projects.tip')).toMatch(/^Font Set — Bộ font/);
    setLocale('en'); expect(t('side.projects.tip')).toMatch(/^Font Set —/); setLocale('vi');
  });
  it('tiêu đề thanh bên là Font Sets ở cả hai ngôn ngữ', () => {
    for (const l of ['vi', 'en'] as const) { setLocale(l); expect(t('side.projects')).toBe('Font Sets'); }
    setLocale('vi');
  });
});

describe('CSS', () => {
  const css = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8');
  it('dấu trạng thái ở hàng thanh bên: icon và số cùng một dòng', () => {
    expect(css('components/sidebar/sidebar.css')).toMatch(/\.fa-status \{[^}]*display: inline-flex/);
  });
  it('chữ mẫu trên thẻ họ mờ dần ở mép phải', () => {
    expect(css('features/library-grid/familyCard.css')).toMatch(/\.fa-fam-preview \{[^}]*mask-image: linear-gradient\(to right/);
  });
});
