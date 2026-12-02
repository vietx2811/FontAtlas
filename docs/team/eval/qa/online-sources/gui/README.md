# GUI QA Online Sources (debug, dữ liệu tạm)

`run12.py` (driver) + `qa12.js` (kịch bản chạy trong app qua `FONTATLAS_QA_SCRIPT`). Mock catalogue/file server loopback (`tools/online-sources-qa`), `FONTATLAS_NET_LOCALONLY=1`, khoá QA native, dữ liệu trong thư mục tạm của lượt.

```bash
python3 docs/team/eval/qa/online-sources/gui/run12.py --app "<…/Font Atlas.app/Contents/MacOS/app>" --q <thư mục chạy> --shots <thư mục ảnh ngoài repo> [--phases 1,2,3,4] [--trash-dir]
```

- Pha 1: danh mục, tải + bật thật (scope Session), sha sai, họ nhiều file hỏng, huỷ giữa chừng, đường tự động (broker `/v1/ensure` giả plugin → `fetching` → `gf_auto_recent` → `gf_auto_undo`), `miss:false`, họ không có trên Google, tắt nguồn trực tuyến, cập nhật v1→v2 (phát hiện + lỗi), tương phản chữ Sidebar, ảnh cửa sổ thật.
- Pha 2: đổi thư mục tải: không ghi được, đường dẫn trong một file, chuyển (move) sang tên có dấu cách + Unicode (cùng ổ giữ inode, chỗ cũ trống, provenance còn, font đang bật vẫn bật ở đường dẫn mới, không gọi mạng), đổi không chuyển, trỏ lại.
- Pha 3: offline có cache (danh mục từ cache, tải lỗi không file dở, họ đã tải vẫn bật), tắt nguồn (0 yêu cầu dù TTL ngắn), bật lại (không bão yêu cầu).
- Pha 4: không cache + offline (dữ liệu mới), rồi có mạng lại.
- Pha 5 (dữ liệu mới): broker `ensure` có `doc` khi CHƯA có danh mục (khởi động offline, không cache) → làm mới lười → `fetching` → tải + bật; redirect sang host lạ (mock `redirect` → 192.0.2.1) bị chặn, không có kết nối tới host đó; đổi thư mục khi đang tải → `busy`.
- Mọi pha: không kết nối ra ngoài loopback (`check_no_remote.sh` trên PID của app), không mục mới trong `~/.Trash` thật, không còn font QA đăng ký trong CoreText.
- Thùng rác: bản debug với `FONTATLAS_DATA_DIR` luôn dùng Thùng rác giả `<data>/trash-sim` (không cần biến riêng); các ca cập nhật thật (6f–6h) và gỡ bản tải + Hoàn tác (R1–R6) kiểm file ở đó và chốt `~/.Trash` thật không có mục mới.
- Ảnh chụp: `qa-snap` (tiff→png) KHÔNG có vibrancy nên Sidebar trông gần như trắng; ảnh đúng là `screencapture -l` cửa sổ thật (op `shot`).
