import type { FexAdapter, FexReport } from './fex';

/** Dữ liệu giả cùng hình với fixture tổng hợp của 07 (tests/common/fex.rs). */
export function createMockFex(opts: { empty?: boolean; already?: boolean; edited?: string[] } = {}): FexAdapter {
  const all = ['Khách A', 'Dự án Tết – Đặc biệt', 'InDesign · Poster', 'Rất lớn'];
  const sets = opts.empty || opts.already ? [] : all;
  const report: FexReport = {
    sets, alreadyImported: opts.already ? all : [], tags: sets.length ? ['Rating 4', 'Label 2', 'Label 5'] : [], matched: sets.length ? 26 : 0,
    unmatched: ['FexGone-Regular'], skippedEmpty: ['Set rỗng'], skippedSmart: ['Smart mặc định', 'Set có luật'], undo: null,
  };
  return {
    pickFile: async () => 'FontDatabase.db',
    preview: async () => report,
    import: async () => ({ ...report, undo: sets.length ? 'mock-fex-1' : null }),
    undo: async () => ({ removed: sets, edited: opts.edited ?? [] }),
  };
}
