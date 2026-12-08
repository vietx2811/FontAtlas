# Đặc trưng anatomy2 đã ship: tính lại trên phần chọn ngẫu nhiên

Ngày 2026-12-09. Không chạy lại bộ dò, không sửa ngưỡng: dùng đúng dự đoán và nhãn gold của các lượt tập kín cũ, chỉ lọc họ.

## Vì sao
Gold đợt 1 (seed `20261205`) lấy trước 163/300 họ theo dự đoán của máy để đủ lớp hiếm; gold apex (seed `20261206`) tương tự. Họ như vậy khó thành ca hụt, nên recall lớp hiếm trên cả tập đẹp hơn thực.

## Cách tách
- Đợt 1: dựng lại việc chọn bằng đúng công cụ `c2ac92af` và `select.py`; ra trùng 300/300 họ và cách chia dev/kín. Phần ngẫu nhiên trong tập kín: 98/200 họ. Số trên cả tập khớp từng giá trị với `HELDOUT`.
- Apex: cột `stratum` có sẵn. Phần ngẫu nhiên trong tập kín: 24 họ. Cột "Cả tập" của apex là số trong `HELDOUT`, gồm cả 18 họ bổ sung (cũng chọn theo dự đoán máy).
- Phần ngẫu nhiên rút từ pool đã bớt các họ máy chọn trước, nên recall ở đó có thể thấp hơn thực một chút.

## Quy tắc Beta
Beta nếu cả tập có recall < 90% hoặc < 20 mẫu (như cũ), HOẶC phần ngẫu nhiên có recall < 80% hoặc < 20 mẫu. Không giá trị nào được gỡ Beta.

**Đọc nhãn Beta cho đúng:** với lớp hiếm, phần ngẫu nhiên quá ít mẫu, nên đây là Beta do thiếu mẫu, chưa phải bằng chứng bộ dò kém.

| Đặc trưng | Giá trị | Cả tập | Beta cũ | Ngẫu nhiên | Beta mới |
|---|---|---|---|---|---|
| `apex_a` | flat | 91/107 | Beta | 14/17 | Beta |
| `apex_a` | round | 16/36 | Beta | 2/4 | Beta |
| `apex_a` | pointed | 4/7 | Beta | 0/1 | Beta |
| `apex_m` | flat | 110/116 |  | 18/18 | **Beta mới** |
| `apex_m` | round | 14/28 | Beta | 2/3 | Beta |
| `apex_m` | pointed | 1/3 | Beta | 0/1 | Beta |
| `apex_v` | flat | 80/90 | Beta | 15/16 | Beta |
| `apex_v` | round | 18/31 | Beta | 2/3 | Beta |
| `apex_v` | pointed | 7/22 | Beta | 0/2 | Beta |
| `apex_w` | flat | 77/89 | Beta | 14/16 | Beta |
| `apex_w` | round | 23/38 | Beta | 2/4 | Beta |
| `apex_w` | pointed | 7/17 | Beta | 0/0 | Beta |
| `cap_i_bars` | yes | 114/124 |  | 61/66 |  |
| `cap_i_bars` | no | 69/72 |  | 30/31 |  |
| `dot_shape` | round | 120/124 |  | 71/75 |  |
| `dot_shape` | square | 34/35 |  | 16/17 | **Beta mới** |
| `dot_shape` | other | 9/11 | Beta | 0/0 | Beta |
| `figures_default` | lining | 155/170 |  | 83/91 |  |
| `figures_default` | oldstyle | 23/27 | Beta | 3/6 | Beta |
| `four_top` | open | 48/51 |  | 15/17 | **Beta mới** |
| `four_top` | closed | 138/145 |  | 76/80 |  |
| `m_legs` | vertical | 126/132 |  | 66/69 |  |
| `m_legs` | splayed | 20/23 | Beta | 3/4 | Beta |
| `one_flag` | flag | 56/62 |  | 26/26 |  |
| `one_flag` | flag_foot | 104/116 | Beta | 63/69 | Beta |
| `one_flag` | bare | 17/18 | Beta | 1/2 | Beta |
| `seven_bar` | yes | 4/4 | Beta | 0/0 | Beta |
| `seven_bar` | no | 184/196 |  | 93/98 |  |
| `zero_style` | plain | 151/161 |  | 91/96 |  |
| `zero_style` | slashed | 20/22 |  | 1/2 | **Beta mới** |
| `zero_style` | dotted | 14/15 | Beta | 0/0 | Beta |

## Mức cả đặc trưng trên phần ngẫu nhiên
- apex_a: trả lời 18/22, đúng 16/18
- apex_m: trả lời 21/22, đúng 20/21
- apex_v: trả lời 18/21, đúng 17/18
- apex_w: trả lời 17/20, đúng 16/17
- cap_i_bars: trả lời 93/97, đúng 91/93
- dot_shape: trả lời 88/92, đúng 87/88
- figures_default: trả lời 86/97, đúng 86/86
- four_top: trả lời 92/97, đúng 91/92
- m_legs: trả lời 70/73, đúng 69/70
- one_flag: trả lời 92/97, đúng 90/92
- seven_bar: trả lời 93/98, đúng 93/93
- zero_style: trả lời 92/98, đúng 92/92

`apex_a` đúng 16/18 (89%), hơi dưới ngưỡng ship 90%; mẫu quá nhỏ để kết luận. Các đặc trưng còn lại đúng ≥ 90%.
