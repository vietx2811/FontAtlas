// Online Sources (Google Fonts + Adobe Fonts, chỉ đọc). Kiểu TẠM do 05 viết theo spec 2026-12-02-online-sources-design.md;
// khi 02 chốt command thì thay bằng kiểu ts-rs trong UX/bindings (giữ nguyên tên trường nếu được).

export type GfCategoryDto = 'sans-serif' | 'serif' | 'display' | 'handwriting' | 'monospace';
/** Trạng thái một họ Google Fonts: chưa tải / đã tải (chưa bật) / đang bật / có bản mới (đã tải). */
export type GfStateDto = 'remote' | 'downloaded' | 'active' | 'update';
export type GfLicenseDto = 'OFL' | 'Apache' | 'UFL';

export type GfFamilyDto = {
  family: string;
  category: GfCategoryDto;
  license: GfLicenseDto;
  designers: string[];
  /** Mã trục, vd 'wght', 'wdth'. Rỗng = font tĩnh. */
  axes: string[];
  vietnamese: boolean;
  styles: number;
  state: GfStateDto;
  /** Có bản cùng họ trong Thư mục máy (khớp PostScript + version): kích hoạt dùng bản local. */
  local: boolean;
};

export type GfQueryDto = {
  search?: string;
  categories?: GfCategoryDto[];
  /** Trục bắt buộc có (AND). */
  axes?: string[];
  vietnamese?: boolean;
  states?: GfStateDto[];
  sort?: 'name' | 'popular' | 'recent';
  offset: number;
  limit: number;
};
export type GfPageDto = { total: number; offset: number; rows: GfFamilyDto[] };

export type OnlineStatusDto = {
  /** Công tắc "Dùng nguồn trực tuyến". Tắt = không gọi mạng. */
  enabled: boolean;
  /** Thư mục tải về (kho nội bộ). */
  managedDir: string;
  catalogFamilies: number;
  /** Epoch ms lần lấy danh mục gần nhất; null = chưa có (offline lần đầu). */
  catalogAt: number | null;
  offline: boolean;
  /** Số họ đã tải có bản mới. */
  updates: number;
  downloaded: number;
};

/** Một họ Adobe Fonts mà Creative Cloud đã bật (chỉ siêu dữ liệu). */
export type AdobeFamilyDto = { family: string; styles: number };

export type OnlineJobDto = { jobId: string; family: string; kind: 'download' | 'update' };
export type GfRemoveDto = { family: string; trashed: number; undoToken: string };
export type GfMoveDirDto = { dir: string; moved: number };
