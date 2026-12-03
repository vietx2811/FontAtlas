// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSidebarMenu } from '../sidebarMenu';

describe('Pairing ở sidebar', () => {
  it('menu chuột phải có Đổi tên (F2); cửa sổ đặt được tên và không vẽ chữ lên thanh tiêu đề', () => {
    expect(JSON.stringify(buildSidebarMenu('case', {} as never))).toContain('"rename"');
    expect(readFileSync('src-tauri/capabilities/default.json', 'utf8')).toContain('core:window:allow-set-title');
    expect(readFileSync('src-tauri/tauri.conf.json', 'utf8')).toContain('"hiddenTitle": true');
  });
});
