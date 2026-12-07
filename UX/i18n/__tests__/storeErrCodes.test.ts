import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { vi } from '..';
import { en } from '../en';

/** Mọi mã lỗi của kho phải có câu riêng vi + en; thiếu thì giao diện tiếng Anh chỉ hiện "Something went wrong (mã)". */
const rust = readFileSync(join(__dirname, '../../src-tauri/crates/fontatlas-store/src/error.rs'), 'utf8');
const codes = [
  ...[...rust.matchAll(/=> "([a-z_]+)"/g)].map(m => m[1]),
  ...['role_name_invalid', 'role_duplicate', 'role_not_found', 'role_limit', 'role_set_mismatch'],
];

describe('store error codes', () => {
  it.each(codes)('%s', code => {
    expect((vi as Record<string, string>)[`err.${code}`], 'vi').toBeTruthy();
    expect((en as Record<string, string>)[`err.${code}`], 'en').toBeTruthy();
  });
});
