// Online Sources (Google Fonts + Adobe Fonts, chỉ đọc). Hợp đồng do 02 đề xuất (2026-12-02), camelCase; khi 02 xuất bindings ts-rs
// thì thay file này bằng kiểu sinh ra (giữ nguyên tên trường).

export type GfCategoryDto = 'sans-serif' | 'serif' | 'display' | 'handwriting' | 'monospace';
/** Trạng thái một họ Google Fonts. */
export type GfStateDto = 'notDownloaded' | 'downloaded' | 'active' | 'updateAvailable';

export type GfFamilyDto = {
  family: string;
  category: GfCategoryDto;
  designers: string[];
  /** 'OFL' | 'Apache' | 'UFL' (chuỗi từ kho). */
  license: string;
  /** Mã trục, vd 'wght', 'wdth'. Rỗng = font tĩnh. */
  axes: string[];
  /** Có 'vietnamese' nếu đủ ký tự tiếng Việt. */
  subsets: string[];
  styleCount: number;
  state: GfStateDto;
  /** Có bản mới (cờ riêng: họ ĐANG BẬT vẫn có thể có bản mới). Thiếu = suy từ state 'updateAvailable'. */
  updateAvailable?: boolean;
  /** Có bản cùng họ trong Thư mục máy (PostScript + version): kích hoạt dùng bản local. */
  localCopy: boolean;
};

export type GfSearchDto = {
  query?: string;
  category?: GfCategoryDto[];
  subsets?: string[];
  vietnamese?: boolean;
  /** Trục bắt buộc có (AND). */
  axes?: string[];
  license?: string;
  state?: GfStateDto[];
  /** Tag Google Fonts (đường dẫn): hoặc trong nhóm, và giữa các nhóm. */
  tags?: string[];
  sort?: 'name' | 'dateAdded';
  offset: number;
  limit: number;
};
export type GfSearchPageDto = { total: number; items: GfFamilyDto[] };

export type GfCatalogStatusDto = {
  /** Có danh mục dùng được (đã lấy hoặc còn bản lưu). */
  available: boolean;
  repoCommit: string | null;
  /** Epoch ms lần lấy gần nhất; null = chưa từng. */
  fetchedAt: number | null;
  familyCount: number;
  /** Số họ trong danh mục có ít nhất một tag Google Fonts. */
  taggedFamilies: number;
  offline: boolean;
  /** Công tắc `online_sources_enabled`. Tắt = không gọi mạng. */
  enabled: boolean;
};

export type GfStyleDto = { name: string; weight: number; italic: boolean };
export type GfProvenanceDto = { repoCommit: string; url: string; sha256: string; date: number };
export type GfDetailDto = { family: string; styles: GfStyleDto[]; provenance: GfProvenanceDto | null };

export type GfPreviewDto = { family: string; /** URL nạp được bằng FontFace (đã đổi từ đường dẫn cache). */ url: string };
export type GfRemoveDto = { trashed: number; undoToken: string };
export type GfUpdateDto = { family: string; fromCommit: string; toCommit: string };
export type GfFolderDto = { path: string; writable: boolean; sizeBytes: number };

/** `gf_auto_recent`: họ vừa được tải + bật tự động (file thiết kế cần) và chưa hoàn tác. */
export type GfAutoFetchedDto = { family: string; faceCount: number };
/** `gf_auto_undo`: số face đã tắt (gọi lần hai trả 0). File tải về được giữ. */
export type GfUndoDto = { undone: number };

export type AdobeAvailabilityDto = 'installed' | 'adobeAppsOnly';
/** Một họ Adobe Fonts đã thêm trong Creative Cloud (chỉ siêu dữ liệu). `styles` = đã cài vào máy (CoreText);
 * `appsOnlyStyles` = tên kiểu chỉ app Adobe dùng được. */
export type AdobeFamilyDto = { family: string; availability: AdobeAvailabilityDto; styles: Array<{ postScriptName: string; style: string }>; appsOnlyStyles: string[] };
/** `adobe_fonts_list` / `adobe_fonts_refresh`: danh sách + còn đang đọc hay không. */
export type AdobeStateDto = { families: AdobeFamilyDto[]; scanning: boolean };
