# tools/library-qa: công cụ QA Library (07)

Kịch bản: `docs/team/eval/qa/library/SCENARIOS.md`. Chỉ bản debug, thư mục tạm, không mạng, không đụng thư mục/Thùng rác thật.

| Công cụ | Việc |
|---|---|
| `fixtures.py make <dir> [--bulk N]` | dựng cây fixture (watched-a/b, loose, bulk, adobe, unicode, junk) từ font OFL trong repo, đổi tên hậu tố `FALBnnn` |
| `fixtures.py snap/diff` | chụp và so thư mục watched (bất biến I3) |
| `check_library.py` | bất biến I1–I6 cho Library + DB index (chỉ đọc) |
| `disk_image.sh attach/detach` | ảnh đĩa nhỏ (< 1 GB trống) cho LB-7; chỉ tháo thiết bị do chính nó gắn |

Tự kiểm: `bash tools/ci/test_library_qa.sh [--disk]` (`--disk` gắn ảnh đĩa thật bằng hdiutil, chỉ macOS).
Bất biến I1 chưa phụ thuộc kiểu nguồn `Library`: nhận diện bản Library theo đường dẫn dưới thư mục Library. Khi 02 chốt `library_status()`/`FONTATLAS_LIBRARY_DIR`, driver GUI (`gui/`, làm sau theo mẫu `tools/online-sources-qa/gui/`) sẽ dùng chúng.
