# Online Sources: kịch bản QA (07)

Căn cứ: `docs/superpowers/specs/2026-12-02-online-sources-design.md`. Công cụ: `tools/online-sources-qa/` (mock catalogue + file server, bộ kiểm).
Quy tắc chung: CI không gọi mạng thật (mọi test đặt `FONTATLAS_GF_*` về mock + `FONTATLAS_NET_LOCALONLY=1`); chỉ fixture OFL có hậu tố `FAGF`; GUI QA chỉ bản debug, `FONTATLAS_DATA_DIR` tạm, thư mục tải nằm trong thư mục tạm của lượt; dừng tiến trình theo PID của mình.
Mức: **R** = test Rust có mock (CI), **G** = GUI QA trên bản debug, **C** = kiểm bằng script (`check_managed.py`, log của mock, `check_no_remote.sh`).
Mọi ca G kết thúc bằng: `check_no_remote.sh <pid app>` (không kết nối ngoài loopback) và `check_managed.py` (bất biến thư mục tải).

## OS-1 Tải + xác minh sha256
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 1a | Bật một họ chưa tải (Oswald FAGF) | khay có việc tải, tiến độ; thư mục `<managed>/Oswald FAGF/` có font + giấy phép + `provenance.json` (commit, URL, sha256, ngày); sha khớp catalogue; font đang bật (CoreText); `check_managed` sạch | G,C |
| 1b | `corrupt:["oswald_vf"]` rồi bật | việc báo lỗi (khoá vi+en), **không** còn thư mục/file dở, font không bật, thư viện không có font mới; `reset` rồi bấm thử lại → như 1a | R,G,C |
| 1c | `truncate` / `status 503` / `status 404` | như 1b; lỗi phân biệt được (mạng / không có file) | R,G |
| 1d | Họ nhiều file (Roboto FAGF: 2 file), chỉ 1 file `corrupt` | cả họ bị huỷ nguyên tử: không có nửa họ trong thư mục tải, không bật | R,C |
| 1e | `bytes_per_sec` thấp, ✕ huỷ giữa chừng | dừng hẳn, không file dở, không bật; log mock không còn yêu cầu mới sau khi huỷ | G,C |
| 1f | Xem trước (card chưa tải) | tối đa 4 yêu cầu `/raw` đồng thời (`max_inflight_raw ≤ 4`), chỉ style Regular; file xem trước KHÔNG nằm trong thư mục tải, KHÔNG được index (số font thư viện không đổi) | G,C |

## OS-2 Offline / tắt nguồn trực tuyến
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 2a | Settings: tắt "Dùng nguồn trực tuyến" | `__log` rỗng sau ≥ 60 s (kể cả mở lại app, kiểm font thiếu, mở Pairing); `check_no_remote`; mục Online Sources xám + tooltip; font đã tải vẫn bật/dùng được | G,C |
| 2b | Bật lại | đúng 1 lần tải catalogue (không bão yêu cầu) | G,C |
| 2c | Có cache catalogue, mock `offline:true` rồi mở app | danh sách họ vẫn hiện từ cache; bật họ chưa tải → lỗi mạng dễ hiểu, không file dở; họ đã tải vẫn dùng được | G |
| 2d | Chưa có cache + mock `offline` | trạng thái trống có nút thử lại, không treo/crash; có mạng lại → thử lại ra danh sách | G |
| 2e | `TTL` mặc định | mở app nhiều lần trong ngày → tối đa 1 yêu cầu catalogue | C |

## OS-3 Cập nhật
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 3a | Đã tải Fira Sans FAGF (v1), mock `catalogue:v2`, làm mới catalogue | **chỉ** Fira có huy hiệu "có bản cập nhật"; đúng 1 thông báo trong khay cho lần cập nhật catalogue này (làm mới lại cùng v2 → không thêm); file trên đĩa **chưa đổi** (không tự cập nhật) | G,C |
| 3b | Bấm Cập nhật | file mới tải **bên cạnh** file cũ, kiểm sha, rồi mới đổi; file cũ vào Thùng rác (kiểm có trong ~/.Trash); thư mục tải khớp catalogue v2 (`check_managed … catalogue.v2`); font vẫn bật nếu trước đó đang bật | G,C |
| 3c | v2 nhưng `corrupt` file Fira, bấm Cập nhật | giữ nguyên bản cũ (còn bật, sha v1), không file dở, báo lỗi; thử lại sau `reset` thành công | R,G,C |
| 3d | Họ chỉ có ở v2 (Miltonian) | hiện trong danh sách, không huy hiệu cập nhật (chưa tải) | G |

## OS-4 Đổi thư mục tải (move)
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 4a | Đường dẫn không ghi được (`chmod a-w`) / cha không tồn tại | từ chối ngay với thông báo, cấu hình cũ giữ nguyên, không file nào bị di chuyển | R,G |
| 4b | Đổi sang thư mục tạm khác, chọn "chuyển các bản đã tải" | **di chuyển** (cùng ổ: rename, inode không đổi; khác ổ nếu có: chép-kiểm-xoá chỉ khi đủ), font đang bật vẫn bật với đường dẫn mới (CoreText), `provenance.json` còn nguyên, thư mục cũ trống; `check_managed` sạch ở chỗ mới; mở lại app vẫn đúng | G,C |
| 4c | Đổi mà KHÔNG chuyển | bản đã tải hiện "không tìm thấy" có cách xử lý rõ, không mất file ở chỗ cũ | G |
| 4d | Đường dẫn có dấu cách + Unicode | như 4b | G |
| 4e | Ngắt giữa lúc chuyển (kill app theo PID của mình) | mở lại: trạng thái nhất quán (mọi font ở đúng một nơi, không nhân đôi, không mồ côi) | G |

