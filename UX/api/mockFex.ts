import type { FexAdapter, FexReport } from './fex';
import type { Api } from './index';

/** Dữ liệu giả cùng hình với fixture tổng hợp của 07 (tests/common/fex.rs). Có `api` thì nhập/hoàn tác tạo và xoá Set thật trong mock, để màn phía sau đổi theo. */
export function createMockFex(opts: { api?: Api; empty?: boolean; already?: boolean; edited?: string[]; /** Giả lập máy có FontExplorer X. */ detect?: boolean } = {}): FexAdapter {
  const all = ['Khách A', 'Dự án Tết – Đặc biệt', 'InDesign · Poster', 'Rất lớn'];
  const sets = opts.empty || opts.already ? [] : all;
  const report: FexReport = {
    sets, alreadyImported: opts.already ? all : [], tags: sets.length ? ['Rating 4', 'Label 2', 'Label 5'] : [], matched: sets.length ? 26 : 0, matchedFonts: sets.length ? 25 : 0,
    unmatched: ['FexGone-Regular'], skippedEmpty: ['Set rỗng'], skippedSmart: ['Smart mặc định', 'Set có luật'], undo: null,
  };
  let made: number[] = [];
  return {
    detect: async () => (opts.detect ? { path: '/demo/FontExplorer X.db', sets: sets.length, tags: report.tags.length } : null),
    pickFile: async () => 'FontDatabase.db',
    preview: async () => report,
    import: async () => {
      const api = opts.api;
      if (api) {
        const faces = (await api.queryFaces({ limit: 30 })).items.map(f => ({ hashHex: f.hashHex, faceIndex: f.faceIndex }));
        made = [];
        const sizes = [2, 3, 1, 20]; // cộng lại = matched
        let at = 0;
        for (const [i, name] of sets.entries()) {
          const c = await api.createCollection(name, null);
          await api.addToCollection(c.id, i === 2 ? faces.slice(0, 1) : faces.slice(at, at += sizes[i]));
          made.push(c.id);
        }
      }
      return { ...report, undo: sets.length ? 'mock-fex-1' : null };
    },
    undo: async () => {
      for (const id of made) await opts.api?.deleteCollection(id);
      made = [];
      return { removed: sets, edited: opts.edited ?? [] };
    },
  };
}
