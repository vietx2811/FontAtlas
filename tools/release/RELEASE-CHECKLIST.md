# Release checklist (QA/DevOps, chỉ gồm các bước đã có công cụ)

Chạy từ gốc repo, trên nhánh phát hành đã qua `local_ci` (PASS, kèm native QA).

1. **Phiên bản:** `bash tools/release/bump_version.sh <x.y.z>` rồi `bash tools/release/bump_version.sh --check` (6 vị trí phải cùng số); `cargo check` trong `UX/src-tauri` để `Cargo.lock` khớp.
2. **Giấy phép bên thứ ba:** `bash tools/release/third_party_notices.sh` để tạo lại `UX/src-tauri/resources/THIRD-PARTY-NOTICES.txt`, commit nếu đổi, rồi chạy `bash tools/release/third_party_notices.sh --check`. Bước này phải xanh: nó thất bại khi có giấy phép ngoài danh sách cho phép (GPL/LGPL/AGPL, không khai báo…), khi có tệp dữ liệu mới trong `UX/public`, `crates/*/data`, `resources` chưa được kiểm giấy phép (thêm vào `DATA_ITEMS`), hoặc khi file đã commit lệch `Cargo.lock`/`node_modules`. Cần `npm ci` trong `UX/` và cargo đã fetch. Không tải gì.
3. **CI đầy đủ** trên đúng SHA sẽ phát hành: `bash tools/ci/local_ci.sh <ref> --full --no-cache` (note `pass` cùng cây, `mode=full`). Đây là cổng duy nhất, không chờ GitHub Actions.
4. **Build release:** `bash tools/release/build_release.sh`. Nó chạy `third_party_notices.sh --check` và `bump_version.sh --check`, rồi `cd UX && cargo tauri build --bundles app`. Script kiểm `Contents/Resources/THIRD-PARTY-NOTICES.txt` có mặt. Không mở app vừa build (dữ liệu thật của người dùng).
5. **Đóng DMG:** `bash tools/release/make_dmg.sh "<Font Atlas.app>" <out.dmg>`; script từ chối app thiếu `THIRD-PARTY-NOTICES.txt`, ký ad-hoc cả bundle và kiểm chữ ký trước khi đóng.
6. **Phát hành công khai** (repo nguồn private; người dùng chỉ thấy `vietx2811/FontAtlas-releases`). Cần chủ dự án đồng ý trước khi đăng.
   - Gắn tag `v<x.y.z>` trên `main` của repo nguồn.
   - `gh release create v<x.y.z> <out.dmg> --repo vietx2811/FontAtlas-releases --title "Font Atlas <x.y.z>" --notes-file <release notes VI + EN>`; notes ghi SHA commit và SHA-256 của đúng file DMG đã đăng (`shasum -a 256`).
   - Cập nhật `README.md` và ảnh trong repo `FontAtlas-releases` nếu giao diện đổi. Ảnh chỉ dùng font thử (OFL/Apache), không có đường dẫn hay dữ liệu cá nhân.
   - Kiểm không đăng nhập: trang release mở được và file DMG tải được.

Màn Credits trong app trỏ tới `Contents/Resources/THIRD-PARTY-NOTICES.txt` (cạnh `NOTICE-hyperglot.md`, `LICENSE-hyperglot.txt`).
