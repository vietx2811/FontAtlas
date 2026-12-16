# Thử đoán tag Google Fonts bằng kNN — kết quả hold-out

Ngày 2026-12-16. **Không đưa vào sản phẩm**: anh chủ chốt tag Google Fonts chỉ gắn cho font Google (tag gốc), không đoán cho font khác.
Mã thử nằm ở nhánh `ai/100-gftag-unify` (commit 7d1493bc, không merge). Tài liệu này chỉ giữ số liệu tổng hợp.

## Cách đo

- Dữ liệu: vector ảnh SigLIP2 (ảnh mẫu bản Regular) của 1710 họ Google Fonts; nhãn = `gf-tags-families.csv`, điểm ≥ 50.
- Chia 1416 họ học / 294 họ giữ riêng; họ cùng gốc tên hoặc vector gần trùng nằm chung một phía.
- kNN có trọng số (k = 25, nhiệt độ 0.1), trừ vector trung bình. Ngưỡng chọn trên tập học (precision ≥ 0,75); tag "đạt" khi precision hold-out ≥ 0,7 với ≥ 5 lượt đoán.
- Kết quả: 11 tag đạt. Sans, Serif, Slab, Seasonal không tag nào đạt.

## Giới hạn

- Họ không có tag được coi là âm (thiếu nhãn không chắc là sai).
- Chọn tag bật dựa trên chính tập hold-out, số lượt đoán của nhiều tag nhỏ: số precision lạc quan.
- Chỉ đo trên Google Fonts; chưa kiểm precision trên font khác.

## Theo tag

`dương` = số họ mang tag.

