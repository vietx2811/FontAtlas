# Library: kết quả GUI QA (07) — nền feat/library-store @a7f3cd1f

Bản debug, `FONTATLAS_DATA_DIR` + `FONTATLAS_LIBRARY_DIR` tạm, fixture FALB, không mạng ngoài loopback, Thùng rác thật không đổi (I5). Gọi thẳng lệnh Tauri của 02 (UI của 05 chưa kiểm). Driver: `gui/run_lb.py` + `gui/qa_lb.js`; công cụ: `tools/library-qa/`.
Hai lượt: (A) pha 1–5 đủ; (B) pha 1,4,5 chạy lại sau khi sửa harness. Tổng hợp dưới đây dùng kết quả lượt B cho pha 1/4/5 và lượt A cho pha 2/3.

## Đạt (khoảng 41 kiểm ở lượt B + pha 2/3)
- 5g Library tạo ở `FONTATLAS_LIBRARY_DIR`, rỗng, ghi được, là nguồn đầu và duy nhất.
- 8a/3g Adobe CC không vào chỉ mục (0 face), `library_queue_add` và thả file Adobe không xếp gì; I4 sạch sau mọi đường.
- 4a–4f sync: xem trước đúng (10 file), xếp hàng xong, `notInLibrary` về 0, lần 2 kế hoạch rỗng, thêm 3 font chỉ chép 3, tự đồng bộ bật/tắt đúng (bật: font mới tự vào; tắt: không tự chép), thư mục watched không đổi (I3).
- 1a/1g thả 4 file chép nền, thả lại báo "đã có trong Library" (không chép thêm). 1h cùng PostScript khác nội dung: giữ cả hai.
- 2b yêu thích chép vào Library.
- 1d kill giữa chừng khi chép 40 file → mở lại: hàng đợi khôi phục, đủ 40 file, không nhân đôi (nhưng xem F2). 1c tạm dừng thật (không file mới trong lúc tạm dừng), tiếp tục xong.
- 6a Move Library sang đường dẫn có dấu cách + Unicode: nội dung y hệt, chỗ cũ trống, I1–I6 sạch ở chỗ mới. 6b từ chối: thư mục không ghi được, vào chính Library; cấu hình cũ giữ nguyên. 6c cảnh báo `icloud` cho đường dẫn dưới `…/Library/Mobile Documents/…`.
- 7 Library trên ảnh đĩa 64 MB: `freeBytes` < 1 GB, hàng đợi `diskLow` và dừng, không file dở, font vẫn dùng từ bản gốc, bật font vẫn chạy.

## Lỗi / lệch tìm thấy
- **F1 (02) file hỏng bị chép vào Library.** `library_import_files` với 3 file rác (`.txt`, `.zip` rỗng, `gia.ttf` 64 byte 0): `queued: 1`; file hỏng nằm ở `Library/Unknown/gia.ttf`. Mong đợi 0 (kiểm đuôi mà không kiểm là font nạp được). Ca 3e.
- **F2 (02) file dở còn lại sau khi kill.** Kill app giữa lúc chép: `Library/<Họ>/.<tên>.<pid>-<n>.partial` còn nguyên sau khi mở lại và chép xong (I2 đỏ ở 1d/1c). Mong đợi dọn khi khởi động (ca 1e).
- **F3 (06 / tích hợp) bật font chưa ghim vào Library.** Yêu thích ghim đúng (2b) nhưng `activation_activate` không tạo bản Library (2a) và CoreText không thấy đường dẫn Library. Quy tắc pin-on-activate/prefer-Library thuộc nhánh 06, chưa nằm trong a7f3cd1f: chạy lại LB-2a/2d/2e/2f khi có SHA tích hợp.
- **F4 (nhỏ) cảnh báo cloud chỉ nhận `…/Library/Mobile Documents|CloudStorage/…`.** Dropbox/OneDrive kiểu cũ (`~/Dropbox`, `~/OneDrive`) hoặc iCloud ở đường dẫn lạ không bị cảnh báo; spec nói "trong iCloud Drive / Google Drive / Dropbox / OneDrive". Hiện chỉ nhận File Provider chuẩn.

## Chưa kiểm
LB-1i (iCloud dataless, cần chạy tay), LB-1b đo đúng 2 file một lúc và 1f nhường Google, 4g (rút thư mục watched), 4i (Duplicates "đã đồng bộ"), 6d/6e/6g, 7b–7e (7d: đích gần đầy; lần này đích còn trống nên Move được phép), LB-3a/3b/3d (hộp thoại thả thư mục, Di chuyển + Hoàn tác: cần UI 05), LB-5 migration (chờ M4), LB-9. Đo thời gian/độ song song cần log của app.

## Ghi chú harness
- `files.hash` là BLAKE3 (không phải sha256): `tools/library-qa/b3.py` thuần Python, đã đối chiếu với DB thật.
- `hdiutil attach` với mount point trên ổ ngoài báo "Permission denied": ảnh đĩa LB-7 đặt trong thư mục tạm hệ thống (`mktemp -d`), đúng 64 MB, tháo bằng đúng thiết bị đã gắn.
