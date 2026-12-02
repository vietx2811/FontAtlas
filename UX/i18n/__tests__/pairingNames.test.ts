import { describe, expect, it } from 'vitest';
import { vi } from '..';
import { en } from '../en';

/** Từ điển đổi tên (Pairing v2 SPEC §1): "Case" → Pairing, "Dự án/Project" (collection) → Font List.
 *  Hai ngoại lệ có chủ đích: "Case" của OpenType (hoa/thường) và "dự án dùng tiếng Việt" (khái niệm công việc thiết kế). */
const ALLOWED = new Set(['ot.case', 'pt.projectVi', 'pt.turnOffVi', 'pair.vi', 'pair.emptyVi', 'set.projectVi', 'ai.share.cases.note']);

describe('đổi tên hiển thị: Pairing / Font List', () => {
  it('vi: không còn "Case" hay "Dự án" trong chuỗi hiển thị', () => {
    for (const [k, v] of Object.entries(vi)) {
      if (ALLOWED.has(k)) continue;
      expect(/\bCases?\b|Dự án|dự án/.test(v as string), `${k}: ${v}`).toBe(false);
    }
  });
  it('en: không còn "Case", "Project" hay "Collection" trong chuỗi hiển thị', () => {
    for (const [k, v] of Object.entries(en)) {
      if (ALLOWED.has(k)) continue;
      expect(/\bCases?\b|\bProjects?\b|\bprojects?\b|\bCollections?\b/.test(v as string), `${k}: ${v}`).toBe(false);
    }
  });
  it('tên mới và tooltip thuật ngữ có ở cả hai ngôn ngữ', () => {
    for (const tbl of [vi, en] as Record<string, string>[]) {
      expect(tbl['desk.case']).toBe('Pairing');
      expect(tbl['side.cases']).toBe('Pairings');
      expect(tbl['side.projects']).toBe('Font Lists');
      expect(tbl['side.cases.tip']).toMatch(/Pairing/);
      expect(tbl['side.projects.tip']).toMatch(/Font List/);
    }
  });
});
