/** Sao lưu dữ liệu (Cài đặt → Dữ liệu). "Data backup" = tên EN; chỉ dữ liệu app, không gồm file font. */
export const BACKUP_I18N = {
  'bk.title': 'Sao lưu dữ liệu',
  'bk.tip': 'Chỉ dữ liệu của app: Font List, Pairing, Tag, Yêu thích, cài đặt, danh sách nguồn. KHÔNG gồm file font (font nằm trong Library và thư mục của bạn).',
  'bk.now': 'Sao lưu ngay', 'bk.now.busy': 'Đang sao lưu…', 'bk.done': 'Đã sao lưu dữ liệu',
  'bk.empty': 'Chưa có bản sao lưu nào.',
  'bk.count': '{n} bản',
  'bk.kind.manual': 'Bạn sao lưu', 'bk.kind.auto': 'App tự sao lưu',
  'bk.kind.manual.tip': 'Bản bạn bấm Sao lưu ngay.', 'bk.kind.auto.tip': 'App tự sao lưu (vd trước khi khôi phục hoặc nâng cấp).',
  'bk.restore': 'Khôi phục', 'bk.restore.aria': 'Khôi phục bản sao lưu {when}', 'bk.restore.tip': 'Thay dữ liệu hiện tại bằng bản này. App tự sao lưu trạng thái hiện tại trước.',
  'bk.dlg.title': 'Khôi phục bản sao lưu {when}?',
  'bk.dlg.body': 'Dữ liệu hiện tại (Font List, Pairing, Tag, Yêu thích, cài đặt) sẽ được thay bằng bản này. Font Atlas tự sao lưu trạng thái hiện tại trước, nên bạn quay lại được. Font không bị đổi hay xoá.',
  'bk.dlg.restart': 'Sau khi khôi phục cần mở lại Font Atlas.',
  'bk.dlg.ok': 'Khôi phục', 'bk.dlg.cancel': 'Huỷ',
  'bk.restored': 'Đã khôi phục. Mở lại Font Atlas để dùng dữ liệu đã khôi phục.',
  'bk.err.busy': 'Đang có việc khác: thử lại sau', 'bk.err.not_found': 'Không thấy bản sao lưu này', 'bk.err.io': 'Không ghi hoặc đọc được: kiểm tra chỗ trống rồi thử lại', 'bk.err.other': 'Lỗi sao lưu ({code})',
} as const;
