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

---
# Lượt CHÍNH THỨC: feat/library @9b284b2d (nhánh final/library = 9b284b2d + harness)

Bản debug build từ `final/library`, `FONTATLAS_DATA_DIR`/`FONTATLAS_LIBRARY_DIR` tạm, loopback-only, HOME giả ở pha 4/12, Thùng rác thật không đổi (I5). Gọi thẳng lệnh Tauri (UI/Finder kiểm riêng, xem dưới). Chạy: pha 1–15 một lượt (110 PASS, 2 FAIL), rồi chạy lại pha 2, 3, 11 sau khi sửa 2 lỗi harness (op CoreText bỏ qua `dir`; ca 1c không có việc để tạm dừng): 16 PASS, 0 FAIL. Tổng đạt ca: toàn bộ.

## Các lỗi đã sửa kiểm lại đạt
- F1 file hỏng: thả `.txt`/`.zip` rỗng/`.ttf` hỏng → `queued 0`, `skipped` có lý do, không có `Library/Unknown`.
- F2 `.partial` mồ côi sau kill: dọn lúc mở app, I2 sạch ở 1d/1c.
- F3 bật font ghim vào Library; F4 cảnh báo cloud kiểu cũ (`~/Dropbox`, `OneDrive-*`, `Google Drive`, `iCloud Drive`; `Fonts` không bị cảnh báo).
- H1 (14a): họ Google trùng tên với file local: cập nhật/gỡ/hoàn tác Google không đụng file local (hash + mtime nguyên).
- M3 (14c): kill giữa lúc `library_move` → mở lại đủ 40 font ở đúng vị trí cấu hình, không nhân đôi, không file dở.
- M6/D (14e, 13b): vào thư mục đang theo dõi / `~/Library/Fonts` bị từ chối (`problem: overlaps_source`...), ổ thiếu chỗ bị từ chối, cấu hình cũ giữ nguyên.
- M7 (14d): khôi phục bản auto cũ nhất khi đủ 5 auto không còn `invalid_pack`.
- F (13a): Move khác ổ (ảnh đĩa 3 GB) khi có 3 font bật: font vẫn bật, CoreText thấy 3 font ở đường dẫn Library MỚI, chỗ cũ trống, I1–I6 sạch.
- 14b Move trong lúc hàng đợi đang chép: đủ 40, I1–I6 sạch.
- 1c tạm dừng thật (không file mới khi tạm dừng) rồi tiếp tục xong; 1d kill giữa chừng khi chép 40 file → mở lại đủ 40.
- LB-5a migration font lẻ (kind='loose' dựng bằng SQL trên DB mới; không có bản dựng trước-Library): chép một lần, không chép lại; LB-10 sao lưu/khôi phục; LB-11a adopt Organized + hoàn tác.

## Chưa kiểm / hạn chế
- Test CoreText thật của 02 (`live_coretext_registration_follows_a_library_move`) **bỏ qua**: máy này đã có `LibreBaskerville-Regular` (font thật của chủ máy, test tự bỏ để không đụng). Thay vào đó 13a trên kiểm CoreText thật bằng font fixture đổi tên FALB (đạt).
- Ca UI của 05 (LB-12b/12c: Sidebar, nút Đồng bộ, dấu "!", Settings → Library, Duplicates "đã đồng bộ" qua giao diện), Onboarding mới (11b/11c), kéo thả Finder thật (12a, 3a/3b/3d): chưa chạy trong lượt này, cần phiên computer-use có owner duyệt.
- LB-1i iCloud dataless, 1f nhường Google, 4g rút thư mục watched, LB-5b (thư mục Google cũ), 5c, 5d/e, LB-9, đo "đúng 2 file một lúc".
- Migration (LB-5a) dựng bằng đổi `kind` trong DB mới, không phải DB của bản cũ thật.

## Phiên giao diện (pha 16, DOM của cửa sổ chính + ảnh cửa sổ thật `screencapture -l`) trên final/library
Computer-use (Font Atlas + Finder) bị **từ chối ở hộp cấp quyền**: mọi ca cần điều khiển ngoài cửa sổ chính được ghi "chưa kiểm" (theo chỉ dẫn của Lead). Phần dưới chạy bằng script trong webview + ảnh cửa sổ thật (ngoài repo).
Đạt: Onboarding lần đầu hiện ghi chú Library ("Fonts you drag in are copied into the Library · folders you add are watched" + dấu "!"); Sidebar có Library đầu tiên (trước Online Sources và Watched Folders) kèm số font; mỗi thư mục chưa đồng bộ có dấu "n chưa vào Library" + nút Đồng bộ; hộp xem trước đúng ("10 fonts to copy (1 MB) · 0 already in the Library", giải thích gốc không đổi, việc chạy nền trong khay, nút Cancel/Sync); bấm Sync thật sự chép đủ 10 font (backend `notInLibrary=0`, Library 10 font, hàng đợi rỗng sau ~2 s); thẻ font chưa vào Library có dấu `.fa-note-lib`; Library view hiện đúng 10 thẻ.
**Phát hiện UI (cho 05):**
- **U1 Sidebar không làm mới sau khi đồng bộ xong.** Sau Sync (backend: `watched-a notInLibrary=0`, `Library faces=10`), Sidebar vẫn hiện "10 not in Library" bên watched-a và số "Library 0" sau ≥ 8 s, trong khi tiêu đề Library view đã là "Library 10". Người dùng thấy số cũ cho tới lần làm mới khác.
- **U2 Onboarding "Font folders" liệt kê Library như một thư mục thường**: một hàng "Library" có nút "Remove", đường dẫn thô dài (bị cắt) và nhãn "external drive · 0 fonts". Library không phải thư mục người dùng thêm/gỡ; Remove ở đây vô nghĩa hoặc nguy hiểm.
- **U3 (lưu ý) Settings không mở được bằng Cmd+, mô phỏng hay nút "Settings" ở Sidebar (sự kiện DOM)** trong webview chính; có thể là cửa sổ riêng nên script không với tới. Settings → Library / Dữ liệu (Sao lưu) / adopt: **chưa kiểm bằng giao diện** (đã kiểm hợp đồng lệnh Tauri ở pha 8–10).
**Chưa kiểm (cần computer-use):** Settings → Library + Dữ liệu (Sao lưu) bằng UI, hộp adopt Organized, Duplicates "đã đồng bộ" + nút gỡ bản Library bị khoá, kéo thả Finder thật (file/thư mục: Theo dõi/Chép, hộp FolderChoice), Onboarding bước Library ở các bước còn lại ngoài ảnh đã chụp.
