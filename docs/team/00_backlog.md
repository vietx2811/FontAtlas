# Backlog

## 0.9.4

- **Dựng thẻ họ nền, trả đệm cũ (stale-while-rebuild)** (02, 2026-12-12). Hiện `family_cards::build_cards` khi dấu đổi thì dựng ĐỒNG BỘ trên luồng truy vấn (khoá `BUILDING`), nên truy vấn đầu sau mỗi mốc phải chờ trọn lần dựng (~250–320 ms ở 10 000 face); các truy vấn khác chờ khoá. Mốc đến từ việc nền (backfill ngôn ngữ: `cards_epoch` mỗi 5000 face và khi hết lượt có face mới; quét; giải phẫu). Đề xuất: khi dấu đổi trả `Built` cũ ngay và dựng mới trên luồng nền, đổi con trỏ khi xong. GIỮ đường đồng bộ cho thay đổi người dùng vừa làm (tag, favorite, Font Set, ghi đè phân loại) để không hiện dữ liệu cũ sau thao tác. Đo bằng `family_cards_bench` (debug, `CARGO_PROFILE_TEST_OPT_LEVEL=3`, KHÔNG `--release`): mục tiêu không truy vấn nào > 100 ms khi backfill chạy.
- **Job ngôn ngữ kẹt pending khi `scans.is_busy()` dưới tải** — 07 (2026-12-13): tái hiện cơ chế chậm: ghi face_langs gặp `database is locked` → hoãn 60s → job xong 77,7s, quá hạn test; test nới 150s + in trạng thái, 20/20 xanh dưới tải. Còn cho 02: (a) DB bận → chậm 60s; (b) `run_pass` trả `Pass::default()` khi lỗi → không tự thử lại; (c) chưa loại khả năng chờ quét vô hạn. 02 nhận sau phần tag GF.
- **sidebar-context-menu** (07, 2026-12-13): bỏ knownIssue (557e035a); nguyên nhân "tooltip nuốt Esc" chỉ là nghi vấn, chưa xác nhận; log in `tipsBefore` nếu đỏ lại.

## Sau 0.9.4

- **Nút lọc tag Google Fonts trên trang Google Fonts** (Lead, 2026-12-13): để sau 0.9.4. `gf_catalog_search` đã nhận `tags`, nhưng chưa có số đếm theo tag cho danh mục online (02).

## 0.9.5

Chủ sản phẩm duyệt 2 tính năng (Lead chuyển, 2026-12-13). Thứ tự: xong UI tag Google Fonts (0.9.4) → mock Smart Sets (trình soạn điều kiện + sidebar, light/dark, VI) gửi Lead → chỉ code sau khi mock được duyệt. Giữ quy ước: không hộp dài full-width, note-mark "!" xám.

- **Smart Sets**: Font Set tự lọc theo điều kiện (như smart folder): classification, tag, nguồn, activated/favourite, ngôn ngữ, tính cách Aaker, tag Google Fonts, giải phẫu…; AND/OR; danh sách tự cập nhật. Nằm cạnh Font Set thường trong sidebar, có biểu tượng riêng. VI + EN.
- **Import từ FontExplorer X**: Sets → Font Sets; Smart Sets → Smart Sets khi chuyển được điều kiện, không thì thành Font Set tĩnh kèm ghi chú; tag, favourite, rating, note. Chỉ đọc dữ liệu FEX; gộp font trùng.
- **Bộ lọc Foundry / Designer** (chủ sản phẩm yêu cầu, Lead chuyển 2026-12-13): app chưa có. 02 thiết kế API facet (tên chuẩn hoá, số đếm, nhóm "Không rõ", chọn nhiều). FE: hai facet trong bộ lọc Library (tìm được, có số đếm, thu gọn sau 8 mục đầu); Foundry/Designer là điều kiện trong trình soạn Smart Sets; bấm tên foundry/designer ở FamilyInfo/FontInfoCard thì lọc theo tên đó. VI + EN; "Foundry" giữ tiếng Anh, chú giải VI trong tooltip. Đưa (a) facet và (b) điều kiện Smart Sets vào mock Smart Sets.

## 1.0.1 (ghi nhận khi QA 1.0)

- **02** · QA debug: `qa::run_if_ready` (`UX/src-tauri/src/lib.rs`) bỏ qua lỗi `eval`, script QA thỉnh thoảng không chạy khi máy tải nặng (2 lần ngày 2026-12-17: ca updater failover404 và busy). Cần log lỗi eval và thử lại một lần trong app. Chỉ bản debug; harness vẫn giữ lần mở lại.
