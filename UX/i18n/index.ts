/** Từ điển chuỗi giao diện (vi). Mọi chuỗi mới đi qua khoá; thuật ngữ font giữ tiếng Anh, chú giải để ở khoá `*.gloss`. */
import { TERM_GLOSS } from './terms';
import { COMPARE_V2 } from './compareV2';
import { ACTIVATION_I18N } from './activation';
import { CLOUD_I18N } from './cloud';
import { REPLACE_I18N } from './replace';
import { VFPAIR_I18N } from './vfpair';
import { ONBOARDING_I18N } from './onboarding';
import { FILTER_I18N, FILTER_I18N_2, FILTER_I18N_3, FILTER_I18N_4, FILTER_I18N_5 } from './filter';
import { DESK_I18N } from './desk';
import { VIEW_I18N } from './view';
import { FAMILY_I18N } from './familyCard';
import { DUP_I18N } from './dup';
import { AUTO_I18N } from './auto';
import { AI_I18N } from './ai';
import { ONLINE_I18N } from './online';
import { LIBUI_I18N } from './libui';
import { BACKUP_I18N } from './backup';
import { LIBRARY_I18N } from './library';
import { ERR_I18N } from './err';
import { SETTINGS_I18N } from './settings';
import { DETAIL_I18N } from './detail';
import { UI_I18N } from './ui';
import { FACES_I18N } from './faces';
import { GF_TAGS_I18N } from './gfTags';
import { PERSONALITY_I18N } from './personality';
import { SMART_I18N } from './smart';
import { FEX_I18N } from './fex';
import { MAKERS_I18N } from './makers';
import { SIDEBAR_I18N } from './sidebar';
import { NOTIF_I18N } from './notif';
import { getLocale, formatNumber } from './locale';
import { platformText } from './platformText';
import { en } from './en';
import { EN_ONE } from './en/plural';
export { EN_ONE };
export { getLocale, setLocale, useLocale, chooseLocale, initLocale, resolveLocale, hasChosenThisSession, formatNumber, formatDecimal, formatDate, localeTag, type Locale } from './locale';

