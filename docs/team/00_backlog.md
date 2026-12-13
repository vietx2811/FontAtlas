# Backlog

## 0.9.4

- **Dựng thẻ họ nền, trả đệm cũ (stale-while-rebuild)** (02, 2026-12-12). Hiện `family_cards::build_cards` khi dấu đổi thì dựng ĐỒNG BỘ trên luồng truy vấn (khoá `BUILDING`), nên truy vấn đầu sau mỗi mốc phải chờ trọn lần dựng (~250–320 ms ở 10 000 face); các truy vấn khác chờ khoá. Mốc đến từ việc nền (backfill ngôn ngữ: `cards_epoch` mỗi 5000 face và khi hết lượt có face mới; quét; giải phẫu). Đề xuất: khi dấu đổi trả `Built` cũ ngay và dựng mới trên luồng nền, đổi con trỏ khi xong. GIỮ đường đồng bộ cho thay đổi người dùng vừa làm (tag, favorite, Font Set, ghi đè phân loại) để không hiện dữ liệu cũ sau thao tác. Đo bằng `family_cards_bench` (debug, `CARGO_PROFILE_TEST_OPT_LEVEL=3`, KHÔNG `--release`): mục tiêu không truy vấn nào > 100 ms khi backfill chạy.
- **Job ngôn ngữ kẹt pending khi `scans.is_busy()` dưới tải** — 07 (2026-12-13): tái hiện cơ chế chậm: ghi face_langs gặp `database is locked` → hoãn 60s → job xong 77,7s, quá hạn test; test nới 150s + in trạng thái, 20/20 xanh dưới tải. Còn cho 02: (a) DB bận → chậm 60s; (b) `run_pass` trả `Pass::default()` khi lỗi → không tự thử lại; (c) chưa loại khả năng chờ quét vô hạn. 02 nhận sau phần tag GF.
- **sidebar-context-menu** (07, 2026-12-13): bỏ knownIssue (557e035a); nguyên nhân "tooltip nuốt Esc" chỉ là nghi vấn, chưa xác nhận; log in `tipsBefore` nếu đỏ lại.
