// Số đếm chung "danh sách Pairing đã đổi" (tạo, đổi tên, xoá, nhân bản, thêm/bớt font). Mọi menu "Thêm vào Pairing" nạp lại theo số này,
// nên Pairing tạo ở Studio, thanh bên hay nơi khác đều có trong menu ngay lần mở sau.
import { create } from 'zustand';
import type { Api } from '../api';

export const usePairingsRev = create<{ rev: number; bump(): void }>(set => ({ rev: 0, bump: () => set(s => ({ rev: s.rev + 1 })) }));

const WRITES = new Set(['createCase', 'updateCase', 'deleteCase', 'restoreCase', 'duplicateCase', 'addToCase', 'removeFromCase']);

/** Bọc Api: mỗi lệnh ghi Pairing thành công thì tăng `pairingsRev` (một chỗ, phủ mọi nơi gọi). */
export function withPairingsRev<T extends Api>(api: T): T {
  return new Proxy(api, {
    get(t, k, r) {
      const v = Reflect.get(t, k, r);
      if (typeof v !== 'function' || !WRITES.has(String(k))) return v;
      return async (...a: unknown[]) => {
        const out = await (v as (...x: unknown[]) => unknown).apply(t, a);
        usePairingsRev.getState().bump();
        return out;
      };
    },
  }) as T;
}
