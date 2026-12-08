# Chấm mù Similar đợt 2 (PLAN2)

175 thẻ = 5 khởi động (không tính) + 165 câu chính + 5 câu lặp ẩn. 40 font gốc: 30 sans, 10 khác (display 3, handwriting 3, serif 2, mono 2). Mỗi font gốc 3–6 ứng viên từ: Similar hiện tại (top 2), 3 tầng · Giống tổng thể (top 2), 3 tầng · Giống chi tiết (top 1), 1 đối chứng hạng 20–60. Tất cả so ở bản Regular, không hiện tên.

Dựng 2026-12-04 trên google/fonts (ofl, 1720 họ có file đứng ≤ 600 KB → 3589 face, 3506 có ảnh SigLIP2), seed 20261204.

| Tệp | Vai trò |
|---|---|
| `index.html` | trang chấm (cần `fonts/` cùng cấp) |
| `fonts/` | 153 font, ~36 MB, không commit; gói gửi chủ app nằm ở Project Files `similar-blind2/` |
| `key.json` | nguồn + hạng + số đo 3 tầng của từng thẻ. Không đưa cho người chấm |

## Dựng lại (trong `UX/src-tauri`)

```
cargo run --release -p fontatlas-eval --bin similar_blind -- --gf ~/fontatlas-ref/google-fonts --out ../../docs/team/eval/similar/blind2 \
  --embed-model <siglip2 vision.safetensors> --embed-cache <cache.json>
```

## Tính kết quả

```
cargo run --release -p fontatlas-eval --bin similar_blind -- --score similar-blind-2-results.json --key ../../docs/team/eval/similar/blind2/key.json
```

In: nhiễu (câu lặp), điểm TB top 1/top 2 từng cách xếp, hồi quy ra λ₂/λ₃, mức trừ điểm theo từng tiêu chí "khác rõ ở".

Lưu ý: vài font gốc có ứng viên cùng siêu họ (Alumni Sans ↔ Alumni Sans SC, Encode Sans các độ rộng). Giữ lại vì Similar thật cũng trả các họ này; khi phân tích có thể tách riêng.
