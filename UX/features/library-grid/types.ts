import type { AnatomyFilterDto, AnatomyGroupDto, LangBadgeDto, LangFilterDto, PersonalityDimDto, RawAxisRangeDto } from '../../bindings';
// Kiểu dữ liệu lưới thư viện — gương fontatlas-store (serde camelCase) trên dev/mvp.

export type FaceQuery = {
  rawAxisRanges?: RawAxisRangeDto[];
  text?: string; vi?: 'full' | 'supported'; license?: string[];
  variable?: boolean; italic?: boolean; sourceIds?: number[];
  favoritesOnly?: boolean; collectionId?: number; tagIds?: number[];
  includeMissing?: boolean; sort?: 'family' | 'weight' | 'added' | 'released' | 'file_created' | 'sincerity' | 'excitement' | 'competence' | 'sophistication' | 'ruggedness' | 'match';
  descending?: boolean; offset?: number; limit?: number;
  /** 6a (b2cc0fd): chỉ các face này, ≤ 2000; sort='match' giữ thứ tự đưa vào. Dùng cho "Gần đây"/"Đang bật". */
  faceKeys?: Array<{ hashHex: string; faceIndex: number }>;
  /** D1 (feat/classify): lọc theo phân loại hiệu lực; OR trong nhóm, AND giữa hai nhóm. */
  classes?: string[]; subclasses?: string[]; traits?: string[];
  /** Taxonomy v2: `classes`/`subclasses` khớp cả class PHỤ (hybrid) của phân loại tự động; mặc định chỉ class chính. */
  includeSecondary?: boolean;
  /** Taxonomy v2: bỏ nhãn dưới CONF_MIN (0.88); ghi đè của người dùng luôn tự tin; `minConfidence` (0–1) nâng ngưỡng thêm. */
  confidentOnly?: boolean; minConfidence?: number;
  /** Mặc định (false) `classes` khớp class chính HOẶC `likely` ("có lẽ Serif/Script"); true = chỉ class chính (bỏ các font "có lẽ"). */
  certainOnly?: boolean;
  /** 0.3.0 (Hyperglot): lọc ngôn ngữ; `all` = đủ mọi ngôn ngữ (mặc định), `any` = ít nhất một; `badgeLang` = ngôn ngữ trên thẻ (mặc định vie). */
  langs?: LangFilterDto[]; langMode?: 'all' | 'any'; badgeLang?: string;
  /** 0.3.0 (advanced filters): usWeightClass 100–900 / usWidthClass 1–9, khoảng đóng. `varAxisMatch` (mặc định bật cả hai): font Variable khớp khi dải trục wght/wdth giao khoảng. */
  weightClass?: [number, number]; widthClass?: [number, number]; varAxisMatch?: { wght: boolean; wdth: boolean };
  /** 0.3.0 (R3): true = `queryFaces` xếp theo nhóm family (mỗi family liền nhau, thứ tự nhóm theo `sort`/`descending`); `familyGroups(q)` trả khoảng của từng nhóm. */
  groupByFamily?: boolean;
  /** anatomy2: chỉ đặc trưng đã qua gold (xem lệnh `anatomy_facets`); OR giữa mã, AND giữa đặc trưng. */
  anatomy?: AnatomyFilterDto[];
  /** 'family': bộ lọc anatomy khớp khi family có ≥ 1 kiểu khớp; `anatomyFacets` đếm family. Mặc định 'face'. */
  anatomyGroup?: AnatomyGroupDto;
  /** Tag Google Fonts (đường dẫn): hoặc trong nhóm, và giữa các nhóm. Đếm: lệnh `gf_tag_facets`. */
  gfTags?: string[];
  /** Khoá hãng chữ / người thiết kế: OR trong nhóm, AND giữa hai nhóm; '' = không rõ. Danh sách: lệnh `maker_facets`. */
  foundries?: string[]; designers?: string[];
  /** Tính cách (Aaker): chỉ face đạt mức Cao ở MỌI chiều chọn. Đếm: lệnh `personality_facets`. */
  personality?: PersonalityDimDto[];
  /** 0.8.0 (bộ lọc nhóm kiểu): thẻ OpenType GSUB/GPOS (`otMode` all mặc định | any), font màu, định dạng file (OR), số kiểu của family [min, max]. Đếm: lệnh `filter_facets`. */
  otFeatures?: string[]; otMode?: 'all' | 'any'; color?: boolean; formats?: string[]; styleCount?: [number, number];
};

