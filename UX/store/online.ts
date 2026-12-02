// Online Sources: trạng thái chung (công tắc, danh mục, thư mục tải, số bản mới). BE là nguồn sự thật; FE chỉ hiển thị.
import { create } from 'zustand';
import { CmdError, type Api } from '../api';
import type { GfCatalogStatusDto, GfFolderDto } from '../api/onlineTypes';

type S = {
  status: GfCatalogStatusDto | null;
  folder: GfFolderDto | null;
  /** Không đọc được `gf_managed_folder` (khác với chưa hỗ trợ): chặn đổi thư mục. */
  folderError: boolean;
  /** Đường dẫn từ SettingsDto.gfManagedDir, chỉ để hiển thị khi chưa đọc được thư mục. */
  dirPath: string;
  /** Số họ đã tải có bản mới. */
  updates: number;
  /** null = chưa biết; false = bản chạy này chưa có lệnh (ẩn nhóm Nguồn trực tuyến). */
  supported: boolean | null;
  /** Tăng mỗi khi trạng thái họ có thể đã đổi (tải xong, gỡ…) để trang Google Fonts nạp lại. */
  rev: number;
  refreshing: boolean;
  load(api: Api): Promise<void>;
  /** `gf_catalog_refresh(false)`: BE tự giới hạn một lần/ngày. Gọi khi mở app và khi vào Online Sources; lỗi (ngoại tuyến, đang tắt) bị bỏ qua. */
  refresh(api: Api): Promise<void>;
  setEnabled(api: Api, on: boolean): Promise<void>;
  bump(): void;
};

export const useOnlineStore = create<S>((set, get) => ({
  status: null, folder: null, folderError: false, dirPath: '', updates: 0, supported: null, rev: 0, refreshing: false,
  load: async api => {
    try {
      const status = await api.gfCatalogStatus();
      set({ status, supported: true });
      // Chi tiết phụ: lỗi (vd đang tắt, ngoại tuyến) không làm mất cả mục.
      const [u, folder, cfg] = await Promise.all([api.gfUpdatesList().catch(() => null), api.gfManagedFolder().catch(() => null), api.getSettings().catch(() => null)]);
      // Không đọc được thư mục: KHÔNG đoán dung lượng/ghi được; chỉ hiện đường dẫn từ SettingsDto.gfManagedDir và chặn đổi thư mục.
      set(s => ({ updates: u ? u.length : s.updates, folder, folderError: folder === null, dirPath: folder?.path ?? cfg?.gfManagedDir ?? s.dirPath }));
    } catch (e) { set({ supported: e instanceof CmdError && e.code === 'unsupported' ? false : get().supported ?? false }); }
  },
  // `onlineSourcesEnabled` là field SettingsDto: đổi qua cơ chế cài đặt chung, rồi đọc lại trạng thái.
  refresh: async api => {
    if (get().refreshing) return;
    set({ refreshing: true });
    try {
      const before = get().status;
      const status = await api.gfCatalogRefresh(false);
      set({ status });
      if (status.repoCommit !== before?.repoCommit || status.familyCount !== before?.familyCount) get().bump(); // danh mục đổi → nạp lại danh sách và số bản mới
    } catch { /* ngoại tuyến / đang tắt: giữ danh mục cũ */ } finally { set({ refreshing: false }); }
  },
  setEnabled: async (api, on) => {
    await api.setSettings({ onlineSourcesEnabled: on });
    set({ status: await api.gfCatalogStatus() }); get().bump();
  },
  bump: () => set(s => ({ rev: s.rev + 1 })),
}));