/** Khoá khai báo trực tiếp ở đây (các nhóm còn lại nằm trong file riêng). */
export const MAIN_I18N = {
  'anat.rawValue': 'Giá trị gốc: {v}', 'anat.failed': 'Không đo được', 'anat.unmeasured': 'Chưa đo', 'anat.reasonUnknown': 'không rõ lý do', 'anat.noData': 'Chưa có dữ liệu', 'anat.noRaw': 'Chưa có số đo', 'anat.estimated': 'Ước lượng',
  'anat.percentileTip': 'Vị trí so với tập tham chiếu; không phải độ tin cậy', 'anat.hxgAria': 'Glyph Hxg với đường chữ hoa, chiều cao x và đường nền',
  'anat.guides.mismatch': 'Số đo analyzer khác hình hiển thị', 'anat.guides.mismatchTip': 'Analyzer: cap {capA} · x {xA} em — hình hiển thị: cap {capI} · x {xI} em', 'anat.guides.unavailable': 'Chưa nạp được font để minh hoạ đường kẻ',
  'settings.title': 'Cài đặt',
  'filter.vi.full': 'Đủ dấu', 'filter.vi.supported': 'Có dấu cơ bản', 'filter.vi.clear': 'Bỏ',
  'filter.license.ofl': 'OFL', 'filter.license.apache': 'Apache', 'filter.license.other': 'Khác / thương mại', 'filter.license.unknown': 'Chưa rõ',
 
  'filter.favorites': 'Yêu thích', 'filter.variable': 'Variable', 'filter.variable.gloss': 'font biến thiên theo trục',
  'filter.italic': 'Italic', 'filter.italic.gloss': 'chữ nghiêng',
  'class.serif': 'Serif', 'class.sans': 'Sans', 'class.mono': 'Mono', 'class.script': 'Script', 'class.slab': 'Slab', 'class.handwriting': 'Handwriting', 'class.display': 'Display', 'class.blackletter': 'Blackletter', 'class.symbol': 'Symbol', 'class.uncertain': 'Uncertain', 'class.unclassified': 'Unclassified',
  'class.serif.gloss': 'có chân', 'class.sans.gloss': 'không chân', 'class.mono.gloss': 'cùng độ rộng', 'class.script.gloss': 'chữ viết nối nét', 'class.slab.gloss': 'chân vuông dày', 'class.handwriting.gloss': 'chữ viết tay, các chữ rời nhau', 'class.display.gloss': 'cấu trúc đặc biệt, cỡ lớn', 'class.blackletter.gloss': 'chữ Gothic', 'class.symbol.gloss': 'ký hiệu', 'class.uncertain.gloss': 'chưa đủ chắc', 'class.unclassified.gloss': 'chưa phân tích',
  'class.edited': 'Đã sửa', 'class.auto': 'Về tự động', 'class.maybe': 'có lẽ là {label}', 'class.likely': 'Có lẽ là {label}', 'class.machine': 'Máy nghĩ: {label}', 'gft.class': 'Theo tag Google Fonts · Máy nghĩ: {label}', 'gft.personality': 'Nguồn: tag Google Fonts', 'class.menu': 'Đổi phân loại',
  'class.error': 'Không đổi được phân loại: {msg}',
  'class.signal.measure': 'Số đo', 'class.signal.panose': 'Panose', 'class.signal.os2_class': 'OS/2 class', 'class.signal.name': 'Tên font', 'class.signal.cmap': 'cmap', 'class.signal.other': 'Dấu hiệu khác', 'class.signal.post': 'post',
  'class.usage.text': 'Text', 'class.usage.display': 'Headline', 'class.usage.ui': 'UI',
  'class.usage.text.gloss': 'đoạn văn', 'class.usage.display.gloss': 'tiêu đề cỡ lớn', 'class.usage.ui.gloss': 'giao diện',
  'class.secondary': 'Có thể cũng là {label}', 'class.tip.conf': 'Độ chắc {pct}%', 'class.tip.usage': 'Dùng cho: {usage}',
  'class.sig.spacing_tiny': 'Chữ đứng rất sát nhau',
  'class.sig.spacing_small': 'Chữ đứng khá sát nhau',
  'class.sig.slant': 'Nghiêng {a}°',
  'class.sig.slant_mild': 'Hơi nghiêng ({a}°)',
  'class.sig.connect_high': '{a}% chữ a–z nối liền nét',
  'class.sig.connect_mid': '{a}% chữ a–z chạm hai mép (gần như nối nét)',
  'class.sig.bounce_high': 'Chữ nhảy lên xuống mạnh so với dòng kẻ',
  'class.sig.bounce_mid': 'Chữ nhảy lên xuống so với dòng kẻ',
  'class.sig.bounce_slight': 'Chữ hơi nhấp nhô nhẹ so với dòng kẻ (thường chỉ là độ vọt của nét tròn)',
  'class.sig.xheight_low': 'Chữ thường thấp ({a} em)',
  'class.sig.xheight_high': 'Chữ thường rất cao ({a} em)',
  'class.sig.contrast_high': 'Nét dày mỏng chênh lệch rõ ({a}×)',
  'class.sig.stem_heavy': 'Nét rất đậm',
  'class.sig.stem_thin': 'Nét rất mảnh',
  'class.sig.width_narrow': 'Chữ hẹp',
  'class.sig.width_wide': 'Chữ rất rộng',
  'class.sig.foot_odd': 'Chân chữ khác thường',
  'class.sig.width_even_low': 'Bề rộng các chữ gần như bằng nhau',
  'class.sig.width_even': 'Mọi chữ a–z cùng một bề rộng',
  'class.sig.aperture_closed': 'Miệng chữ khép kín ({a}°)',
  'class.sig.stress_tilted': 'Trục dày mỏng bị nghiêng ({a}°)',
  'class.sig.slant_tight': 'Nghiêng mạnh và chữ rất sát nhau (kiểu chữ nối)',
  'class.sig.foot_large': 'Có chân chữ (serif) rõ',
  'class.sig.foot_one_sided': 'Chỉ có đuôi một phía ở chữ l, không phải chân serif',
  'class.sig.foot_low': 'Chân chữ phẳng, không có serif',
  'class.sig.foot_mid_plain': 'Chân chữ nhỏ, không loe, không có cờ trên',
  'class.sig.foot_low_head': 'Chân phẳng nhưng đầu chữ có cờ nhỏ',
  'class.sig.foot_sharp': 'Chân chữ nhọn, có cờ và loe',
  'class.sig.foot_small': 'Chân chữ (serif) nhỏ',
  'topbar.group': 'Ghép cặp / So sánh', 'topbar.pair': 'Ghép cặp', 'topbar.pairThese': 'Ghép cặp', 'topbar.compare': 'So sánh', 'topbar.similar': 'Tìm tương tự',
  'topbar.pair.gloss': 'tìm font đi cùng', 'topbar.pairThese.gloss': 'ghép các font đã chọn', 'topbar.compare.gloss': 'xem cạnh nhau', 'topbar.similar.gloss': 'tìm font giống',
  'topbar.selected': '{n} chọn', 'topbar.narrow': '{n} font đang chọn — nên ≤ {max} để so cho rõ.', 'topbar.narrow.short': 'nên ≤ {max}', 'topbar.narrow.title': 'Chọn quá nhiều để so sánh', 'topbar.useFirst': 'Chỉ lấy {max} đầu',
  'compare.sec.specimen.gloss': 'mẫu chữ', 'compare.sec.metrics.gloss': 'phép đo', 'compare.sec.meta.gloss': 'thông tin', 'compare.row.class.gloss': 'phân loại', 'compare.row.license.gloss': 'giấy phép',
  'compare.percentile': 'Percentile {p}', 'compare.baseNa': 'Mốc không đo được, không có Δ', 'compare.noXh': 'Không đo được x-height', 'compare.viNone': 'Không hỗ trợ tiếng Việt',
  'compare.skipped': 'Không đọc được {n} font: {reason}', 'compare.pngSaved': 'Đã lưu {name}', 'compare.footnote2': '±0: lệch < 1% (hoặc < 0,5°)',
  'topbar.compareCut': 'Compare tối đa 8 font — đang lấy 8 font đầu trong {n}.',
  'compare.viWarnPct': 'Dấu tràn khung · {pct}% em', 'compare.viOkTip': 'Dấu cao hơn chữ hoa {pct}% em', 'compare.noExtras': 'Chưa có dữ liệu — quét lại để cập nhật',
  'compare.rescan': 'Cần quét lại', 'compare.noDelta': 'Không có Δ cho số đo này',
  'meta.vendor': 'Vendor', 'meta.vendor.gloss': 'nhà phát hành (OS/2 vendor ID)', 'meta.years': 'Years', 'meta.years.gloss': 'năm tạo · sửa · bản quyền',
  'meta.style': 'Style', 'meta.style.gloss': 'kiểu chữ', 'meta.family': 'Family', 'meta.family.gloss': 'cả họ font', 'meta.ot': 'OpenType features', 'meta.ot.gloss': 'tính năng chữ',
  'meta.kerning': 'Kerning', 'meta.kerning.gloss': 'chỉnh khoảng cách cặp chữ', 'meta.embedding': 'Embedding', 'meta.embedding.gloss': 'quyền nhúng font (fsType)',
  'meta.upright': 'Upright', 'meta.italic': 'Italic', 'meta.oblique': 'Oblique', 'meta.upright.gloss': 'đứng', 'meta.italic.gloss': 'nghiêng thật', 'meta.oblique.gloss': 'nghiêng giả (xiên)',
  'meta.axis.wght': 'Weight', 'meta.axis.wdth': 'Width', 'meta.axis.opsz': 'Optical size', 'meta.axis.ital': 'Italic axis', 'meta.axis.slnt': 'Slant axis',
  'meta.faces': '{n} kiểu', 'meta.weights': 'Weight {range}', 'meta.hasItalic': 'Có Italic', 'meta.hasOblique': 'Có Oblique', 'meta.hasVariable': 'Variable', 'meta.hasOpsz': 'Optical size',
  'meta.kernPairs': '{pairs} cặp · {classes} cặp lớp', 'meta.kernNone': 'Không có kerning', 'meta.created': 'Tạo {y}', 'meta.modified': 'Sửa {y}', 'meta.copyright': '© {y}',
  'ot.figures': 'Figures', 'ot.figures.gloss': 'kiểu số', 'ot.small_caps': 'Small caps', 'ot.small_caps.gloss': 'chữ hoa nhỏ', 'ot.fractions': 'Fractions', 'ot.fractions.gloss': 'phân số',
  'ot.case': 'Case', 'ot.case.gloss': 'dấu theo chữ hoa', 'ot.ligatures': 'Ligatures', 'ot.ligatures.gloss': 'chữ ghép', 'ot.swash': 'Swash', 'ot.swash.gloss': 'nét hoa mỹ',
  'ot.stylistic_sets': 'Stylistic sets', 'ot.stylistic_sets.gloss': 'bộ kiểu thay thế', 'ot.other': 'Other',
  'emb.installable': 'Installable', 'emb.installable.gloss': 'nhúng tự do', 'emb.editable': 'Editable', 'emb.editable.gloss': 'nhúng và sửa tài liệu', 'emb.preview_print': 'Preview & print', 'emb.preview_print.gloss': 'chỉ xem và in',
  'emb.restricted': 'Restricted', 'emb.restricted.gloss': 'hạn chế nhúng', 'emb.unknown': 'Unknown', 'emb.unknown.gloss': 'chưa rõ', 'emb.no_subsetting': 'Không được cắt tập con', 'emb.bitmap_only': 'Chỉ bitmap',
  'lic.ofl': 'OFL', 'lic.apache': 'Apache', 'lic.ufl': 'UFL', 'lic.eula': 'EULA', 'lic.other': 'Other', 'lic.unknown': 'Unknown',
  'pair.title': 'Pair these', 'pair.back': 'Quay lại thư viện', 'pair.vi': 'Cần tiếng Việt', 'pair.loading': 'Đang ghép…', 'pair.error': 'Không ghép được: {msg}', 'pair.retry': 'Thử lại',
  'pair.combo': 'Combo {n}', 'pair.heading': 'Tiêu đề', 'pair.body': 'Nội dung', 'pair.empty': 'Không có Combo phù hợp', 'pair.emptyVi': 'Tắt “Cần tiếng Việt”',
  'pair.gate.safe': 'An toàn', 'pair.gate.controlled': 'Có kiểm soát', 'pair.gate.experimental': 'Thử nghiệm', 'pair.gate.passed': 'Đạt', 'pair.gate.blocked': 'Bị chặn',
  'pair.clash': 'Va chạm: {axes}', 'pair.overflow': 'Tiêu đề dễ tràn dấu', 'pair.unsure': 'Chưa đủ dữ liệu', 'pair.warn.low_x_height': 'Nội dung có x-height thấp', 'pair.warn.low_x_height.gloss': 'chữ thường nhỏ so với em: khó đọc ở cỡ nhỏ (chỉ cảnh báo)',
  'pair.warn.high_contrast': 'Tương phản nét cao', 'pair.warn.high_contrast.gloss': 'nét dày–mảnh chênh mạnh, đoạn dài dễ mỏi mắt',
  'pair.warn.weight_out_of_range': 'Độ đậm ngoài khoảng đọc tốt', 'pair.warn.weight_out_of_range.gloss': 'quá mảnh hoặc quá đậm cho đoạn văn',
  'pair.warn.missing_regular_or_bold': 'Thiếu Regular hoặc Bold', 'pair.warn.missing_regular_or_bold.gloss': 'font nội dung cần đủ Regular và Bold để in đậm',
  'pair.warn.no_vietnamese': 'Thiếu tiếng Việt',
  'pair.clash.global': 'Quá giống nhau', 'pair.clash.skeleton': 'Cùng nét, khác khung',
  'pair.block.vi.heading': 'Tiêu đề thiếu {n} ký tự tiếng Việt', 'pair.block.vi.body': 'Nội dung thiếu {n} ký tự tiếng Việt',
  'pair.legend': '● hoà hợp · ◐ tương phản · ◆ va chạm · ○ chưa chắc · ◑ gợi ý độ đậm', 'pair.cut': 'Pair these tối đa 4 font — đang lấy 4 font đầu trong {n}.',
  'compare.title': 'Compare', 'compare.back': 'Quay lại thư viện', 'compare.sameSize': 'Same size', 'compare.matchXh': 'Match x-height',
  'compare.sameSize.gloss': 'cùng cỡ chữ', 'compare.matchXh.gloss': 'cùng chiều cao chữ thường', 'compare.overlay': 'Overlay', 'compare.overlay.gloss': 'chồng glyph, chung baseline',
  'compare.png': 'PNG', 'compare.pdf': 'PDF', 'compare.pdfSoon': 'PDF chưa có', 'compare.pngFail': 'Không xuất được PNG: {msg}',
  'compare.loading': 'Đang đọc số đo…', 'compare.error': 'Không mở được Compare: {msg}', 'compare.retry': 'Thử lại', 'compare.base': 'mốc',
  'compare.sec.specimen': 'Specimen', 'compare.sec.metrics': 'Số đo', 'compare.sec.class': 'Phân loại', 'compare.sec.meta': 'Meta',
  'compare.row.line': 'Dòng mẫu', 'compare.row.overlay': 'Overlay', 'compare.row.vi': 'Vietnamese', 'compare.row.vi.gloss': 'dấu chồng', 'compare.row.class': 'Classification', 'compare.row.license': 'License',
  'compare.est': 'Ước lượng', 'compare.na': 'Không đo được', 'compare.viOk': 'Dấu vừa khung', 'compare.viWarn': 'Dấu tràn khung', 'compare.viWarnEm': 'Dấu tràn khung · {em} em', 'compare.viMissing': 'Thiếu {n} ký tự',
  'compare.licenseNote': 'Chỉ ghi chú, không chặn', 'compare.footnote': 'Δ so với mốc · thanh = độ lớn so với 0 (hoặc ±0 với góc) trong các font đang xem; percentile thư viện ở tooltip',
  'compare.m.x_height_em': 'x-height', 'compare.m.x_height_em.gloss': 'cao chữ thường', 'compare.m.cap_height_em': 'cap height', 'compare.m.cap_height_em.gloss': 'cao chữ hoa',
  'compare.m.contrast': 'contrast ⊥', 'compare.m.contrast.gloss': 'tương phản nét (vuông góc)', 'compare.m.contrast_h': 'contrast H', 'compare.m.contrast_h.gloss': 'tương phản ngang',
  'compare.m.slant_deg': 'slant', 'compare.m.slant_deg.gloss': 'độ nghiêng (I, T)', 'compare.m.stress_deg': 'stress', 'compare.m.stress_deg.gloss': 'trục nhấn',
  'compare.m.aperture': 'aperture', 'compare.m.aperture.gloss': 'độ mở', 'compare.m.serif_foot': 'serif foot', 'compare.m.serif_foot.gloss': 'chân serif',
} as const;

