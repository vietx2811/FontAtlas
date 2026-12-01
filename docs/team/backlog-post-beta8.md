# Backlog sau beta.8

## `cloudOnlyCount` cũ ~12 s sau khi huỷ tải iCloud (✕)

Trạng thái: **chưa làm**. Beta.8 chấp nhận độ trễ (số tự đúng lại, ghi trong release notes).

**Hiện trạng** (suy ra từ code, chưa đo)

- `list_sources` không stat file. Số = face ở vị trí `cloud_only=1` + meta `cloud_unseen:<source_id>`.
- File Provider vẫn tải nốt sau ✕. Đợt tải thư mục chỉ cập nhật số qua lượt quét lại (`rescan_queued` hoặc watcher); callback `on_local` chỉ gắn ở downloader preview.
- `cloud_watch.rs`: lô sự kiện có stub/dataless chờ yên `QUIET × 4` = 8 s (tối đa 30 s) rồi mới quét.

**Đề xuất** (chỉ nguồn cloud có số > 0; chỉ stat bằng `is_dataless`, không mở file, không kích tải)

1. `list_sources` stat lại các path `cloud_only=1`, gọi `refresh_cloud_flag` cho path đã về.
2. File chưa từng phân tích không có path trong DB: giữ trong bộ nhớ danh sách placeholder của lượt quét cuối, stat lại và ghi lại meta. Sau khi khởi động lại thì dùng số meta tới lượt quét đầu. Không walk lại cả cây mỗi lần gọi.
3. Giới hạn mỗi nguồn 1 lần / 2 s.

Nên làm kèm (ngoài phạm vi 1–3): khi phát hiện file đã về thì `enqueue_follow_up` một lượt quét để phân tích.

**FE (05):** BE chỉ tính lại khi được gọi, nên sau huỷ hoặc khi đang tải cần poll `list_sources` ngắn (ví dụ mỗi 2 s trong ~20 s). Refetch một lần ngay sau ✕ là chưa đủ nếu file chưa tải xong.

**Chi phí** (ước, chưa đo): vài trăm placeholder < 10 ms mỗi lần gọi, vài nghìn là vài chục ms. Không đổi schema, DTO hay binding. Khoảng nửa ngày, gồm test với probe giả.
