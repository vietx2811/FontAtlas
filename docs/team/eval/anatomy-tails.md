# Đuôi Q, chân R, đuôi y: kết quả tập kín (2026-12-09)

Bộ dò đóng băng ở `1ca6bab4`, tập kín chạy đúng MỘT lần. **Chỉ `q_tail` được ship** (`TRAITS_VERSION` = `anatomy2-3`); `r_leg` và `y_tail` vẫn được đo nhưng không làm facet, không lọc, không đưa ra MCP.

## Cách chấm

- Chỉ font OFL. Dev: 98 họ (nhãn mắt của người viết bộ dò, chỉ để chỉnh). Tập kín: 150 họ chọn ngẫu nhiên phân tầng, seed 20261210 (sans 80, serif 55, display 10, handwriting 5), không chọn theo dự đoán máy. Không có họ mono.
- Hai người chấm độc lập (hai phiên Claude Sonnet), chỉ thấy ảnh và codebook, thứ tự xáo khác nhau. 1 họ không có ảnh (Sitara Regular, engine trả `no_glyph`) nên loại 3 dòng.
- Đồng thuận 434/447 (97%). Lead phán 13 bất đồng và kiểm mù 69 dòng đồng thuận: sai 3 (4,3%, mốc cho phép dưới 5%, sát ngưỡng), đã sửa gold.
- Ranh giới của Q dễ nhầm ở ảnh nhỏ: khi kiểm mù, Lead đọc 8 Q `outside` thành `crossing`, xem ảnh lớn thì đồng ý `outside`.
- Quy tắc dùng khi phán (codebook đã đóng băng, không sửa): chân hoặc đuôi có chân đế ngang một bên là `straight`; đầu cuối bẻ hoặc hất thấy được là `curved`.

## Ngưỡng

Đúng ≥ 90% trong các mẫu có trả lời, recall từng lớp ≥ 80%, trả lời ≥ 80% mẫu áp dụng. Lớp dưới 20 mẫu là Beta, không nới ngưỡng. Mẫu không trả lời gồm cả cổng phân loại (display, viết tay → `not_applicable`).

## Kết quả

| Đặc trưng | Trả lời | Đúng | Recall từng lớp | Kết luận |
|---|---|---|---|---|
| `q_tail` | 89% | 98% | crossing 37/44 (84%), outside 90/101 (89%), detached 3/4 | Ship |
| `r_leg` | 92% | 82% | curved 30/47, straight 76/90, vertical 5/11 | Không đạt |
| `y_tail` | 91% | 93% | curved 102/112 (91%), straight 24/37 (65%) | Không đạt |

`detached` chỉ có 4 mẫu nên tiêu chí recall không đánh giá được cho lớp này.

**Beta:** cả ba mã của `q_tail`. Quy tắc chung của bảng `HELDOUT` gắn Beta khi recall dưới 90% hoặc dưới 20 mẫu; `outside` (89%) và `crossing` (84%) đều dưới 90%, `detached` thiếu mẫu. Khi có trả lời thì bộ dò đúng 130/132; phần hụt recall chủ yếu là không trả lời.

Trên dev trước khi đóng băng: `q_tail` 93/93, `r_leg` 68/77, `y_tail` 84/88. `y_tail` tụt rõ ở lớp `straight` trên tập kín.

## Lỗi chính

- Chân đế hoặc slab một bên bị đọc thành `curved`: `r_leg` 12 ca, `y_tail` 9 ca.
- `r_leg` `curved` bị đọc thành `straight` 7 ca; `vertical` bị đọc thành `curved` 4 ca (họ Anek, Coda), thành `straight` 2 ca.
- `q_tail` sai 2 ca: font chấm điểm (Bitcount Ink) và IM Fell English.

## Giới hạn và việc sau

- Mono chưa được đo: giá trị chỉ xuất hiện ở mono phải coi là Beta.
- Làm lại `r_leg`, `y_tail` cần tập kín MỚI; tập này đã dùng, không được chỉnh theo nó. Họ serif OFL chưa dùng trong bản clone Google Fonts gần cạn, muốn thêm phải cập nhật bản clone (chủ dự án quyết).
- Sitara Regular (đã kiểm 2026-12-09): không phải lỗi engine. File trong clone không có A–Z, a–z trong cmap và không có glyph tên chữ cái, dù `METADATA.pb` ghi subset `latin`. Quét 3.894 file ttf/otf của clone, đối chiếu với bộ đọc cmap độc lập: engine báo `no_glyph` cho Q/R/y ở 86 file (44 họ); 85 file thiếu chữ thật trong cmap (phần lớn là font cho hệ chữ khác hoặc emoji), file còn lại là Adobe Blank (font trắng theo thiết kế). Họ ghi `latin` mà thiếu chữ: Sitara, Ponnala, Libre Barcode EAN13 Text.