| Tag | dương (học) | dương (giữ riêng) | ngưỡng | lượt đoán | precision | recall | đạt |
|---|---|---|---|---|---|---|---|
| `/Expressive/Active` | 69 | 22 | — | 0 | — | 0.00 | không |
| `/Expressive/Artistic` | 125 | 39 | 0.57 | 24 | 0.88 | 0.54 | đạt |
| `/Expressive/Awkward` | 244 | 52 | 0.45 | 44 | 0.64 | 0.54 | không |
| `/Expressive/Business` | 320 | 37 | 0.70 | 12 | 1.00 | 0.32 | đạt |
| `/Expressive/Calm` | 286 | 32 | 0.53 | 39 | 0.69 | 0.84 | không |
| `/Expressive/Childlike` | 48 | 12 | — | 0 | — | 0.00 | không |
| `/Expressive/Competent` | 229 | 26 | — | 0 | — | 0.00 | không |
| `/Expressive/Cute` | 60 | 14 | — | 0 | — | 0.00 | không |
| `/Expressive/Excited` | 118 | 31 | — | 0 | — | 0.00 | không |
| `/Expressive/Fancy` | 48 | 18 | 0.66 | 15 | 0.73 | 0.61 | đạt |
| `/Expressive/Futuristic` | 65 | 13 | 0.53 | 3 | 1.00 | 0.23 | không |
| `/Expressive/Happy` | 96 | 11 | — | 0 | — | 0.00 | không |
| `/Expressive/Innovative` | 52 | 5 | — | 0 | — | 0.00 | không |
| `/Expressive/Loud` | 100 | 24 | 0.52 | 10 | 0.80 | 0.33 | đạt |
| `/Expressive/Playful` | 170 | 29 | 0.59 | 7 | 0.86 | 0.21 | đạt |
| `/Expressive/Rugged` | 488 | 87 | 0.60 | 59 | 0.80 | 0.54 | đạt |
| `/Expressive/Sincere` | 335 | 56 | 0.85 | 0 | — | 0.00 | không |
| `/Expressive/Sophisticated` | 35 | 9 | 0.57 | 6 | 0.67 | 0.44 | không |
| `/Expressive/Stiff` | 87 | 19 | 0.48 | 10 | 0.90 | 0.47 | đạt |
| `/Expressive/Vintage` | 467 | 126 | 0.50 | 107 | 0.80 | 0.68 | đạt |
| `/Sans/Geometric` | 94 | 25 | 0.41 | 9 | 0.67 | 0.24 | không |
| `/Sans/Glyphic` | 18 | 6 | — | 0 | — | 0.00 | không |
| `/Sans/Grotesque` | 73 | 13 | 0.49 | 2 | 0.50 | 0.08 | không |
| `/Sans/Humanist` | 342 | 39 | — | 0 | — | 0.00 | không |
| `/Sans/Neo Grotesque` | 66 | 24 | — | 0 | — | 0.00 | không |
| `/Sans/Rounded` | 72 | 13 | — | 0 | — | 0.00 | không |
| `/Sans/Superellipse` | 55 | 11 | — | 0 | — | 0.00 | không |
| `/Serif/Didone` | 16 | 3 | — | 0 | — | 0.00 | không |
| `/Serif/Fat Face` | 5 | 3 | — | 0 | — | 0.00 | không |
| `/Serif/Humanist Venetian` | 23 | 7 | — | 0 | — | 0.00 | không |
| `/Serif/Modern` | 29 | 4 | — | 0 | — | 0.00 | không |
| `/Serif/Old Style Garalde` | 46 | 7 | 0.52 | 0 | — | 0.00 | không |
| `/Serif/Scotch` | 10 | 2 | — | 0 | — | 0.00 | không |
| `/Serif/Transitional` | 114 | 18 | — | 0 | — | 0.00 | không |
| `/Slab/Clarendon` | 9 | 7 | — | 0 | — | 0.00 | không |
| `/Slab/Geometric` | 11 | 1 | — | 0 | — | 0.00 | không |
| `/Slab/Humanist` | 25 | 6 | — | 0 | — | 0.00 | không |
| `/Script/Formal` | 49 | 16 | 0.65 | 10 | 0.70 | 0.44 | đạt |
| `/Script/Handwritten` | 113 | 32 | 0.34 | 20 | 0.70 | 0.44 | đạt |
| `/Script/Informal` | 99 | 29 | 0.62 | 4 | 0.75 | 0.10 | không |
| `/Script/Upright Script` | 34 | 7 | — | 0 | — | 0.00 | không |
| `/Theme/Art Deco` | 8 | 1 | — | 0 | — | 0.00 | không |
| `/Theme/Art Nouveau` | 3 | 1 | — | 0 | — | 0.00 | không |
| `/Theme/Blackletter` | 17 | 2 | 0.22 | 0 | — | 0.00 | không |
| `/Theme/Blobby` | 13 | 3 | — | 0 | — | 0.00 | không |
| `/Theme/Brush` | 44 | 7 | — | 0 | — | 0.00 | không |
| `/Theme/Distressed` | 39 | 6 | — | 0 | — | 0.00 | không |
| `/Theme/Inline` | 8 | 2 | — | 0 | — | 0.00 | không |
| `/Theme/Medieval` | 12 | 1 | 0.36 | 1 | 1.00 | 1.00 | không |
| `/Theme/Pixel` | 30 | 13 | 0.20 | 11 | 1.00 | 0.85 | đạt |
| `/Theme/Shaded` | 7 | 3 | — | 0 | — | 0.00 | không |
| `/Theme/Stencil` | 11 | 1 | — | 0 | — | 0.00 | không |
| `/Theme/Techno` | 49 | 21 | 0.66 | 4 | 1.00 | 0.19 | không |
| `/Theme/Tuscan` | 4 | 2 | — | 0 | — | 0.00 | không |
| `/Theme/Wacky` | 45 | 8 | — | 0 | — | 0.00 | không |
| `/Theme/Woodtype` | 15 | 7 | — | 0 | — | 0.00 | không |
| `/Seasonal/Christmas` | 38 | 6 | — | 0 | — | 0.00 | không |
| `/Seasonal/Diwali` | 48 | 5 | — | 0 | — | 0.00 | không |
| `/Seasonal/Halloween` | 38 | 4 | 0.43 | 1 | 0.00 | 0.00 | không |
| `/Seasonal/Hanukkah` | 28 | 3 | — | 0 | — | 0.00 | không |
| `/Seasonal/Holi` | 57 | 13 | — | 0 | — | 0.00 | không |
| `/Seasonal/Kwanzaa` | 35 | 9 | — | 0 | — | 0.00 | không |
| `/Seasonal/Lunar New Year` | 38 | 5 | — | 0 | — | 0.00 | không |
| `/Seasonal/Valentine\` | 0 | 0 | — | 0 | — | — | không |
