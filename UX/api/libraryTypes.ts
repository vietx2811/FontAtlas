// Library (spec 2026-12-02-library-design.md). Hợp đồng do 05 đề xuất cho 02 (CHỜ bindings ts-rs; giữ tên trường khi thay).

/** Trạng thái bản Library của một face: đã có / đang chép nền / chưa có. */
export type LibraryStateDto = 'in' | 'copying' | 'none';

/** `library_status`: hàng đợi chép nền của Library (BE tự nhường khi có tải Google / kích hoạt). */
export type LibraryQueueDto = { pending: number; copying: number; failed: number; bytesPending: number; paused: boolean; diskLow: boolean };
export type LibraryStatusDto = {
  /** Id nguồn kind 'library'. */
  sourceId: number;
  fontCount: number;
  freeBytes: number;
  path: string;
  writable: boolean;
  /** Vị trí nằm trong thư mục đồng bộ đám mây: 'icloud' | 'google_drive' | 'dropbox' | 'one_drive' | … (chuỗi lạ vẫn cảnh báo). */
  cloudWarning: string | null;
  sizeBytes: number;
  queue: LibraryQueueDto;
};
/** `library_queue_add`: `needsConfirmBytes` có giá trị = lô > 2 GB, CHƯA xếp gì: hỏi người dùng rồi gọi lại với confirmed=true. */
export type LibraryEnqueueDto = { queued: number; already: number; unavailable: number; bytes: number; needsConfirmBytes: number | null };

export type LibraryLocationCheckDto = { writable: boolean; freeBytes: number; cloudWarning: string | null };
export type LibrarySyncPreviewDto = { toCopy: number; alreadyThere: number; bytes: number; freeBytes: number };
/** `library_adopt_preview`: dùng thư mục Organized Library hiện có làm Library. `problem`: 'not_configured' | 'library_not_empty' | 'busy'. */
export type LibraryAdoptPreviewDto = { available: boolean; problem: string | null; libraryDir: string | null; files: number; moves: number };
/** `library_adopt_organized`: hoàn tác bằng organizedResortUndo(batchId). */
export type LibraryAdoptResultDto = { batchId: number; moved: number; failed: number };
/** Thả file font: `queued` file được chép nền (taskId; '' nếu không có gì), `alreadyInLibrary` file trùng hash đã có (không chép). */
export type LibraryImportDto = { taskId: string; queued: number; alreadyInLibrary: number };
/** Thả thư mục: "watch" = theo dõi (mặc định), "copy" = chép vào Library (không tạo thư mục theo dõi). */
export type FolderDropChoice = 'watch' | 'copy';
