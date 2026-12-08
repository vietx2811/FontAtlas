# Số tầng chữ a và g (`a_storey`, `g_storey`): kết quả tập kín

Chạy MỘT lần ngày 2026-12-08. Tập kín này đã tiêu: không chỉnh bộ dò trên nó, đổi bộ dò thì phải lập tập kín mới.

## Cách đo
- Bộ dò: commit `ad13dd44` (`anatomy2.rs`), đóng băng trước khi chạy.
- Tập kín: 150 họ Google Fonts (OFL/Apache), chọn bằng seed `20261209`, không trùng 100 họ dev. Theo nhóm: sans 64, serif 63, mono 8, display 9, handwriting 6.
- Gold: hai lượt chấm mù độc lập (chỉ ảnh chữ và codebook), Lead phán và kiểm mù mẫu ngẫu nhiên.
- Phán xử: g của Gorditas sửa thành một tầng; g của Share Tech giữ hai tầng.
- Ngưỡng đặt trước: đúng ≥ 90% trên ca đã trả lời, recall mỗi lớp ≥ 80%, trả lời ≥ 80% ca áp dụng được.

## Kết quả trên cả tập kín (150 họ)

| Đặc trưng | Áp dụng được | Trả lời | Đúng | Cận dưới Wilson | Recall hai tầng | Recall một tầng |
|---|---|---|---|---|---|---|
| `a_storey` | 144 | 98% | 100% | 97% | 102/103 | 39/41 |
| `g_storey` | 144 | 98% | 100% | 97% | 80/81 | 61/63 |

Cả hai đạt. Không ca nào máy gán sai giá trị. 12/12 dòng gold "không áp dụng" (chỉ chữ hoa hoặc small caps) không bị gán giá trị.

## Làm giàu lớp hiếm theo dự đoán máy (đọc trước khi tin bảng trên)

69/150 họ được lấy trước vì MÁY đoán "a một tầng" (35) hoặc "g hai tầng" (34). Họ như vậy khó thành ca hụt, nên recall lớp hiếm và tỉ lệ trả lời trên cả tập bị đẹp lên. Toàn bộ suất display (9) và handwriting (6) cũng rơi vào nhóm này: tỉ lệ trả lời cho hai nhóm đó CHƯA được đo.

Nhóm chọn ngẫu nhiên (81 họ, chỉ sans/serif/mono), tách lại từ cùng lượt chạy:

| Đặc trưng | Trả lời | Đúng | Recall hai tầng | Recall một tầng |
|---|---|---|---|---|
| `a_storey` | 72/75 | 72/72 | 68/69 | 4/6 |
| `g_storey` | 72/75 | 72/72 | 45/46 | 27/29 |

Bảng `HELDOUT` trong code dùng số của nhóm ngẫu nhiên, nên `a_storey=single` hiện nhãn Beta: 6 mẫu chưa đủ kết luận recall. Muốn bỏ Beta cần tập kín mới không làm giàu theo dự đoán máy (hoặc làm giàu bằng nguồn độc lập với bộ dò).

## Giới hạn
- Hai lượt chấm dùng cùng một model (khớp nhau 500/500 trên dev + tập kín trước phán xử), nên có thể cùng sai một kiểu. Lead kiểm mù 81 ảnh: khớp 80, sai 1 (g đuôi hở của Gorditas).
- 3 họ bị hụt, máy báo "không áp dụng" dù có chữ thường thật (cả a và g): Alkalami, Momo Trust Sans, Qahiri. Nguyên nhân: cổng `has_ascenders` (b, d, h phải cao ≥ 1,1 × x-height).
- Số đo lấy từ bộ dò lõi (gồm cổng theo phân loại của `measure_traits_for`), không gồm cổng lúc đọc `gate_storeys` của app.

## Backlog
- Nới hoặc thay cổng `has_ascenders` cho font x-height cao: cần tập kín mới.

## Trước khi phát hành
`TRAITS_VERSION` CHƯA tăng. Font đã đo ở `anatomy2-2` không có hai đặc trưng này cho tới khi tăng phiên bản (tăng một lần, gộp với đợt đuôi Q/R/y; nếu đợt đó không kịp thì tăng riêng). Khi tăng, giao diện cần trạng thái "đang đo lại" cho facet giải phẫu.