## OS-5 Tự lấy từ kiểm file thiết kế
Không cần file thiết kế thật: gửi thẳng broker như plugin CEP/InDesign (bản debug ghi `$D/broker.json` = `{port, token}`):
```bash
P=$(jq -r .port $D/broker.json); T=$(jq -r .token $D/broker.json)
curl -s -X POST -H "Authorization: Bearer $T" -H 'Content-Type: application/json' http://127.0.0.1:$P/v1/ensure \
  -d '{"v":1,"app":"Adobe InDesign 2027","doc":"poster.indd","fonts":[{"ps":"","family":"Roboto FAGF","style":"Regular","miss":true}]}'
```
Phản hồi `results[i].status`: `fetching` (có trên Google, đang tải ngầm, CHƯA dùng được: hỏi lại sau vài giây), `activated`/`already_active`, `missing` (không có ở đâu), `failed` (vd Adobe). `miss:false` = app tự thấy font rồi, broker không tải. `ps` để rỗng khi chỉ biết family, hoặc điền theo tên đã đổi (`RobotoFAGF-Regular`).
**Phụ thuộc:** `fetching` chỉ có khi 02 xong M3 và app nối hook (AppBackend chưa nối: tới lúc đó broker trả `missing`); chưa chạy được 5a–5d trước M3. Code 06: `feat/online-sources-activate`.
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 5a | `ensure` họ có trên mock ("Roboto FAGF"), rồi gửi lại sau vài giây | `fetching` rồi `activated`; **không hộp thoại**; font có trong thư mục tải (`check_managed`); khay "Đã tải từ Google Fonts" kèm Hoàn tác | G,C |
| 5b | Hoàn tác (lệnh UI/Tauri của 05, không qua broker) | font tắt; file vẫn trong thư mục tải (Deactivate không xoá) | G,C |
| 5c | Tắt "Dùng nguồn trực tuyến", `ensure` | `missing` (không phải `fetching`); mock không nhận yêu cầu nào | G,C |
| 5d | Nạp trước Local Folder có cùng PostScript + version, `ensure` | `activated`, mock không có yêu cầu `/raw` | G,C |
| 5e | `ensure` họ không có trên mock | `missing`; "Tìm trên Adobe Fonts" (UI của 05, URL từ `fontatlas_activate::find_on_adobe_url`) mở `https://fonts.adobe.com/search?query=<họ>`, không nằm trong phản hồi broker | G |
| 5f | `miss:false` | không tải, không yêu cầu nào tới mock | C |

## OS-6 Adobe Fonts chỉ đọc
Dựng thư mục giả `<tmp>/Adobe/CoreSync/plugins/livetype/...` (bản sao fixture; `paths.rs` nhận Owner::AdobeFonts theo 4 thành phần liên tiếp `Adobe/CoreSync/plugins/livetype`, phân biệt hoa/thường, ở đâu cũng được kể cả qua symlink, trừ trong `~/Library/Fonts`, `/Library/Fonts`), thêm làm Local Folder.
**Cạm bẫy:** scanner bỏ qua mọi mục có tên bắt đầu bằng `.` (rescan.rs:169), nên `…/livetype/.r/.123.otf` thật sự KHÔNG được quét. Dùng `…/livetype/r/123.otf`, hoặc thêm chính `…/livetype/.r` làm gốc nguồn với file `123.otf`.
Khi kích hoạt font Adobe đó (UI, tự bật hoặc `ensure`): không đăng ký gì, outcome Failed code `managed_by_adobe` (broker: `status:"failed"`), không có dòng activation_state cho hash đó, không file nào bị chép/di chuyển. Test tương đương: `crates/fontatlas-activate/tests/adobe_readonly.rs` (06).
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 6a | Xem card (và thử Bật: `managed_by_adobe`) | nhãn "Quản lý bởi Adobe Creative Cloud / Managed by Adobe Creative Cloud"; nút Bật/Tắt bị vô hiệu + tooltip | G |
| 6b | Chạy một phiên đủ: quét, bật/tắt font thường, tìm, Pairing, Delivery pack | sha256 + mtime của mọi file Adobe giả **không đổi**; không có bản sao nào (tìm theo sha256 trong dữ liệu app, thư mục tải, gói giao) | G,C |
| 6c | Delivery pack có font Adobe | chỉ liệt kê **tên**, không có file trong gói | G,C |
| 6d | Font thiếu, không có trên GF/Local | nút "Tìm trên Adobe Fonts" chỉ mở URL; app không gọi mạng tới Adobe (`check_no_remote`) | G,C |

## Chéo
- Chuỗi `vi` + `en` cho mọi trạng thái (chưa tải / đã tải / đang bật / có cập nhật), mọi lỗi và tooltip; mỗi trạng thái có icon + tooltip.
- Không có telemetry: log mock chỉ chứa `/release/gf-catalog.json.gz` và `/raw/...`, không query/header chứa dữ liệu người dùng (kiểm User-Agent/đường dẫn).
- Dung lượng: tải ~1900 họ không bao giờ xảy ra ngầm (chỉ khi bật); đo số byte `/raw` theo log.