export const vi = {
  ...TERM_GLOSS,
  ...COMPARE_V2,
  ...ACTIVATION_I18N,
  ...CLOUD_I18N,
  ...FILTER_I18N,
  ...FILTER_I18N_2,
  ...FILTER_I18N_3,
  ...FILTER_I18N_4,
  ...FILTER_I18N_5,
  ...DESK_I18N,
  ...VIEW_I18N,
  ...FAMILY_I18N,
  ...ERR_I18N,
  ...SETTINGS_I18N,
  ...DETAIL_I18N,
  ...UI_I18N,
  ...FACES_I18N,
  ...GF_TAGS_I18N,
  ...PERSONALITY_I18N,
  ...SMART_I18N,
  ...FEX_I18N,
  ...MAKERS_I18N,
  ...SIDEBAR_I18N,
  ...NOTIF_I18N,
  ...ONBOARDING_I18N,
  ...DUP_I18N,
  ...REPLACE_I18N,
  ...VFPAIR_I18N,
  ...AUTO_I18N,
  ...AI_I18N,
  ...ONLINE_I18N,
  ...LIBUI_I18N,
  ...BACKUP_I18N,
  ...LIBRARY_I18N,
  ...MAIN_I18N,
} as const;
export type I18nKey = keyof typeof vi;
/** Khoá có trong từ điển hay không (dùng cho khoá ghép động như `class.${x}`). */
export const hasKey = (key: string): key is I18nKey => Object.prototype.hasOwnProperty.call(vi, key);
/** Thiếu khoá thì trả chính khoá thay vì ném lỗi: dữ liệu thật có thể mang giá trị mới (vote, trait…) mà UI chưa dịch. */
const warned = new Set<string>();
const lookup = (key: string): string | undefined => {
  const hit = (getLocale() === 'en' ? en[key as I18nKey] : undefined) ?? (vi as Record<string, string>)[key];
  if (hit === undefined && import.meta.env?.DEV && !warned.has(key)) { warned.add(key); console.warn(`[i18n] missing key: ${key}`); } // khoá ghép động (class.${x}…) thiếu bản dịch
  return hit;
};
/** Biến ĐẾM (số nguyên đặt tên theo quy ước) tự đi qua formatNumber: vi "1.234", en "1,234". Biến khác (id, px, năm…) và chuỗi đã định dạng giữ nguyên. */
export const COUNT_VARS: ReadonlySet<string> = new Set(['n', 'k', 'm', 'total', 'done', 'skipped', 'failed', 'ok', 'kept', 'seen', 'rest', 'have', 'miss', 'max', 'exact', 'ambiguous', 'safe', 'review', 'hide', 'analyzed', 'written', 'pairs', 'classes', 'files', 'faces', 'fonts', 'collections', 'sources', 'favorites', 'tags', 'full', 'near', 'shown', 'mb', 'gb', 'free', 'need', 'missing', 'glyphs']);
const fill = (tpl: string, vars: Record<string, string | number>): string => tpl.replace(/\{(\w+)\}/g, (_, k) => { const v = vars[k]; return typeof v === 'number' && COUNT_VARS.has(k) && Number.isFinite(v) ? formatNumber(v) : String(v ?? ''); });
/** Chữ theo nền tảng áp lên MẪU thô, TRƯỚC khi nội suy {biến}: tên font/thư mục của người dùng không bao giờ bị đổi. */
export const t = (key: I18nKey, vars: Record<string, string | number> = {}): string => fill(platformText(lookup(key) ?? key, getLocale()), vars);
/** Như `t()` nhưng chọn dạng số ít tiếng Anh khi `vars.n` = 1 (tiếng Việt giữ một dạng). Khoá phải có trong EN_ONE, nếu không dùng dạng thường. */
export const tn = (key: I18nKey, vars: Record<string, string | number> = {}): string => {
  if (getLocale() === 'en' && Number(vars.n) === 1 && EN_ONE[key]) return fill(platformText(EN_ONE[key], 'en'), vars);
  return t(key, vars);
};
