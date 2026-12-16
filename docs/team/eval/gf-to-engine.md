# Ánh xạ tag Google Fonts → thuật ngữ của engine (đề xuất, chưa ghi DB)

Ngày 2026-12-16. Chỉ áp cho font Google. Giá trị từ ánh xạ có nguồn `source=google`, đứng trên số đo của engine cho cùng trường và không xoá số đo.
Số liệu dưới đây là số tổng hợp trên google/fonts (điểm tag ≥ 50); không có đoán tag cho font khác.

## 1. Feeling → 5 chiều Aaker (bật: cùng tên, cùng định nghĩa)

| tag GF | chiều |
|---|---|
| `/Expressive/Sincere` | sincerity |
| `/Expressive/Excited` | excitement |
| `/Expressive/Competent` | competence |
| `/Expressive/Sophisticated` | sophistication |
| `/Expressive/Rugged` | ruggedness |

## 2. Type class

"khớp" = tỉ lệ họ mang tag mà engine (`classify_v2`, một mặt Regular) cho đúng class / subclass đó. Bật khi định nghĩa trùng rõ, hoặc khớp ≥ 0,80 và ≥ 20 họ.

| tag GF | → engine | họ đo | khớp class | khớp subclass | engine chưa chắc | định nghĩa | bật |
|---|---|---|---|---|---|---|---|
| `/Sans/Geometric` | sans/geometric | 121 | 0.79 | 0.56 | 0.16 | rõ | có (cùng định nghĩa) |
| `/Sans/Grotesque` | sans/grotesque | 90 | 0.73 | 0.38 | 0.16 | rõ | có (cùng định nghĩa) |
| `/Sans/Neo Grotesque` | sans/neo_grotesque | 94 | 0.77 | 0.18 | 0.12 | rõ | có (cùng định nghĩa) |
| `/Sans/Humanist` | sans/humanist | 387 | 0.89 | 0.78 | 0.06 | rõ | có (cùng định nghĩa) |
| `/Sans/Rounded` | sans/rounded | 88 | 0.73 | 0.01 | 0.20 | rõ | có (cùng định nghĩa) |
| `/Sans/Superellipse` | sans/squarish | 67 | 0.84 | 0.00 | 0.07 | mơ hồ | KHÔNG → custom tag |
| `/Sans/Glyphic` | sans/flared | 24 | 0.46 | 0.00 | 0.38 | mơ hồ | KHÔNG → custom tag |
| `/Serif/Humanist Venetian` | serif/venetian_oldstyle | 32 | 0.72 | 0.16 | 0.25 | rõ | có (cùng định nghĩa) |
| `/Serif/Old Style Garalde` | serif/garalde | 54 | 0.81 | 0.06 | 0.15 | rõ | có (cùng định nghĩa) |
| `/Serif/Transitional` | serif/transitional | 140 | 0.84 | 0.59 | 0.11 | rõ | có (cùng định nghĩa) |
| `/Serif/Didone` | serif/didone | 19 | 0.58 | 0.47 | 0.42 | rõ | có (cùng định nghĩa) |
| `/Serif/Modern` | serif/didone | 33 | 0.61 | 0.30 | 0.24 | mơ hồ | KHÔNG → custom tag |
| `/Serif/Scotch` | serif/transitional | 12 | 0.33 | 0.25 | 0.33 | mơ hồ | KHÔNG → custom tag |
| `/Serif/Fat Face` | serif/didone | 8 | 0.00 | 0.00 | 1.00 | mơ hồ | KHÔNG → custom tag |
| `/Slab/Clarendon` | slab/clarendon | 17 | 0.41 | 0.00 | 0.35 | rõ | có (cùng định nghĩa) |
| `/Slab/Humanist` | slab/humanist_slab | 31 | 0.58 | 0.00 | 0.35 | rõ | có (cùng định nghĩa) |
| `/Slab/Geometric` | slab/egyptian | 13 | 0.77 | 0.00 | 0.23 | mơ hồ | KHÔNG → custom tag |
| `/Script/Upright Script` | script/upright_script | 86 | 0.34 | 0.00 | 0.55 | rõ | có (cùng định nghĩa) |
| `/Script/Formal` | script/formal_copperplate | 69 | 0.83 | 0.67 | 0.14 | mơ hồ | KHÔNG → custom tag |
| `/Script/Informal` | script | 187 | 0.30 | — | 0.44 | mơ hồ | KHÔNG → custom tag |
| `/Script/Handwritten` | handwriting | 256 | 0.12 | — | 0.41 | mơ hồ | KHÔNG → custom tag |
| `/Monospace/Monospace` | mono | 56 | 0.89 | — | 0.09 | rõ | có (cùng định nghĩa) |
| `/Theme/Blackletter` | blackletter | 22 | 0.09 | — | 0.68 | rõ | có (cùng định nghĩa) |
| `/Theme/Stencil` | display/stencil | 13 | 0.23 | 0.15 | 0.23 | rõ | có (cùng định nghĩa) |
| `/Theme/Inline` | display/inline_outline | 12 | 0.25 | 0.25 | 0.67 | mơ hồ | KHÔNG → custom tag |
| `/Theme/Shaded` | display/shaded_3d | 11 | 0.36 | 0.00 | 0.55 | mơ hồ | KHÔNG → custom tag |
| `/Theme/Pixel` | display/pixel_bitmap | 43 | 0.09 | 0.09 | 0.58 | rõ | có (cùng định nghĩa) |
| `/Theme/Brush` | script/brush | 54 | 0.15 | 0.11 | 0.61 | mơ hồ | KHÔNG → custom tag |

