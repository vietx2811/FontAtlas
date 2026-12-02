# GUI QA Online Sources: kết quả (07, 2026-12-02)

Mã: `integ/online-sources-ui` @3acc0283 + công cụ QA, bản **debug**, dữ liệu tạm, mock catalogue/file server (chỉ fixture OFL đã đổi tên `FAGF`), `FONTATLAS_NET_LOCALONLY=1`, khoá QA native. Harness: `docs/team/eval/qa/online-sources/gui/`.
**61 PASS, 2 FAIL** (cùng một lỗi). Không kết nối ngoài loopback (4/4 pha), không mục mới trong `~/.Trash` thật (4/4), không còn font QA đăng ký CoreText sau mỗi pha.

## Lỗi
**L1 (02, `services/gf.rs::active_hashes`)**: truy vấn bảng `activation_state_v2`, nhưng migration đã đổi tên bảng thành `activation_state` (schema.rs) ⇒ câu truy vấn lỗi, `unwrap_or(false)` nuốt lỗi ⇒ họ đã bật vẫn báo `downloaded`, KHÔNG BAO GIỜ `active` (thẻ không hiện trạng thái "đang bật", bộ lọc "đang bật" của trang Google Fonts rỗng). Chứng cứ: `2b`, `5c` (CoreText và `activation_state` đều có font đang bật, broker `ensure` trả `already_active`, nhưng `gf_catalog_search` trả `downloaded`). Sửa: dùng `activation_state`, đừng nuốt lỗi.

## Đạt (chọn lọc)
- Danh mục: 10 họ, lọc tiếng Việt 8, xem trước không tải họ; chỉ yêu cầu `/release/gf-catalog.json.gz`.
- Tải + bật thật (scope Session): việc trong khay, thư mục tải đúng catalogue (`check_managed`), CoreText đăng ký đúng; Tắt không xoá file.
- Sha sai: việc lỗi, không file dở, không bật, thử lại sau sửa thành công; họ 2 file hỏng 1 file: cả họ bị huỷ (không nửa họ); huỷ giữa chừng: dừng hẳn, mock không nhận thêm yêu cầu.
- Đường tự động (payload broker như plugin): `fetching` → bật + `gf_auto_recent` → hỏi lại `already_active` → `gf_auto_undo` tắt font, file còn; `miss:false` không tải; họ không có trên Google → `missing`, 0 yêu cầu `/raw`.
- Tắt nguồn trực tuyến: `ensure` → `missing`, làm mới không gọi mạng, mock 0 yêu cầu (kể cả 12 s với TTL 3 s).
- Cập nhật v1→v2: chỉ Fira có `updateAvailable` (+ Miltonian xuất hiện mới), file trên đĩa chưa đổi; cập nhật với file v2 hỏng: giữ bản cũ.
- Đổi thư mục: không ghi được / nằm trong một file bị từ chối; chuyển sang tên có dấu cách + Unicode: file ĐƯỢC DI CHUYỂN (inode giữ nguyên, chỗ cũ trống), provenance còn, thư mục mới khớp catalogue, font đang bật vẫn bật ở đường dẫn mới, không gọi mạng; đổi không chuyển: file ở lại nguyên vẹn, họ rời thư viện.
- Offline có cache: danh mục từ cache + báo offline, tải lỗi không file dở, họ đã tải vẫn bật được; không cache + offline: không treo, khi có mạng lại làm mới ra danh mục.

## Chưa chạy (cần FONTATLAS_TRASH_DIR)
Áp dụng cập nhật thật (cũ → Thùng rác) và "Gỡ bản tải" + Hoàn tác: `trash.rs` dùng Thùng rác hệ điều hành, không có override ⇒ sẽ vào `~/.Trash` thật.

## Ghi nhận
- **Chữ Sidebar "không đọc được" trong ảnh của 05 là do ảnh chụp, không phải lỗi giao diện**: `qa-snap` (tiff) không có vibrancy nên nền Sidebar (trong suốt) hiện trắng, chữ trắng của giao diện tối biến mất (đo DOM cũng ra tương phản 1,04 vì nền tổ tiên là trắng). Ảnh cửa sổ thật (`screencapture -l`) cho thấy Sidebar đọc rõ (chữ sáng trên nền xám vibrancy). Rủi ro còn lại: hiện chỉ kiểm khi hệ thống ở chế độ hiện tại của máy QA; chưa thử chế độ giao diện app ≠ giao diện hệ thống (không đổi cài đặt hệ thống).
- Trỏ lại thư mục chứa sẵn các họ (không chuyển): họ hiện `downloaded` (đường dẫn quản lý được nhận lại).
- Không có cache + offline: trang Google Fonts hiện "Không mở được Google Fonts … Thử lại" (không có biểu ngữ `gf-offline`, không `gf-empty`).

---
# Chạy lại trên `feat/online-sources` @f4d76395 (kèm Thùng rác giả toàn app)
**71 PASS, 1 FAIL** (3d, đã nới điều kiện vì phụ thuộc dòng khay thoáng qua). Lỗi L1 (`active_hashes`) đã được sửa: 2b, 5c đạt. Thêm các ca THẬT với Thùng rác giả `<data>/trash-sim`:
- 6f–6h cập nhật thật: việc xong, hết "có cập nhật", thư mục tải khớp catalogue v2, bản cũ vào `trash-sim`.
- R1–R6 gỡ bản tải + Hoàn tác: file vào `trash-sim`, họ hết tải, họ khác nguyên; token sai bị từ chối; Hoàn tác trả về đúng chỗ, nội dung y nguyên (chữ ký thư mục trùng), `trash-sim` bớt đúng số file; họ đang bật không gỡ được.
- Chốt cuối mỗi pha: `~/.Trash` thật KHÔNG có mục mới (4/4), không kết nối ngoài loopback (4/4), không còn font QA đăng ký CoreText.
