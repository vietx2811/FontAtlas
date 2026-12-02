// Library (spec 2026-12-02-library-design.md). Hợp đồng do 05 đề xuất cho 02 (CHỜ bindings ts-rs; giữ tên trường khi thay).

/** Trạng thái bản Library của một face: đã có / đang chép nền / chưa có. */
export type LibraryStateDto = 'in' | 'copying' | 'none';

export type LibraryStatusDto = {
  /** Id nguồn kind 'library' (luôn có, đứng đầu Sidebar). */
  sourceId: number;
  path: string;
  writable: boolean;
  sizeBytes: number;
  fontCount: number;
  freeBytes: number;
  /** Vị trí nằm trong thư mục đồng bộ đám mây: cảnh báo. */
  cloudWarning: 'icloud' | 'google_drive' | 'dropbox' | 'onedrive' | null;
};

export type LibraryLocationCheckDto = { writable: boolean; freeBytes: number; cloudWarning: LibraryStatusDto['cloudWarning'] };
export type LibrarySyncPreviewDto = { toCopy: number; alreadyThere: number; bytes: number; freeBytes: number };
/** Thả file font: `queued` file được chép nền (taskId; '' nếu không có gì), `alreadyInLibrary` file trùng hash đã có (không chép). */
export type LibraryImportDto = { taskId: string; queued: number; alreadyInLibrary: number };
/** Thả thư mục: "watch" = theo dõi (mặc định), "copy" = chép vào Library (không tạo thư mục theo dõi). */
export type FolderDropChoice = 'watch' | 'copy';
