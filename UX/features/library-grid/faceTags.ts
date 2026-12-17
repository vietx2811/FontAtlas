import type { FaceRow } from './types';

type Key = Pick<FaceRow, 'hashHex' | 'faceIndex'>;
type Tag = { id: number; name: string; source?: string };

/** Nguồn tag cho thẻ kiểu đơn (FaceRow không mang tag). Một bản = một vòng đời dữ liệu: đổi tag/nội dung thì Library tạo bản mới. */
export type FaceTagSource = { tagsOf(row: Key): Promise<readonly Tag[]>; filtered: ReadonlySet<number> };

/** Gộp các lần hỏi cùng một face (cuộn lên xuống, nhiều thẻ cùng mở) thành một lệnh. */
export function createFaceTagSource(api: { tagsOf(f: { hashHex: string; faceIndex: number }): Promise<readonly Tag[]> }, filtered: ReadonlySet<number>): FaceTagSource {
  const cache = new Map<string, Promise<readonly Tag[]>>();
  return {
    filtered,
    tagsOf(row) {
      const k = `${row.hashHex}:${row.faceIndex}`;
      let p = cache.get(k);
      if (!p) { p = api.tagsOf({ hashHex: row.hashHex, faceIndex: row.faceIndex }); cache.set(k, p); p.catch(() => cache.delete(k)); }
      return p;
    },
  };
}
