# CI

Hai cổng, `dev/mvp` và `main` cần **cả hai**:

| Cổng | Chạy ở đâu | Kiểm gì |
|---|---|---|
| (a) CI máy, chế độ light (mặc định) | máy Mac của dự án: `bash tools/ci/local_ci.sh <ref>` | npm ci, tsc, vitest, vite build, THIRD-PARTY-NOTICES, qa-prep-test, install-test, tauri debug build, **native QA**. Ghi git note `refs/notes/ci`: `<pass\|fail> tree=… qa=… mode=…` |
| (b) GitHub Actions `ci` | `.github/workflows/ci.yml` (ubuntu, macOS, Windows) | frontend, `cargo test`, bindings không lệch, `clippy -D warnings`, tauri debug build. Job Windows chỉ cảnh báo, không chặn |

`bash tools/ci/local_ci.sh <ref> --full` chạy thêm cargo test, bindings-drift và clippy trên máy (dùng khi phát hành, hoặc khi GitHub không dùng được).

## Luồng gộp

1. `bash tools/ci/local_ci.sh <sha>` → note xanh.
2. `git push origin <sha>:refs/heads/int/<chủ đề>` rồi đợi workflow `ci` xanh trên SHA đó.
3. Fast-forward: `git push origin <sha>:dev/mvp` (hoặc `main`, khi đó bước 1 phải thêm `--full`). Hook `pre-push` kiểm cả hai.

`dev/mvp` nhận note `mode=light`; **`main` đòi `mode=full`** (`local_ci.sh <sha> --full`). Lượt light không ghi đè note full của cùng cây.

Ngoại lệ: mọi file đổi so với nhánh đích trên remote đều là `docs/**` hoặc `*.md` (ci.yml bỏ qua) thì chỉ cần (a). Không miễn nếu một file đó được Rust `include_str!`/`include_bytes!` hoặc UX import `?raw` (vd `docs/team/eval/…`).
`ci.yml` còn bỏ qua `.claude/**` và `LICENSE*`, nhưng hook **không** miễn cho chúng: commit chỉ đổi các file này sẽ không có lượt GitHub
và phải đẩy bằng `FONTATLAS_CI_SKIP=1`.

Hook hỏi GitHub bằng `gh run list` (cần `gh auth login`); không hỏi được thì chặn. Bỏ qua có chủ đích: `FONTATLAS_CI_SKIP=1 git push …`.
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
