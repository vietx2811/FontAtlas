# Trục hình dáng đo trực tiếp (shape_*, anatomy2-4)

Số thô trong `face_traits`, điểm 0–100 qua `ShapeReference` (bảng `shape-ref-v1`: Google Fonts, 1 mặt/họ, phân vị cố định; điểm = tỉ lệ tham chiếu nhỏ hơn giá trị, nên "không hoa văn" = 0).

| số | ý nghĩa | kiểm trên tag GF (người gán), AUC |
|---|---|---|
| shape_round | tỉ lệ góc quay mượt | Sans Rounded vs Sans khác 0,93; Script vs chữ văn bản 0,81 |
| shape_inflections | đổi chiều uốn trên mỗi em (Craft) | Brush+Distressed+Handwritten vs văn bản 0,87 |
| shape_extra_contours | contour dư (Ornament; contour chồng = một khối) | Blobby+Woodtype+Fancy 0,79; Expressive/Artistic 0,84 |

## Giới hạn
- Blackletter gần như không phân biệt được bằng shape_inflections (AUC 0,63). Chưa chỉnh riêng.
- Chỉ đo trên 10 chữ mẫu Latin (`noesHOETLR`); font không có các chữ này không có giá trị.
- Ngưỡng nối góc 20° và khử nhiễu uốn 2° là lựa chọn, chưa dò.

Sinh lại bảng: `shape_dump` (fontatlas-eval) trên danh sách `họ<TAB>file` → CSV → `docs/team/eval/shape_reference.py`.