export type FaceRow = {
  faceId: number; hashHex: string; faceIndex: number; family: string;
  subfamily: string | null; fullName: string | null;
  weightClass: number | null; widthClass: number | null;
  isItalic: boolean; isVariable: boolean; viStatus: string;
  supportsVi: boolean; viMissing: number; licenseClass: string;
  path: string | null; fileSize: number; missing: boolean;
  /** Chỉ còn placeholder trên ổ cloud (OneDrive/iCloud…): chưa tải về máy. */
  onCloudOnly: boolean;
  isFavorite: boolean; addedAt: number;
  /** Library: 'in' đã có bản Library, 'copying' đang chép nền, 'none' chưa có. Thiếu = BE chưa hỗ trợ (coi như 'in', không hiện dấu). */
  libraryState?: 'in' | 'copying' | 'none';
  /** R2: năm phát hành ƯỚC LƯỢNG (copyright > head.created > head.modified; độ tin cậy trung bình-thấp); null = không rõ. */
  releaseYear: number | null; /** 'copyright' | 'head_created' | 'head_modified' */ releaseYearSource: string | null;
  /** R2: ngày tạo file sớm nhất (ms); độ tin cậy thấp. `cloud_sync` = file ổ cloud, có thể là lúc đồng bộ. */
  fileCreatedAt: number | null; /** 'disk' | 'cloud_sync' */ fileCreatedSource: string | null;
  /** Chỉ báo ngôn ngữ trên thẻ (thay −N); null khi mã ngôn ngữ lạ. */
  langBadge: LangBadgeDto | null;
  /** ISO 15924 chữ viết font phủ đủ để vẽ chữ mẫu; vắng = chưa tính (đừng báo thiếu). */
  scripts?: string[];
  /** "serif" | "script" khi class là uncertain mà máy đoán ≥ 0.80; hiện "Serif ?" + tooltip (không phần trăm). Ghi đè của người dùng thì không có. */
  likely?: string;
};

export type FacePage = { total: number; offset: number; items: FaceRow[] };
export type GridQuery = Omit<FaceQuery, 'offset' | 'limit'>;

export class ContractError extends Error {}

type Kind = 'number' | 'string' | 'boolean' | 'string|null' | 'number|null' | 'object|null';
// Record<keyof FaceRow, …> buộc bảng đủ khoá: thêm trường vào FaceRow mà quên ở đây là lỗi tsc.
// `libraryState` là trường TUỲ CHỌN (Library, chờ 02): có thì phải là 'in' | 'copying' | 'none'.
const ROW_SCHEMA: Record<Exclude<keyof FaceRow, 'libraryState' | 'scripts' | 'likely'>, Kind> = {
  faceId: 'number', hashHex: 'string', faceIndex: 'number', family: 'string',
  subfamily: 'string|null', fullName: 'string|null',
  weightClass: 'number|null', widthClass: 'number|null',
  isItalic: 'boolean', isVariable: 'boolean', viStatus: 'string',
  supportsVi: 'boolean', viMissing: 'number', licenseClass: 'string',
  path: 'string|null', fileSize: 'number', missing: 'boolean', onCloudOnly: 'boolean',
  isFavorite: 'boolean', addedAt: 'number', langBadge: 'object|null',
  releaseYear: 'number|null', releaseYearSource: 'string|null', fileCreatedAt: 'number|null', fileCreatedSource: 'string|null',
};

function matches(v: unknown, kind: Kind): boolean {
  const [base, nullable] = kind.split('|');
  return (nullable === 'null' && v === null) || typeof v === base;
}

