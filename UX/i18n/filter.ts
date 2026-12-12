/** Chuỗi cho bộ lọc nâng cao (2a). Tên nhóm là từ thường dùng; thuật ngữ font giữ tiếng Anh. */
export const FILTER_I18N = {
 'fgroup.tags': 'Thẻ', 'filter.tag': 'Thẻ: {name}', 'filter.hybrid': 'Gồm cả font lai', 'filter.confident': 'Chỉ nhãn chắc chắn', 'filter.certain': 'Chỉ chắc chắn', 'filter.certain.tip': 'Không tính các font "có lẽ là Serif/Script" vào bộ lọc class: chỉ font Font Atlas đã chắc class.', 'filter.hybrid.need': 'Chọn một class trước.', 'filter.confident.tip': 'Bỏ các font Font Atlas chưa chắc nhãn (độ tin cậy dưới 88%, hoặc Uncertain). Nhãn bạn tự sửa luôn được tính là chắc.', 'fgroup.license': 'Giấy phép',
 'fgroup.clearAll': 'Xoá tất cả',
  'fhist.undo': 'Hoàn tác', 'fhist.toast': 'Đã bỏ bộ lọc “{label}”', 'fhist.toastAll': 'Đã xoá tất cả bộ lọc',
} as const;

export const FILTER_I18N_2 = {
 'adv.error': 'Không tải được miền số đo: {msg}', 'adv.retry': 'Thử lại',
  'adv.class': 'Phân loại', 'adv.style': 'Style', 'adv.library': 'Thư viện', 'adv.license': 'Giấy phép', 'adv.vi': 'Tiếng Việt',
  'adv.measured': 'đo được', 'adv.osClass': 'OS/2 class', 'adv.unit.xheight': '% của em', 'adv.unit.contrast': '1 : N = nét mảnh : nét đậm', 'adv.varMatch': 'Font Variable cũng khớp khi dải trục {axis} giao khoảng này',

} as const;

export const FILTER_I18N_3 = {
  'adv.lang': 'Ngôn ngữ', 'lang.search': 'Tìm ngôn ngữ', 'lang.incomplete': 'Đang tính độ phủ ngôn ngữ ({done}/{total} font): số đếm chỉ là phần đã tính.',
  'lang.mode': 'Cách ghép ngôn ngữ', 'lang.mode.all': 'Đủ tất cả', 'lang.mode.any': 'Một trong các ngôn ngữ', 'lang.counts': '{full} font đủ 100% · {near} font gần đủ (≥ 90%) trở lên',
  'lang.levels': '● đủ 100% · ◐ gần đủ (≥ 90%, đủ dấu và chữ riêng)', 'lang.full': 'đủ', 'lang.near': 'gần đủ',
  'lang.vie.full.tip': 'Đủ chữ dựng sẵn: cả 186 chữ tiếng Việt có sẵn trong font.', 'lang.vie.near.tip': 'Gần đủ (gồm cả font đủ): có thể thiếu chữ dựng sẵn, dấu ghép từ dấu rời. Nên xem thử trước khi dùng.',

  'card.langMissing': 'Thiếu {n} ký tự {lang}', 'card.langMissing.some': 'Thiếu ký tự {lang}',
  'badge.full': '{lang} · đủ ký tự', 'badge.near': '{lang} · gần đủ ({have}/{total} ký tự)', 'badge.partial': '{lang} · thiếu {miss}/{total} ký tự', 'badge.low': '{lang} · thiếu hầu hết ({have}/{total} ký tự)', 'badge.below': '{lang} · chưa đủ ký tự (dưới 90%)', 'badge.unknown': '{lang} · chưa phân tích',
  'credit.hyperglot': 'Dữ liệu ngôn ngữ: Hyperglot © Rosetta, Apache-2.0',
} as const;

export const FILTER_I18N_4 = {
 'fgroup.lang.all': 'đủ tất cả', 'fgroup.lang.any': 'một trong',
  'search.label': 'Tìm', 'search.placeholder': 'Tìm font', 'search.clear': 'Xoá tìm kiếm', 'slider.min': 'tối thiểu', 'slider.max': 'tối đa',
  'lang.state.off': 'chưa chọn', 'lang.state.full': 'đủ', 'lang.state.near': 'gần đủ', 'lang.row': '{name}: {state}',
} as const;

export const FILTER_I18N_5 = {
  'slider.edit': 'Nhập số cho {name}',
  'fgrp.category': 'Phân loại', 'fgrp.properties': 'Thuộc tính', 'fgrp.anatomy': 'Giải phẫu', 'fgrp.language': 'Ngôn ngữ', 'fgrp.more': 'Thêm',
  'fgrp.bar': 'Nhóm bộ lọc', 'fgrp.all': 'Bộ lọc', 'fgrp.morePins': 'Thêm {n} bộ lọc đã ghim', 'fgrp.pins': 'Bộ lọc đã ghim', 'fgrp.reset': 'Đặt lại', 'fgrp.active': 'Đang lọc', 'lang.all': 'Mọi ngôn ngữ…', 'lang.quick': 'Ngôn ngữ hay dùng', 'fgrp.toastReset': 'Đã đặt lại nhóm “{label}”',
  'fgrp.pin': 'Ghim {name} lên thanh lọc', 'fgrp.unpin': 'Bỏ ghim {name}', 'fgrp.pinHint': 'Kéo để đổi thứ tự (hoặc ⌥← / ⌥→)',
  'fgrp.otherAxes': 'Số đo khác', 'fgrp.unknown': 'Chưa rõ', 'fgrp.scripts': 'Hệ chữ', 'fgrp.script.other': 'Khác', 'fgrp.empty': 'Chưa có ngôn ngữ nào trong hệ chữ này.',
  'adv.contrast': 'Contrast', 'adv.slant': 'Slant', 'adv.traits': 'Đặc điểm hình', 'adv.ot': 'OpenType', 'adv.tech': 'Công nghệ', 'adv.format': 'Định dạng', 'adv.styles': 'Số kiểu trong họ',
  'filter.color': 'Color', 'filter.color.gloss': 'font có glyph nhiều màu', 'filter.upright': 'Upright', 'filter.backslant': 'Backslant', 'filter.backslant.gloss': 'chữ ngả về bên trái',
  'filter.monoline': 'Thấp', 'filter.highContrast': 'Cao', 'filter.styles': '{range} kiểu',
  'filter.trait.stencil.gloss': 'nét bị ngắt như khuôn phun', 'filter.trait.inline_outline.gloss': 'có đường kẻ trong nét hoặc chỉ viền', 'filter.trait.rounded.gloss': 'đầu nét bo tròn',
  'filter.trait.fat_face.gloss': 'nét chính cực dày, nét phụ mảnh', 'filter.trait.pixel.gloss': 'dựng từ ô vuông', 'filter.trait.decorative.gloss': 'trang trí, dùng cho tiêu đề', 'filter.trait.reverse_contrast.gloss': 'nét ngang dày hơn nét dọc',
} as const;
