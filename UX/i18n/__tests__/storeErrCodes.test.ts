import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { vi } from '..';
import { en } from '../en';

/** Mọi mã lỗi của kho phải có câu riêng vi + en; thiếu thì giao diện tiếng Anh chỉ hiện "Something went wrong (mã)". */
const src = join(__dirname, '../../src-tauri/crates/fontatlas-store/src');
const rust = readdirSync(src).filter(f => f.endsWith('.rs')).map(f => readFileSync(join(src, f), 'utf8')).join('\n');
// Mã đến từ `code()` (=> "x") và từ các lỗi mang mã riêng (`code: "x"`, `role_err("x", …)`): đọc thẳng từ nguồn để mã mới tự bị bắt.
const found = (text: string, re: RegExp) => [...text.matchAll(re)].map(m => m[1]);
const codes = [...new Set([
  ...found(readFileSync(join(src, 'error.rs'), 'utf8'), /=> "([a-z_]+)"/g),
  ...found(rust, /(?:\bcode: |\brole_err\(\s*)"([a-z_]+)"/g),
])];

describe('store error codes', () => {
  it('bắt được mã của cả ba kiểu khai báo', () => {
    expect(codes).toEqual(expect.arrayContaining(['sqlite', 'role_duplicate', 'role_set_mismatch', 'pairing_face_limit', 'pairing_combo_limit']));
  });

  it.each(codes)('%s', code => {
    expect((vi as Record<string, string>)[`err.${code}`], 'vi').toBeTruthy();
    expect((en as Record<string, string>)[`err.${code}`], 'en').toBeTruthy();
  });
});

describe('con số trong câu giới hạn khớp trần của kho', () => {
  it.each([['pairing_face_limit', 'MAX_CASE_FACES'], ['pairing_combo_limit', 'MAX_COMBOS']])('%s = %s', (code, name) => {
    const max = new RegExp(`const ${name}: usize = (\\d+)`).exec(rust)![1];
    for (const table of [vi, en] as Record<string, string>[]) expect(table[`err.${code}`]).toContain(max);
  });
});
