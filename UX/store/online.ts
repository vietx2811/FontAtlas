// Online Sources: trạng thái chung (công tắc, thư mục tải, số liệu). BE là nguồn sự thật; FE chỉ hiển thị.
import { create } from 'zustand';
import { CmdError, type Api } from '../api';
import type { OnlineStatusDto } from '../api/onlineTypes';

type S = {
  status: OnlineStatusDto | null;
  /** null = chưa biết; false = bản chạy này chưa có lệnh (ẩn nhóm Nguồn trực tuyến). */
  supported: boolean | null;
  /** Tăng mỗi khi trạng thái họ có thể đã đổi (tải xong, gỡ…) để trang Google Fonts nạp lại. */
  rev: number;
  load(api: Api): Promise<void>;
  setEnabled(api: Api, on: boolean): Promise<void>;
  bump(): void;
};

export const useOnlineStore = create<S>((set, get) => ({
  status: null, supported: null, rev: 0,
  load: async api => {
    try { set({ status: await api.onlineStatus(), supported: true }); }
    catch (e) { set({ supported: e instanceof CmdError && e.code === 'unsupported' ? false : get().supported ?? false }); }
  },
  setEnabled: async (api, on) => { set({ status: await api.onlineSetEnabled(on) }); get().bump(); },
  bump: () => set(s => ({ rev: s.rev + 1 })),
}));
