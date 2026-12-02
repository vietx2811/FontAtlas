/** Library (Sidebar, thẻ, khay, Cài đặt). "Library", "Watched folder" giữ tiếng Anh + giải thích ở tooltip. */
export const LIBUI_I18N = {
  // Thanh bên
  'lib.name': 'Library',
  'lib.tip': 'Bản sao Font Atlas giữ cho bạn: font đang bật, yêu thích và đã tải luôn có sẵn, dù thư mục gốc hay ổ ngoài không còn. {n} font.',
  'lib.notIn': '{n} chưa vào Library',
  'lib.notIn.tip': '{n} font trong thư mục này chưa có bản Library. Đồng bộ để chép vào Library (bản gốc giữ nguyên).',
  'lib.sync': 'Đồng bộ', 'lib.sync.tip': 'Chép các font chưa có vào Library. Không đổi hay xoá gì trong thư mục này.',
  'lib.sync.aria': 'Đồng bộ «{name}» vào Library',
  'lib.syncDlg.title': 'Đồng bộ «{name}» vào Library',
  'lib.syncDlg.counts': '{toCopy} font sẽ chép ({size}) · {alreadyThere} đã có trong Library',
  'lib.syncDlg.note': 'Bản gốc giữ nguyên. Việc chạy nền ở khay Tác vụ; tạm dừng hoặc huỷ được.',
  'lib.syncDlg.nothing': 'Không có gì để đồng bộ: mọi font của thư mục này đã có trong Library.',
  'lib.syncDlg.lowDisk': 'Chỗ trống còn ít ({free}): việc chép có thể dừng giữa chừng.',
  'lib.syncDlg.ok': 'Đồng bộ', 'lib.syncDlg.cancel': 'Huỷ', 'lib.syncDlg.loading': 'Đang tính…',
  'lib.syncDlg.error': 'Không tính được việc đồng bộ',
  'lib.watched.tip': 'Watched Folders (thư mục theo dõi): thư mục của bạn, Font Atlas chỉ đọc và không bao giờ đổi hay xoá gì trong đó. Dùng nút Đồng bộ để chép font vào Library.',
  // Dấu trên thẻ
  'lib.mark.none': 'Chưa vào Library', 'lib.mark.none.tip': 'Font này mới có ở thư mục gốc. Bật hoặc yêu thích sẽ chép nó vào Library.',
  'lib.mark.copying': 'Đang chép vào Library', 'lib.mark.copying.tip': 'Đang chép nền vào Library. Font vẫn dùng được ngay từ thư mục gốc.',
  'lib.mark.failed': 'Chưa chép được vào Library. Font đang dùng từ thư mục gốc; nếu thư mục đó ngắt, font sẽ mất.',
  // Khay Tác vụ
  'task.libCopy': 'Chép vào Library: {name}', 'task.libMove': 'Chuyển Library sang vị trí mới',
  'task.kind.libraryCopy': 'Chép vào Library', 'task.kind.libraryMove': 'Chuyển Library',
  'task.kindTip.libraryCopy': 'Chép font vào Library ở nền. Font vẫn dùng được từ vị trí gốc trong lúc chờ.',
  'task.kindTip.libraryMove': 'Chuyển Library sang vị trí mới: chép và kiểm xong mới đưa bản cũ vào Thùng rác.',
  'task.pause': 'Tạm dừng', 'task.resume': 'Tiếp tục', 'task.paused': 'Tạm dừng', 'task.paused.tip': 'Đã tạm dừng. Bấm Tiếp tục khi muốn chạy lại.',
  'lib.cancelConfirm': 'Huỷ chép? Font vẫn dùng được từ vị trí gốc.',
  'lib.err.diskLow': 'Còn dưới 1 GB trống: đã dừng chép. Font vẫn dùng từ vị trí gốc; giải phóng chỗ rồi đồng bộ lại.',
  'lib.err.not_writable': 'Vị trí này không ghi được', 'lib.err.other': 'Lỗi Library ({code})',
  'lib.err.unsupported': 'Bản này chưa có Library',
} as const;
