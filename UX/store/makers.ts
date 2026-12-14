// Tên hiển thị của hãng chữ / người thiết kế đã thấy: chip bộ lọc chỉ giữ khoá.
import { create } from 'zustand';
import type { MakerCountDto, MakerKindDto } from '../bindings';

type State = { names: Record<string, string>; remember(kind: MakerKindDto, rows: readonly Pick<MakerCountDto, 'key' | 'name'>[]): void };

export const useMakersStore = create<State>(set => ({
  names: {},
  remember: (kind, rows) => set(s => ({ names: { ...s.names, ...Object.fromEntries(rows.filter(r => r.key).map(r => [`${kind}:${r.key}`, r.name])) } })),
}));
