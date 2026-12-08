# Similar 3 tầng (PLAN2) — kế hoạch hoàn chỉnh

Ngày 2026-12-04 · nguồn: định hướng của chủ app + `similar/PLAN2.md` của 08 · trạng thái: **code lõi + công cụ đo xong, CHƯA bật trong app**.

> Định hướng của chủ app (nguyên văn): "cần có vài gout: giống về overall, trong đó dáng chữ ở dạng Regular là quan trọng nhất, sau đó mới đến các đặc điểm nhỏ hơn như vị trí crossbar, rồi đến các dạng chân. Cần nghiên cứu để đưa trọng số phù hợp".

## 1. Ba tầng

| Tầng | So cái gì | Số đo đang có | Chờ anatomy2 (02) | Vai trò |
|---|---|---|---|---|
| 🥇 1 · Dáng tổng thể | Bản **Regular** của hai họ | x-height (em, /cap), ascender, độ rộng, advance TB, độ đều rộng, spacing, nét đứng n, độ đậm, tương phản, trục nhấn, độ tròn lòng chữ + **embedding ảnh** | — | Xếp **mọi** họ |
| 🥈 2 · Đặc điểm vừa | Độ mở, a/g, thanh ngang, đuôi | độ mở c, độ mở e, a một/hai tầng, g một/hai tầng | vị trí crossbar e/A/H, đuôi Q/R/y/j | Chỉ xếp lại **top 50** của tầng 1 |
| 🥉 3 · Hoàn thiện | Chân, đầu nét | chân serif, độ nghiêng, đầu nét c | kiểu serif (bracket, slab, wedge…), terminal (ball, flare…) | Chỉ xếp lại top 50 |

Độ nghiêng chuyển từ nhóm "Detail" sang tầng 3, vì Similar giờ so bản đứng (bài học trục nghiêng từng lấn át).

## 2. Cách tính

1. **Đại diện Regular.** Họ của font đang chọn và mỗi họ ứng viên được đại diện bởi face đứng gần wght 400 nhất (VF có dải chứa 400 coi như đúng 400; face nghiêng bị phạt nặng). Người dùng đang xem Bold hay Italic thì vẫn so qua bản Regular của họ.
2. **Tầng 1:** d₁ = (1 − w)·d_trục_dáng + w·(1 − cos)/2, w = trọng số ảnh của chế độ (mặc định 0,8 như hiện tại). Ứng viên chưa có ảnh nhận cos trung tính = trung vị.
3. **Top-K:** giữ 50 họ đầu, xếp lại bằng f32 khi có nguồn exact.
4. **Tầng 2–3 trong top-K:** điểm = d₁ + λ₂·d₂ + λ₃·d₃. Thiếu số đo → dùng trung vị của top-K (không thưởng, không phạt). Phần sau top-K giữ thứ tự tầng 1, nên chi tiết nhỏ **không thể kéo** một họ khác dáng lên trên.

Code: `fontatlas_index::similar` (`Tier`, `SimilarMode`, `TierParams`, `tier_axis_distance`, `tiered_score`, `regularity`) và `Index::similar_families_tiered`, `tier_parts`, `regular_face`. Test: `crates/fontatlas-index/tests/similar_tiered.rs` (9 test).

## 3. "Vài gout" = 3 chế độ

| Chế độ (vi / en) | Trọng số nhóm tầng 1 | Ảnh w | λ₂ | λ₃ | Dùng khi |
|---|---|---|---|---|---|
| Giống tổng thể / Overall look (mặc định) | đều 1 | 0,8 | 0,35 | 0,15 | Tìm font thay thế nhìn giống nhất |
| Giống cấu trúc / Similar structure | tỉ lệ 1,5 · khung 1,5 | 0,5 | 0,5 | 0,1 | Cần cùng khung chữ, cùng nhịp, khác "vẻ ngoài" được |
| Giống chi tiết / Similar details | đều 1 | 0,8 | 0,7 | 0,5 | Cần đúng a/g, độ mở, chân… trong nhóm đã giống dáng |