/** Đọc một FaceRow từ JSON của backend; sai hợp đồng → ContractError kèm đường dẫn trường. */
export function parseFaceRow(x: unknown, path = ''): FaceRow {
  if (typeof x !== 'object' || x === null) throw new ContractError(`${path || 'row'}: expected object`);
  const o = x as Record<string, unknown>;
  for (const [k, kind] of Object.entries(ROW_SCHEMA) as Array<[keyof typeof ROW_SCHEMA, Kind]>) {
    if (!(k in o)) throw new ContractError(`${path}${k}: missing`);
    if (!matches(o[k], kind)) throw new ContractError(`${path}${k}: expected ${kind}`);
  }
  if ('libraryState' in o && o.libraryState !== 'in' && o.libraryState !== 'copying' && o.libraryState !== 'none') throw new ContractError(`${path}libraryState: expected in|copying|none`);
  for (const k of Object.keys(o)) {
    if (!(k in ROW_SCHEMA) && k !== 'libraryState' && k !== 'scripts' && k !== 'likely' && k !== 'similarity') throw new ContractError(`${path}unexpected key ${k}`);
  }
  if ('similarity' in o && typeof o.similarity !== 'number') throw new ContractError(`${path}similarity: expected number`); // similar_faces: điểm 0–1, api/tauri.ts đọc lại từ bản thô
  if ('scripts' in o && !(Array.isArray(o.scripts) && o.scripts.every(s => typeof s === 'string'))) throw new ContractError(`${path}scripts: expected string[]`);
  if ('likely' in o && typeof o.likely !== 'string') throw new ContractError(`${path}likely: expected string`);
  return o as FaceRow;
}

export function parseFacePage(x: unknown): FacePage {
  if (typeof x !== 'object' || x === null) throw new ContractError('page: expected object');
  const o = x as Record<string, unknown>;
  if (typeof o.total !== 'number') throw new ContractError('total: expected number');
  if (typeof o.offset !== 'number') throw new ContractError('offset: expected number');
  if (!Array.isArray(o.items)) throw new ContractError('items: expected array');
  return { total: o.total, offset: o.offset, items: o.items.map((it, i) => parseFaceRow(it, `items[${i}].`)) };
}

export const PX_BUCKETS = [32, 48, 64, 96] as const;
export type PxBucket = typeof PX_BUCKETS[number];
export const DEFAULT_SAMPLE = 'Hamburgefonts Ăn phở';

/** Một nửa canvas Rust (ảnh 2×): W = 13·px, H = ⌊7·px/3⌋. */
export function cssSize(px: PxBucket): { width: number; height: number } {
  return { width: (13 * px) / 2, height: Math.floor((7 * px) / 3) / 2 };
}

/** Bề rộng tối thiểu của ô theo cỡ chữ mẫu (Plan 6b T6): 140 + size × 2.6 px. */
export const cellMinWidth = (fontSize: number): number => 140 + fontSize * 2.6;

/** Bucket ảnh gần nhất với cỡ hiển thị: ảnh vẽ ở px trên canvas 2× nên cỡ css = px/2. */
export function bucketFor(fontSize: number): PxBucket {
  return PX_BUCKETS.reduce((best, b) => (Math.abs(b - 2 * fontSize) < Math.abs(best - 2 * fontSize) ? b : best));
}

/**
 * Hộp ảnh hiển thị: co ảnh bucket về cỡ chữ người dùng chọn, GIỮ NGUYÊN tỉ lệ của PNG (rộng 13·px, cao ⌊7·px/3⌋).
 * Không làm tròn từng chiều để tỉ lệ không lệch; khung chứa sẽ cắt phần tràn chứ không bóp ảnh.
 */
export function previewBox(px: PxBucket, fontSize: number, w: WBucket = 10): { width: number; height: number } {
  const width = (13 * fontSize * w) / 10; // bậc w kéo ảnh rộng thêm w/10 lần (nhiều chữ hơn, cùng cỡ chữ); cao không đổi
  return { width, height: (13 * fontSize * Math.floor((7 * px) / 3)) / (13 * px) };
}

