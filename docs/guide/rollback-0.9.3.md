# Quay lại 0.9.3 từ 1.0 / Going back to 0.9.3 from 1.0

## Tiếng Việt

Lần đầu mở, 1.0 tự sao lưu dữ liệu 0.9.3 trước khi nâng cấp. Quay lại nghĩa là đưa hai bản sao lưu đó về chỗ cũ.

**Những gì bạn tạo hoặc sửa trong 1.0 sẽ mất**: Font Sets, Smart Sets, tag, yêu thích, Pairing và cài đặt trở về đúng lúc trước khi nâng cấp.

Các bước (macOS):

1. Trong Font Atlas, tắt các font đang bật, rồi thoát hẳn app (⌘Q). Đóng cả ứng dụng AI đang nối với Font Atlas.
2. Trong Finder chọn Đi → Đi tới thư mục, nhập `~/Library/Application Support/com.vietx.fontatlas`.
3. Chép cả thư mục này ra chỗ khác để phòng khi cần lấy lại.
4. Xoá các file `user.db`, `user.db-wal`, `user.db-shm`, `library.db`, `library.db-wal`, `library.db-shm` (file nào không có thì bỏ qua).
5. Trong thư mục `Backups`, **chép cả hai file** ra ngoài `Backups` và đổi tên:
   - `user.v26.<số>.db` thành `user.db`
   - `library.v8.<số>.db` thành `library.db`

   Nếu có nhiều file cùng loại, lấy file có số lớn nhất.
6. Cài lại Font Atlas 0.9.3 rồi mở. Khi app mời cập nhật lên 1.0, chọn **Bỏ qua**.

Chỉ khôi phục `user.db` mà không khôi phục `library.db` là chưa đủ: 0.9.3 sẽ dựng lại thư viện từ đầu. Nếu "quét lại khi mở" đang tắt, thư viện sẽ trống cho tới khi bạn quét.

## English

On first launch, 1.0 backs up your 0.9.3 data before upgrading it. Going back means putting those two backups in place.

**Anything you created or changed in 1.0 is lost**: Font Sets, Smart Sets, tags, favorites, Pairings and settings return to how they were just before the upgrade.

Steps (macOS):

1. In Font Atlas, deactivate the active fonts, then quit the app (⌘Q). Also close any AI app connected to Font Atlas.
2. In Finder choose Go → Go to Folder and enter `~/Library/Application Support/com.vietx.fontatlas`.
3. Copy this whole folder somewhere else, in case you need it again.
4. Delete `user.db`, `user.db-wal`, `user.db-shm`, `library.db`, `library.db-wal` and `library.db-shm` (skip any that do not exist).
5. From the `Backups` folder, **copy both files** out of `Backups` and rename them:
   - `user.v26.<number>.db` to `user.db`
   - `library.v8.<number>.db` to `library.db`

   If there are several of one kind, take the one with the largest number.
6. Reinstall Font Atlas 0.9.3 and open it. When it offers the update to 1.0, choose **Skip**.

Restoring `user.db` without `library.db` is not enough: 0.9.3 rebuilds the library from scratch. If "rescan on launch" is off, the library stays empty until you rescan.

## Known issue (team)

Sau khi `library.db` bị dựng lại, nguồn **Library** không được quét: mục Library hiện 0 dù thư mục Library còn file. Mở lại app hay quét lại mọi nguồn đều không đầy; chỉ quét riêng nguồn Library mới đầy (đo trên 0.9.3; giao diện chưa thấy nút cho việc này). Khôi phục cả hai file như trên thì không đi qua nhánh dựng lại.

After `library.db` is rebuilt, the **Library** source is not rescanned: it shows 0 although its folder still holds files. Reopening or rescanning all sources does not refill it; only rescanning the Library source itself does. Restoring both files as above avoids the rebuild.
