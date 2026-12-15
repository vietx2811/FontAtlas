# Sans italic/condensed bị Unknown hoặc gợi ý Script (2026-12-16)

Báo cáo của chủ: Futura Condensed Italic (Sans) hiện "Unknown" và app gợi ý "có thể là Script".
Số đo chỉ dùng số liệu tổng hợp trên Google Fonts (commit trong repo không chứa file font nào; Futura thương mại chỉ đo số trên máy, không commit).

## Nguyên nhân (đo, không đoán)
1. **Unknown**: mặt italic phải qua ngưỡng `CONF_MIN + ITALIC_EXTRA` (0,94). Sans italic sạch chỉ đạt 0,90–0,93
   (vd. Futura Medium Italic 0,92, Barlow Condensed Italic 0,88, Roboto Condensed Italic 0,91) nên bị hạ về Uncertain dù candidate là Sans.
   Trên 417 mặt Sans italic của GF: 288 Unknown, trong đó 211 có conf ≥ 0,8.
2. **Gợi ý Script**: mặt italic hẹp/đậm bị cộng phiếu Script từ `spacing_tiny/small` (sidebearing nhỏ) và `connect_mid/high`
   (hộp chữ hẹp, nghiêng nên chạm cả hai mép advance) — cả hai là hệ quả của kiểu chữ nghiêng, không phải chữ nối.
   29/417 mặt có candidate Script, 5 mặt đủ ≥ 0,80 để UI hiện "có thể là Script".

## Sửa (`crates/fontatlas-core/src/classify.rs`)
- Mặt italic không bỏ phiếu Script từ `spacing_*` và `connect_*` (chữ thẳng đứng giữ nguyên; script thật khai italic_angle 0).
- Ngưỡng nâng cho italic không áp cho Sans không có phiếu Serif.

## Trước / sau (`classify_faces`, `classify_eval --faces all`)
| Phép đo | Trước | Sau |
|---|---|---|
| Sans italic GF (417 mặt): gán Sans / Uncertain | 118 / 288 | 296 / 110 |
| — candidate = Script | 29 | 4 |
| — "có thể là Script" (≥ 0,80) | 5 | 0 |
| Sans italic condensed/narrow (56 mặt): Sans / Uncertain | 17 / 39 | 42 / 14 |
| — candidate = Script | 8 | 0 |
| Mọi mặt GF có đáp án (3392): đúng / Uncertain / sai | 2292 / 1022 / 78 | 2479 / 826 / 87 |
| — đúng/đã gán | 96,7% | 96,6% |
| Nhóm italic: độ phủ / sai trên đã gán | 28,0% / 1,1% | 54,8% / 3,1% |
| Nhóm width (condensed/extended): độ phủ | 70,6% | 83,1% |
| "Có lẽ là" (Uncertain, ≥ 0,80): đúng | 144/177 (81,4%) | 151/174 (86,8%) |
| Taxonomy v2, mặt Regular (228 họ, gồm 38 script): đúng / sai / Uncertain | 151 / 16 / 32 | 151 / 16 / 32 |

Script thật (taxonomy v2 Regular + Dancing Script, Great Vibes) không đổi. Chi phí: 9 mặt sai thêm, đáng chú ý là Lisu Bosa Italic
(serif nghiêng bị gọi Sans, conf 0,89–0,91) — số đo serif của họ này yếu nên không tách được bằng điều kiện "không có phiếu Serif".
Tái hiện: `classify_faces <thư-mục>` (bin trong `fontatlas-eval`).