/** Bậc bề rộng ảnh Rust (phần mười của 13·px): chỉ Danh sách dùng >10 để chữ mẫu phủ tới mép phải. */
export const W_BUCKETS = [10, 15, 20, 30] as const;
export type WBucket = typeof W_BUCKETS[number];
/** Phần của dòng Danh sách không thuộc chữ mẫu: đệm hai bên + cột thông tin + khoảng cách (css px, ước lượng thiên về dư chỗ). */
export const LIST_SPEC_CHROME = 330;
/** Bậc nhỏ nhất mà ảnh hiển thị (13·cỡ chữ·w/10) còn phủ được `specWidth`; trần 30. */
export function wBucketFor(fontSize: number, specWidth: number): WBucket {
  return W_BUCKETS.find(w => (13 * fontSize * w) / 10 >= specWidth) ?? 30;
}

/** Phần cố định của thẻ lưới (bề mặt chung): đầu (dòng tên + dòng info) 50 + lề dưới và đệm 24. */
export const CARD_CHROME_H = 74;
/** Chiều cao thẻ lưới theo cỡ chữ mẫu: vùng chữ mẫu = hộp ảnh + 6. Cỡ 42 → 178 (thẻ family cũ). */
export type CardDensity = 'compact' | 'comfortable';
/** Gọn: đầu hai dòng (42) + lề dưới; vùng mẫu = 1,8 em (đủ dấu tiếng Việt chồng và nét xuống), phần đệm thừa của ảnh bị cắt. */
export const CARD_COMPACT_CHROME_H = 50;
/** Hàng tag riêng dưới chữ mẫu (góc dưới trái): 16px + lề dưới bằng lề trên của đầu thẻ (--pad-t: 12 thoáng, 7 gọn, trừ 6 đã có sẵn). Thẻ nào cũng chừa chỗ, để lưới đều nhau dù thẻ không có tag. */
export const CARD_TAG_ROW_H: Record<CardDensity, number> = { comfortable: 22, compact: 17 };
export const cardHeight = (px: PxBucket, fontSize: number, density: CardDensity = 'comfortable'): number =>
  (density === 'compact' ? Math.ceil(CARD_COMPACT_CHROME_H + fontSize * 1.6) : Math.ceil(CARD_CHROME_H + previewBox(px, fontSize).height + 6)) + CARD_TAG_ROW_H[density];

/** Vị trí dải chữ nhìn thấy trong ảnh preview, theo tỉ lệ chiều cao ảnh: đỉnh chữ hoa (cap-height) và baseline.
 *  Đo trên ảnh thật: ảnh chừa ascender/descender nên dải này nằm TRÊN tâm hộp ảnh. */
export const SAMPLE_CAP_TOP = 0.24;
export const SAMPLE_BASELINE = 0.56;
/** Padding đều trên/dưới dải chữ mỗi dòng Danh sách (css px) và chiều cao tối thiểu để chứa cụm info hai tầng. */
export const LIST_PAD = 18;
export const LIST_MIN_H = 56;
/** Dòng Danh sách: cao = dải chữ + padding đều; `shift` dịch ảnh (đang căn giữa khung) để tâm dải chữ trùng tâm dòng, cụm info cũng căn giữa trên trục đó. */
export function listRowMetrics(px: PxBucket, fontSize: number, w: WBucket = 10, m?: { baseline: number; capTop: number }): { rowHeight: number; shift: number } {
  const box = previewBox(px, fontSize, w).height;
  const band = (SAMPLE_BASELINE - SAMPLE_CAP_TOP) * box;
  // Chiều cao dòng luôn theo xấp xỉ (ảo hoá cuộn cần chiều cao cố định theo chỉ số); chỉ phần dịch ảnh dùng số đo thật của từng ảnh.
  const center = m ? (m.baseline + m.capTop) / 2 : (SAMPLE_CAP_TOP + SAMPLE_BASELINE) / 2;
  return { rowHeight: Math.ceil(Math.max(LIST_MIN_H, band + 2 * LIST_PAD)), shift: (0.5 - center) * box };
}
