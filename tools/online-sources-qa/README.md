# QA Online Sources: mock catalogue + mock file server

Công cụ để thử Online Sources (đặc tả: `docs/superpowers/specs/2026-12-02-online-sources-design.md`) mà **không gọi mạng thật**.
Chỉ stdlib Python 3, chỉ nghe `127.0.0.1`, chỉ phục vụ fixture OFL có sẵn trong repo (tên đã đổi bằng `patch_font_names.py`, hậu tố `FAGF`, nên không đụng font thật đã cài).

| File | Việc |
|---|---|
| `gf_mock.py build <thư mục> [--gf-catalog-bin BIN]` | dựng catalogue v1/v2 (gzip) + file; với `--gf-catalog-bin` (bin `gf-catalog` của crate `fontatlas-gfonts`) catalogue do chính bin đó sinh từ một repo google/fonts giả (`METADATA.pb` + file), bản tự sinh giữ ở `*.json.gz.py`; test so hai bản (giống hệt trên `dae0dbac`): 10 họ ở v1; v2 đổi byte của **Fira Sans FAGF** (sha mới) và thêm **Miltonian FAGF** |
| `gf_mock.py serve <thư mục> [--port 0] [--portfile F]` | chạy server; in `READY {"port":…,"gf_catalog_url":…,"gf_raw_base":…,"control":…}` |
| `check_managed.py <managed> <catalogue.gz> [--expect "A,B"]` | bất biến thư mục tải: sha256 khớp catalogue + provenance, giấy phép, không file dở |
| `check_no_remote.sh <pid>` | tiến trình (PID của mình) không có kết nối ngoài loopback |
| `trim_real_catalog.py <gf-catalog.json.gz thật>` | thu nhỏ catalogue thật (của `tools/gf-catalog`, 02) về các họ có font fixture nguyên bản trong repo (khớp sha256) → `fixtures/gf-catalog.real-subset.json.gz` (10 họ, metadata thật, không có font) |
| `rust/mock_compat.rs` | test Rust chép vào `crates/fontatlas-gfonts/tests/`: mock và bản thu nhỏ phải đọc được bằng `Catalog::from_gz` (đã chạy xanh trên `feat/online-sources-store@dae0dbac`) |
| `tools/ci/test_online_sources_mock.sh` | test của chính các công cụ trên (37 ca) |

## Server

- `GET /release/gf-catalog.json.gz` giả asset catalogue của release; `GET /raw/<commit>/<path>` giả `raw.githubusercontent.com/google/fonts/<commit>/<path>` (file font và `OFL.txt`).
- Điều khiển (chỉ để test): `POST /__ctl` với JSON gộp vào trạng thái:
  `catalogue: "v1"|"v2"`, `offline: true` (đóng kết nối, không trả lời), `corrupt: ["chuỗi con path"]` (sai 1 byte cuối, cùng độ dài ⇒ sha256 sai),
  `truncate: [...]` (gửi nửa file rồi ngắt), `status: {"chuỗi con": 503}`, `delay_ms`, `bytes_per_sec` (tải chậm để huỷ giữa chừng).
  `POST /__reset` về mặc định + xoá log; `GET /__state` (có `max_inflight_raw`: số yêu cầu `/raw` đồng thời tối đa); `GET /__log[?clear=1]` log từng yêu cầu.
- Catalogue theo đúng schema `fontatlas-gfonts` (camelCase): `schemaVersion`, `repoCommit`, `families[{family, dir, category (SANS_SERIF…), designers, license, dateAdded, axes, subsets, vietnamese, styles[{style, weight, postScriptName, fullName, file}], files[{path, sha256, size}], licenseFile}]`.
  Tên file theo kiểu google/fonts, có `[wght]`, `,` → URL phải mã hoá `%5B…%5D` (server giải mã). v1 và v2 phân biệt bằng `repoCommit` (`1111…` / `2222…`).
- Giấy phép trong mock là một file OFL có sẵn của repo (chỉ để kiểm "có giấy phép", không phải của đúng họ).

## Cách app trỏ vào mock (đề xuất cho 02; chỉ bản debug, release bỏ qua)

| Biến môi trường | Ý nghĩa |
|---|---|
| `FONTATLAS_GF_CATALOG_URL` (= `gf_catalog_url`) | URL catalogue (thay URL asset release), vd `http://127.0.0.1:<port>/release/gf-catalog.json.gz` |
| `FONTATLAS_GF_RAW_BASE` (= `gf_raw_base`) | gốc thay (font ở `<gf_raw_base>/<repoCommit>/<path>`) cho `https://raw.githubusercontent.com/google/fonts`, vd `http://127.0.0.1:<port>/raw` |
| `FONTATLAS_GF_CATALOG_TTL_SECS` | thay "tối đa 1 lần/ngày" để thử cập nhật mà không đợi |
| `FONTATLAS_NET_LOCALONLY=1` | từ chối mọi kết nối không phải loopback (chốt an toàn: lỡ quên đặt hai biến trên thì KHÔNG ra mạng thật) |

Đặt hai biến URL mà không có host loopback ⇒ chỉ http loopback được phép (https bắt buộc với mọi host khác). `gf_catalog_url` / `gf_raw_base` là tên Lead nêu cho cấu hình; nếu là khoá settings thay vì biến môi trường thì harness đặt bằng `set_setting` (cùng giá trị).

## Cách dùng nhanh

```bash
python3 tools/online-sources-qa/gf_mock.py build "$Q/mock"
python3 tools/online-sources-qa/gf_mock.py serve "$Q/mock" --portfile "$Q/mock.json" &   # SPID=$!  (dừng bằng chính PID này)
curl -s -X POST -d '{"corrupt":["roboto.ttf"]}' "$(jq -r .control "$Q/mock.json")/__ctl"
python3 tools/online-sources-qa/check_managed.py "$FONTATLAS_DATA_DIR/<managed>" "$Q/mock/catalogue.v1.json.gz" --expect "Roboto FAGF"
```

Kịch bản và tiêu chí đạt: `docs/team/eval/qa/online-sources/SCENARIOS.md`.

## Thùng rác thật

Mọi test dùng `tools/ci/lib_trash_guard.sh` (`trash_guard_begin` / `trash_guard_end`): nếu `~/.Trash` có thêm mục trong lúc test chạy thì test đỏ (chỉ đọc, không xoá gì).
Các luồng của app chuyển file vào Thùng rác (Cập nhật font, Gỡ bản tải, giải quyết trùng) dùng `crate::trash::trash_item` = Thùng rác hệ điều hành, nên **GUI QA của các luồng đó cần
một biến chỉ-debug `FONTATLAS_TRASH_DIR`** (đề xuất: khi đặt, `trash_item` chuyển (rename) tệp vào thư mục đó thay vì NSFileManager.trashItem); chưa có thì các ca OS-3b/OS-1 "Gỡ bản tải" không chạy được mà không chạm Thùng rác thật.
