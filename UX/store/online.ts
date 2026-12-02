// Online Sources: trạng thái chung (công tắc, danh mục, thư mục tải, số bản mới). BE là nguồn sự thật; FE chỉ hiển thị.
import { create } from 'zustand';
import { CmdError, type Api } from '../api';
import type { GfCatalogStatusDto, GfFolderDto } from '../api/onlineTypes';

type S = {
  status: GfCatalogStatusDto | null;
  folder: GfFolderDto | null;
  /** Số họ đã tải có bản mới. */
  updates: number;
  /** null = chưa biết; false = bản chạy này chưa có lệnh (ẩn nhóm Nguồn trực tuyến). */
  supported: boolean | null;
  /** Tăng mỗi khi trạng thái họ có thể đã đổi (tải xong, gỡ…) để trang Google Fonts nạp lại. */
  rev: number;
  load(api: Api): Promise<void>;
  setEnabled(api: Api, on: boolean): Promise<void>;
  bump(): void;
};

export const useOnlineStore = create<S>((set, get) => ({
  status: null, folder: null, updates: 0, supported: null, rev: 0,
  load: async api => {
    try {
      const status = await api.gfCatalogStatus();
      set({ status, supported: true });
      // Chi tiết phụ: lỗi (vd đang tắt, ngoại tuyến) không làm mất cả mục.
      const [u, folder, cfg] = await Promise.all([api.gfUpdatesList().catch(() => null), api.gfManagedFolder().catch(() => null), api.getSettings().catch(() => null)]);
      // Chưa có gf_managed_folder (M3b): lấy đường dẫn từ SettingsDto.gfManagedDir (chỉ đọc), chưa biết dung lượng.
      set(s => ({ updates: u ? u.length : s.updates, folder: folder ?? (cfg?.gfManagedDir ? { path: cfg.gfManagedDir, writable: true, sizeBytes: 0 } : s.folder) }));
    } catch (e) { set({ supported: e instanceof CmdError && e.code === 'unsupported' ? false : get().supported ?? false }); }
  },
  // `onlineSourcesEnabled` là field SettingsDto: đổi qua cơ chế cài đặt chung, rồi đọc lại trạng thái.
  setEnabled: async (api, on) => {
    await api.setSettings({ onlineSourcesEnabled: on });
    set({ status: await api.gfCatalogStatus() }); get().bump();
  },
  bump: () => set(s => ({ rev: s.rev + 1 })),
}));
