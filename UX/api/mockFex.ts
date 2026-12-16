import type { FexAdapter, FexReport, FexSet } from './fex';

/** Dữ liệu giả cùng hình với fixture tổng hợp của 07 (tests/common/fex.rs). */
export function createMockFex(opts: { empty?: boolean; edited?: string[] } = {}): FexAdapter {
  const sets: FexSet[] = opts.empty ? [] : [{ name: 'Khách A', members: 2 }, { name: 'Dự án Tết – Đặc biệt', members: 3 }, { name: 'InDesign · Poster', members: 1 }, { name: 'Rất lớn', members: 20 }];
  const report: FexReport = {
    sets, tags: opts.empty ? [] : ['Rating 4', 'Label 2', 'Label 5'], matched: sets.reduce((n, s) => n + s.members, 0),
    unmatched: ['FexGone-Regular'], skippedEmpty: ['Set rỗng'], skippedSmart: ['Smart mặc định', 'Set có luật'], undo: '',
  };
  return {
    pickFile: async () => 'FontDatabase.db',
    preview: async () => report,
    import: async () => ({ ...report, undo: 'mock-fex-1' }),
    undo: async () => ({ removed: sets.map(s => s.name), edited: opts.edited ?? [] }),
  };
}
