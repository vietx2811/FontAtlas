// Sao lưu dữ liệu (Data backup). Hợp đồng do 05 đề xuất cho 02 (M4: backup_status / backup_now / backup_restore); thay bằng bindings khi có.

export type BackupEntryDto = {
  /** Khoá ổn định của bản sao lưu (tên file hoặc id). */
  id: string;
  /** Epoch ms. */
  createdAt: number;
  sizeBytes: number;
  /** 'manual' = bấm Sao lưu ngay; 'auto' = app tự sao lưu (trước khôi phục, trước nâng cấp…). */
  kind: 'manual' | 'auto';
};
export type BackupStatusDto = { backups: BackupEntryDto[]; /** Có sao lưu đang chạy. */ busy: boolean };
export type BackupRestoreDto = { /** Cần mở lại app để dùng dữ liệu đã khôi phục. */ restartRequired: boolean; /** Bản tự sao lưu trạng thái trước khi khôi phục. */ safetyId: string | null };
