# Release checklist (QA/DevOps, chỉ gồm các bước đã có công cụ)

Chạy từ gốc repo, trên nhánh phát hành đã qua `local_ci` (PASS, kèm native QA).

1. **Phiên bản:** `bash tools/release/bump_version.sh <x.y.z>` rồi `bash tools/release/bump_version.sh --check` (6 vị trí phải cùng số); `cargo check` trong `UX/src-tauri` để `Cargo.lock` khớp.
2. **Giấy phép bên thứ ba:** `bash tools/release/third_party_notices.sh` để tạo lại `UX/src-tauri/resources/THIRD-PARTY-NOTICES.txt`, commit nếu đổi, rồi chạy `bash tools/release/third_party_notices.sh --check`. Bước này phải xanh: nó thất bại khi có giấy phép ngoài danh sách cho phép (GPL/LGPL/AGPL, không khai báo…), khi có tệp dữ liệu mới trong `UX/public`, `crates/*/data`, `resources` chưa được kiểm giấy phép (thêm vào `DATA_ITEMS`), hoặc khi file đã commit lệch `Cargo.lock`/`node_modules`. Cần `npm ci` trong `UX/` và cargo đã fetch. Không tải gì.
3. **CI đầy đủ** trên đúng SHA sẽ phát hành: `bash tools/ci/local_ci.sh <ref> --full --no-cache` (note `pass` cùng cây, `mode=full`). Đây là cổng duy nhất, không chờ GitHub Actions.
4. **Build release:** `bash tools/release/build_release.sh`. Nó chạy `third_party_notices.sh --check` và `bump_version.sh --check`, rồi `cd UX && cargo tauri build --bundles app`. Script kiểm `Contents/Resources/THIRD-PARTY-NOTICES.txt` có mặt. Trước khi build, `remap_env.sh` đặt `--remap-path-prefix` (HOME, rustup, CARGO_HOME, repo) và strip debuginfo; sau khi build, `check_app_paths.sh` đỏ nếu app còn đường dẫn máy build. Build đỏ ngay nếu `plugins.updater.pubkey` rỗng (`check_updater_pubkey.sh`). Cần `npm ci` trong `UX/` trước (bước kiểm giấy phép chạy trước `npm ci` của script). Không mở app vừa build (dữ liệu thật của người dùng).
5. **Đóng DMG:** `bash tools/release/make_dmg.sh "<Font Atlas.app>" <out.dmg>`; script từ chối app thiếu `THIRD-PARTY-NOTICES.txt`, ký ad-hoc cả bundle và kiểm chữ ký trước khi đóng.
6. **Gói cập nhật tự động** (chủ dự án cấp khoá trong chính terminal phát hành; không lưu vào file của repo, không dán vào chat):
   - `TAURI_SIGNING_PRIVATE_KEY` hoặc `TAURI_SIGNING_PRIVATE_KEY_PATH`, và `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (bắt buộc: tauri-cli 2.9 không ký được bằng khoá không mật khẩu).
   - `bash tools/release/make_update.sh "<Font Atlas.app>" <thư mục ra> <release notes>` → `FontAtlas_<ver>_aarch64.app.tar.gz`, `.sig`, `latest.json`. Script đỏ nếu khoá ký không khớp `plugins.updater.pubkey` trong `tauri.conf.json`.
   - Khoá một lần cho cả đời sản phẩm: mất khoá riêng thì bản đã cài không nhận được cập nhật nữa. Tạo bằng `cargo tauri signer generate -w <file ngoài repo>` (chủ dự án tự làm).
7. **Phát hành công khai** (repo nguồn private; người dùng chỉ thấy `vietx2811/FontAtlas-releases`). Cần chủ dự án đồng ý trước khi đăng.
   - Gắn tag `v<x.y.z>` trên `main` của repo nguồn.
   - `gh release create v<x.y.z> <out.dmg> --repo vietx2811/FontAtlas-releases --title "Font Atlas <x.y.z>" --notes-file <release notes VI + EN>`; notes ghi SHA commit và SHA-256 của đúng file DMG đã đăng (`shasum -a 256`).
   - Release của app phải là "Latest" (feed đọc `releases/latest/download/latest.json`); release `gf-catalog` giữ `--latest=false`.
   - Đính kèm cả ba file cập nhật vào cùng release (`gh release upload v<x.y.z> <thư mục ra>/*`).
   - Cập nhật `README.md` và ảnh trong repo `FontAtlas-releases` nếu giao diện đổi. Ảnh chỉ dùng font thử (OFL/Apache), không có đường dẫn hay dữ liệu cá nhân.
   - Kiểm không đăng nhập: trang release mở được và file DMG tải được.

Màn Credits trong app trỏ tới `Contents/Resources/THIRD-PARTY-NOTICES.txt` (cạnh `NOTICE-hyperglot.md`, `LICENSE-hyperglot.txt`).
