# Pha 0 kết nối AI (MCP): kết quả kiểm chứng

> 08 · 2026-12-01 · nền `dev/mvp` `00ffa73b` · macOS · mã thử bỏ đi, chỉ dữ liệu tạm từ font fixture.
> Liên quan: `docs/team/plans/2026-12-01-ai-mcp-connector.md`.

## 1. `rmcp` bản mới
- `rmcp` **3.12.0** (Apache-2.0, Rust ≥ 1.88): mã spike viết cho 3.5.1 build được **không phải sửa**.
- `initialize` (2025-11-25) → `tools/list` → `tools/call` đúng; `face_id` kiểu `../../etc/passwd` bị trả `-32602`.
- `server/discover` (spec 2026-07-28) trả đủ các phiên bản 2024-11-05 → 2026-07-28; `tools/list` kiểu mới chạy.
- stdout chỉ có JSON-RPC, log ở stderr.
- Cần làm: đặt `serverInfo` (hiện ra tên mặc định `rmcp`).
- Chưa kiểm: nối từ một AI app thật bằng bản này.

## 2. Mở dữ liệu chỉ đọc (`Store::open_reader`)

| Tình huống | Kết quả |
|---|---|
| App đã đóng sạch | mở và đọc được; byte của `library.db`/`user.db` không đổi; sinh thêm file `-wal` (rỗng) và `-shm` |
| App đang mở và vừa ghi | thấy dữ liệu đã commit còn trong WAL, cả lần ghi sau khi đã mở |
| App đang giữ giao dịch ghi | đọc ngay, không bị chặn |
| App bị tắt đột ngột (còn WAL), reader là kết nối duy nhất | đọc đủ; không checkpoint, byte `.db` không đổi |
| Chưa từng chạy app | lỗi "unable to open database file", không tạo file |
| Thư mục không ghi được | lỗi "readonly database" (WAL cần ghi `-shm`) |
| Cố ghi qua reader | bị từ chối |

**Hai chỗ phải siết khi làm pha 1:**
1. `user.db` được `ATTACH` ở chế độ đọc-ghi; việc chặn ghi chỉ dựa vào `PRAGMA query_only`. Đường MCP nên attach bằng URI `mode=ro` (cần kiểm thêm với WAL).
2. `open_reader` chỉ kiểm phiên bản lược đồ của `user.db`, **không kiểm `library.db`**. Server MCP cần kiểm cả hai và báo "mở Font Atlas một lần".

## 3. Dựng Index, 5000 face (bản release)

| | Đo được |
|---|---|
| `open_reader` | 0,5–0,6 ms |
| `IndexBundle::build` | **140–175 ms** (5 lần) |
| `library.db` | 41 MB |

Đo khi máy đang tải rất nặng (load 80+), nên lúc rảnh nhiều khả năng nhanh hơn. Kết luận: dựng Index khi tool cần lần đầu là đủ, không cần giữ sẵn trên đĩa.
**Giới hạn của phép đo:** 5000 face là bản sao của 6 font mẫu và **không có embedding**; thư viện thật có embedding sẽ nạp thêm, phải đo lại trong pha 1.

## 4. Chưa kiểm
Đọc trong lúc app đang migrate lược đồ; `find_similar` với embedding; Windows; mở DB khi thư mục dữ liệu nằm trên ổ mạng.
