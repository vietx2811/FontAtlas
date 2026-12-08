# CI

Một cổng duy nhất: **CI trên máy Mac của dự án**. Repo nguồn là private, không chờ GitHub Actions.

`bash tools/ci/local_ci.sh <ref>` ghi git note `refs/notes/ci`: `<pass\|fail> tree=… qa=… mode=…`.

| Chế độ | Kiểm gì | Đủ cho |
|---|---|---|
| light (mặc định) | npm ci, tsc, vitest, vite build, THIRD-PARTY-NOTICES, các test công cụ, tauri debug build, **native QA** | `dev/mvp` |
| `--full` | thêm `cargo test --workspace`, bindings không lệch, `clippy -D warnings` | `main` |

`--full` chạy `clippy` trước `cargo test`; clippy đỏ thì bỏ các bước Rust và native QA còn lại. Sau khi lấy khoá, mọi nguồn Rust trong checkout CI được `touch` để cargo không dùng lại artifact của nhánh khác. Thử: `bash tools/ci/test_ci_order.sh`.

Light **không** chạy test Rust: đổi mã Rust thì chạy `--full` trước khi vào `dev/mvp`. Không còn gì kiểm Linux và Windows tự động.

## Luồng gộp

1. `bash tools/ci/local_ci.sh <sha>` (vào `main`: thêm `--full`) → note xanh.
2. `git push origin <sha>:dev/mvp` (hoặc `main`). Hook `pre-push` đọc note của đúng SHA đó.

Lượt light không ghi đè note full của cùng cây. Commit merge được nhận nếu cây trùng cây của một cha đã xanh. Commit chỉ đổi tài liệu cũng cần note.

Bỏ qua có chủ đích: `FONTATLAS_CI_SKIP=1 git push …`.

Workflow trong `.github/workflows`: `ci`, `images`, `qa-spike` chỉ chạy tay (`workflow_dispatch`); `gf-catalog` còn chạy theo lịch.

Cài hook: `bash tools/ci/install_hook.sh`. Hook gọi `tools/ci/pre-push` của worktree đang push, nên push từ nhánh cũ thì dùng luật cũ.

## Thư mục

Đường dẫn riêng của máy không nằm trong repo. Muốn đặt ở ổ dữ liệu thì tạo `~/.fontatlas-ci/env` (không commit), ví dụ:

```bash
export FONTATLAS_CARGO_TARGET="${FONTATLAS_CARGO_TARGET:-/duong/dan/o-du-lieu/cargo-target-shared}"
export FONTATLAS_CI_BUNDLE_HOME="${FONTATLAS_CI_BUNDLE_HOME:-/duong/dan/o-du-lieu/fontatlas-ci/bundle-home}"
export FONTATLAS_QA_TMP="${FONTATLAS_QA_TMP:-/duong/dan/o-du-lieu/qa-tmp}"
```

`local_ci.sh` và `tests/qa/run.sh` nạp file này khi chưa đặt `FONTATLAS_CI_HOME`.

- Cache cargo dùng chung: `FONTATLAS_CARGO_TARGET` (mặc định `~/.fontatlas-ci/cargo-target-shared`).
- Checkout CI: `~/.fontatlas-ci/worktree-shared`. Bản cũ dùng `~/.fontatlas-ci/worktree`.
- Bundle debug chép riêng cho CI: `FONTATLAS_CI_BUNDLE_HOME` (mặc định `~/.fontatlas-ci/bundle-home`), vì phiên khác có thể ghi đè bundle trong cache chung.
- Log từng bước: `~/.fontatlas-ci/runs/<sha>/`.

## Test của chính công cụ

`bash tools/ci/test_<tên>.sh`: `pre_push`, `light`, `ref_resolve`, `online_sources_mock`, `gf_catalog_check`, `gf_prepare`, `gf_publish`, `trash_guard`, `gf_workflow_e2e` (cần bin: `GF_CATALOG_BIN=<gf-catalog> bash tools/ci/test_gf_workflow_e2e.sh`; chạy các bước của gf-catalog.yml với bin thật), `cache`, `queue`, `qa_guard`, `qa_prep`, `qa_preflight`, `patch_names`, `check_images`.

## Màn hình khi chạy native QA

Cửa sổ QA là 1400×920 và được viết cho màn hình @2x. Nếu cửa sổ thấp hơn 900 điểm hoặc màn hình @1x, kết quả có dòng `ENV: màn hình nhỏ …` (chỉ cảnh báo; `FONTATLAS_QA_STRICT_ENV=1` thì tính là đỏ). Bước đỏ kèm dòng này: trả độ phân giải thường rồi chạy lại trước khi điều tra mã. Thử: `bash tools/ci/test_qa_report.sh`.

## Build/test Rust trên target dùng chung của worker

Dùng `bash tools/dev/cargo_dev.sh <lệnh cargo>` thay vì gọi `cargo` thẳng: script khoá target, chạm lại nguồn trong khoá rồi mới chạy, để không chạy nhầm bản build của worktree khác. Khai báo target bằng `FONTATLAS_DEV_TARGET` (biến môi trường hoặc `~/.fontatlas-ci/env`). Thử: `bash tools/dev/test_cargo_dev.sh`.