Một họ mang nhiều tag class: lấy tag điểm cao nhất. Đề xuất: tag `Theme/*` (stencil, pixel, blackletter) chỉ quyết class khi họ không có tag Sans/Serif/Slab/Monospace.

## 3. Personality: engine so với Feeling của GF (chỉ báo, không đổi mô hình)

Head `aaker-2` (số đo của engine). Head học từ nhãn Claude, không học từ tag GF; dòng "giữ riêng" là phần không dùng để huấn luyện.

| chiều / nguồn | họ | GF dương | nền | engine high | precision | recall | AUC |
| sincerity / head, mọi họ | 1327 | 391 | 0.29 | 143 | 0.36 | 0.13 | 0.69 |
| sincerity / head, họ giữ riêng | 244 | 48 | 0.20 | 30 | 0.27 | 0.17 | 0.64 |
| excitement / head, mọi họ | 1327 | 149 | 0.11 | 151 | 0.24 | 0.24 | 0.78 |
| excitement / head, họ giữ riêng | 244 | 38 | 0.16 | 29 | 0.34 | 0.26 | 0.74 |
| competence / head, mọi họ | 1327 | 255 | 0.19 | 325 | 0.56 | 0.72 | 0.89 |
| competence / head, họ giữ riêng | 244 | 24 | 0.10 | 37 | 0.35 | 0.54 | 0.89 |
| sophistication / head, mọi họ | 1327 | 44 | 0.03 | 149 | 0.26 | 0.86 | 0.96 |
| sophistication / head, họ giữ riêng | 244 | 8 | 0.03 | 21 | 0.24 | 0.62 | 0.96 |
| ruggedness / head, mọi họ | 1327 | 575 | 0.43 | 163 | 0.84 | 0.24 | 0.75 |
| ruggedness / head, họ giữ riêng | 244 | 104 | 0.43 | 35 | 0.77 | 0.26 | 0.79 |

Nhãn Claude (giá trị app đang hiện cho font Google):

| chiều / nhãn Claude (đang hiện cho font Google) | họ | GF dương | nền | high | precision | recall |
| sincerity | 1358 | 399 | 0.29 | 393 | 0.35 | 0.35 |
| excitement | 1358 | 153 | 0.11 | 271 | 0.25 | 0.44 |
| competence | 1358 | 262 | 0.19 | 502 | 0.43 | 0.83 |
| sophistication | 1358 | 48 | 0.04 | 216 | 0.20 | 0.90 |
| ruggedness | 1358 | 583 | 0.43 | 146 | 0.86 | 0.22 |

Đọc số: Rugged của GF rất rộng (43% họ) nên precision cao, recall thấp. Competence và Sophistication: engine phủ được phần lớn dương của GF nhưng gắn "high" rộng hơn GF nhiều (precision thấp). Sincerity khớp kém cả hai nguồn.

## 4. Tag không ánh xạ → custom tag (tên tiếng Anh gốc, `source=google`)

Cộng thêm các tag class ở mục 2 ghi "KHÔNG → custom tag". `[nhóm] số họ`:

Active [Expressive] 93; Artistic [Expressive] 170; Awkward [Expressive] 306; Business [Expressive] 379; Calm [Expressive] 332; Childlike [Expressive] 118; Cute [Expressive] 79; Fancy [Expressive] 69; Futuristic [Expressive] 86; Happy [Expressive] 113; Innovative [Expressive] 58; Loud [Expressive] 128; Playful [Expressive] 210; Stiff [Expressive] 107; Vintage [Expressive] 614; Easy Reading [Purpose] 13; Learn To Write [Purpose] 125; Christmas [Seasonal] 46; Diwali [Seasonal] 54; Halloween [Seasonal] 44; Hanukkah [Seasonal] 33; Holi [Seasonal] 73; Kwanzaa [Seasonal] 53; Lunar New Year [Seasonal] 46; Valentine's Day [Seasonal] 80; Barcode [Special use] 7; Redaction [Special use] 5; Symbols [Special use] 13; Art Deco [Theme] 9; Art Nouveau [Theme] 4; Blobby [Theme] 18; Distressed [Theme] 47; Medieval [Theme] 13; Techno [Theme] 70; Tuscan [Theme] 6; Wacky [Theme] 53; Woodtype [Theme] 23

Không đề xuất tạo tag cho `/Quality/*` (điểm chấm chất lượng nội bộ của GF, app không hiện).

## Giới hạn

- Số đo class lấy từ `classify_v2` chạy riêng trên file Regular, chưa qua toàn bộ pipeline của app (chỉnh theo index, ghi đè người dùng).
- Khớp subclass thấp ở nhiều dòng "cùng định nghĩa" (vd. rounded, slab, pixel, blackletter): ánh xạ sẽ đổi kết quả hiển thị đáng kể so với hiện nay.
- Head được đo trên mọi họ có tag Expressive, gồm cả họ đã dùng để huấn luyện head.

## Backlog sau 1.0 (chủ dự án duyệt, chưa làm)

- Huấn luyện lại phần chấm Personality (Aaker) của engine, dùng Feeling tag của Google Fonts làm nhãn người gắn; số ở mục 3 là mốc trước khi huấn luyện.
- Đo lại trên một mẫu blind mới (không dùng lại mẫu cũ).
- Đánh giá phải tách họ có trong tập huấn luyện khỏi họ để đo.
- Chỉ dùng gói thuê bao, không dùng API trả phí.