**Mọi hệ số trên là số đoán ban đầu.** Bước 5 thay chúng bằng số học từ chính chủ app.

## 4. Vì sao thứ tự này (khoa học nhận thức)

- **Ưu tiên tổng thể (global precedence).** Người nhìn xử lý hình tổng thể trước chi tiết (Navon 1977, "Forest before trees"). Với chữ, đó là tỉ lệ, độ đậm, nhịp: thứ ta "đọc thấy" trước khi nhìn chân chữ.
- **Thô trước tinh (coarse-to-fine).** Thị giác lấy thông tin tần số thấp (khối, độ xám của đoạn chữ) trước, chi tiết tần số cao (serif, đầu nét) sau (Bar 2003). Embedding ảnh và độ xám nằm ở tầng 1 vì vậy.
- **Ý nghĩa với designer.** Hai font cùng dáng Regular thay được cho nhau trong layout (độ dài dòng, màu chữ giữ nguyên); khác chân hay đầu nét thì đổi "giọng" chứ ít khi vỡ bố cục.

**Trọng số số học:** 08 và lần tìm này đều **không thấy** nghiên cứu công khai nào cho ra trọng số cụ thể giữa các tầng. Các công trình liên quan chỉ cho phương pháp:

1. O'Donovan et al. 2014, *Exploratory Font Selection Using Crowdsourced Attributes* — học không gian thuộc tính từ so sánh cặp của nhiều người. [PDF](https://www.dgp.toronto.edu/~donovan/font/fontSelection.pdf)
2. DeepFont (Wang et al. 2015) — nhận dạng/tương đồng font bằng CNN. Bằng sáng chế liên quan: [US10380462B2](https://patents.google.com/patent/US10380462).
3. Phân loại Vox-ATypI, PANOSE — gợi ý thứ bậc đặc điểm (họ lớn → tỉ lệ → nét → chi tiết), không có trọng số.
4. Tổng quan cảm nhận chữ: [The perception of qualities in typefaces: a data review](https://journals.uc.edu/index.php/vl/article/view/6381).

Kết luận: **trọng số thật phải học từ người chấm** (bước 5), đúng như PLAN2.

### Open source tham khảo (GitHub)

| Dự án | Học được gì | Dùng thế nào |
|---|---|---|
| [fontjoy](https://github.com/nullnotfound/fontjoy) | embedding CNN cho ghép/giống font | đối chiếu cách trộn embedding + khoảng cách |
| [typecat](https://github.com/varun-magesh/typecat) | đặc trưng hình học cổ điển để tìm font giống | so bộ đặc trưng với 16 trục hiện có |
| [font2vec](https://github.com/py-ranoid/font2vec) | embedding glyph | chỉ tham khảo, embedding SigLIP2 hiện tại đã mạnh hơn |

## 5. Chấm mù đợt 2 (học trọng số từ chủ app)

| Hạng mục | Thiết kế |
|---|---|
| Font gốc | 30 sans + 10 khác (serif, display, mono, handwriting, chia đều), đủ tiếng Việt, Google Fonts OFL |
| Ứng viên mỗi font gốc | Similar hiện tại top 2 · 3 tầng Tổng thể top 2 · 3 tầng Chi tiết top 1 · 1 đối chứng hạng 20–60 (gộp trùng) → ~4–6 |
| Câu hỏi | "Thay được không?" 0 Không · 1 Tạm · 2 Thay được · 3 Gần như một |
| Đánh dấu | "Khác rõ ở" (tuỳ chọn): dáng tổng thể, độ rộng, chiều cao chữ thường, độ đậm/tương phản, độ mở, thanh ngang, a/g, đuôi, chân/đầu nét, cảm giác/thời kỳ |
| Kiểm soát | 5 thẻ khởi động (không tính) · 5 thẻ lặp ẩn (đo nhiễu) · không hiện tên font · khối theo font gốc, xáo thứ tự |
| Phân tích | (a) điểm TB top 1/top 2 của từng cách xếp; (b) hồi quy điểm theo d₁ trục / ảnh / d₂ / d₃ → gợi ý λ₂, λ₃; (c) hồi quy theo đánh dấu → mức trừ điểm riêng từng tiêu chí |

Công cụ: `fontatlas-eval --bin similar_blind` (dựng trang + `--score`). Bộ đã dựng: `docs/team/eval/similar/blind2/` (xem README ở đó).

## 6. Cổng bật (không đổi code ship trước khi qua cả hai)

1. **Eval similar_sets ở mức họ** (`eval --embed-model …`, bảng "Similar 3 tầng (PLAN2)"): 3 tầng · Tổng thể ≥ Similar hiện tại trên **test**, không thêm vi phạm `must_not`.
2. **Chấm mù đợt 2:** điểm TB top 2 của 3 tầng · Tổng thể cao hơn Similar hiện tại **quá mức nhiễu** đo bằng câu lặp.
3. Qua cả hai → thay hệ số đoán bằng số học được, nối `similar_families_tiered` vào lệnh Tauri + thêm bộ chọn 3 chế độ ở tab Similar (05), MCP `find_similar` nhận `mode` (08).

### Kết quả cổng 1 (2026-12-04, Google Fonts, chưa có font macOS)

| cách xếp | tune đạt | test đạt | test không tính † | vi phạm must_not |
|---|---|---|---|---|
| Similar hiện tại | 3/5 | 3/4 | 2/3 | 0 |
| 3 tầng · Giống tổng thể | 3/5 | **4/4** | **3/3** | 0 |
| 3 tầng · Giống cấu trúc | 3/5 | 4/4 | 3/3 | 0 |
| 3 tầng · Giống chi tiết | 3/5 | 4/4 | 3/3 | 0 |

Tín hiệu tốt nhưng chỉ 4 nhóm test áp dụng được ở mức họ (mỗi nhóm ≈ 25 điểm %). Chi tiết: `docs/team/eval/similar/eval-3tier-2026-12-04.md`. Lead nên chạy lại trên máy có font macOS. Cổng 2 (chấm mù) quyết định.

### Cổng 2 thay bằng chấm tự động (2026-12-08, Vi chọn không chấm tay)

Chuẩn: siêu họ, thẻ thể loại Google Fonts (≥ 50), category, designer, cos vector thẻ cảm giác. 1258 truy vấn, top 10 họ. Chi tiết + hạn chế: `docs/team/eval/similar/auto-2026-12-08.md`. Công cụ: `fontatlas-eval --bin similar_auto`.

| Kịch bản | Δ nDCG@10 (Tổng thể − hiện tại) [95 %] | Δ P@10 cùng thể loại | thắng / thua |
|---|---|---|---|
| Đang xem Regular (1254) | +0,010 [+0,003, +0,016] | +2,0 điểm % | 553 / 437 |
| Đang xem Bold (329) | +0,044 [+0,027, +0,063] | +8,1 điểm % | 197 / 115 |

Cả ba chế độ đều không kém bản hiện tại ở chỉ số nào có ý nghĩa; lợi lớn nhất đến từ đại diện Regular khi người dùng đang xem bản đậm. Hệ số tầng 2–3 chưa được kiểm (chuẩn không mô tả chi tiết nhỏ).

## 7. Thứ tự việc

| # | Việc | Ai | Phụ thuộc |
|---|---|---|---|
| 1 | Code lõi 3 tầng + test | 08 / thread này | — ✓ |
| 2 | Eval A/B mức họ + công cụ chấm mù | 08 / thread này | — ✓ |
| 3 | Chủ app chấm đợt 2 (~45 phút, chia 2–3 lần) | Vi | 2 |
| 4 | Tính kết quả, cập nhật hệ số | 08 | 3 |
| 5 | Thêm crossbar, đuôi, kiểu serif, terminal vào tầng 2–3 | 02 → 08 | anatomy2 SPEC |
| 6 | Nối UI + MCP, QA | 05, 08, 07 | cổng §6 |
