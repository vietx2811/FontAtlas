# Pha 2: thiết kế phần "Kết nối AI" (đợt 1)

> 08 · 2026-12-01 · đi kèm `2026-12-01-ai-mcp-connector.md` §3. Mẫu vàng: `UX/src-tauri/tests/fixtures/ai_connect/`.
> Mọi thử nghiệm dùng HOME giả. Chưa đọc hay ghi cấu hình AI thật nào.

## 1. Đã xác minh và chưa

| App | Đã xác minh | Cách | Chưa |
|---|---|---|---|
| Claude Code (CLI 2.1.330) | `mcp add --transport stdio --scope user` ghi `$HOME/.claude.json`, khoá `mcpServers.<tên>` = `{type:"stdio", command, args, env:{}}`; giữ server khác; quyền 0600. Thêm tên đã có → **từ chối, exit 1**. `mcp remove` tên không có → exit 1 | chạy CLI với HOME giả | người dùng đặt `CLAUDE_CONFIG_DIR` trong shell (app giao diện không thấy biến này) |
| Codex CLI 0.166.0 | `mcp add` ghi `$CODEX_HOME/config.toml`, bảng `[mcp_servers.<tên>]`; giữ chú thích; `mcp remove` trả file **giống hệt** bản trước. Thêm tên đã có → **đè không hỏi** | chạy CLI với HOME giả | ChatGPT desktop có đọc đúng file này không (bundle id của `ChatGPT.app` trên máy là `com.openai.codex`, phù hợp nhưng chưa thử) |
| Claude Desktop | đường dẫn và khoá theo tài liệu; bundle id `com.anthropic.claudefordesktop` (đọc từ app đã cài) | tài liệu | app có ghi đè file khi đang chạy không; có giữ khoá lạ không |
| Cursor | `~/.cursor/mcp.json`, `mcpServers`, `type:"stdio"` theo tài liệu; bundle id `com.todesktop.230313mzl4w4u92` | tài liệu | file có chấp nhận chú thích không |

Ba mục "chưa" của hai app đầu bảng dưới chỉ kiểm được bằng thử thật, **cần chủ app đồng ý**.

## 2. Bảng app (dữ liệu, đặt một chỗ trong mã)

| id | Tên hiện | Phát hiện (đủ một) | Cách nối | File đọc trạng thái |
|---|---|---|---|---|
| `claude_desktop` | Claude Desktop | bundle id; thư mục `~/Library/Application Support/Claude` | sửa file | `…/Claude/claude_desktop_config.json` |
| `claude_code` | Claude Code | CLI `claude` | chỉ CLI; không có CLI thì hiện "chưa cài" | `~/.claude.json` (**chỉ đọc**) |
| `cursor` | Cursor | bundle id; thư mục `~/.cursor` | sửa file | `~/.cursor/mcp.json` |
| `codex` | Codex / ChatGPT desktop | CLI `codex`; bundle id `com.openai.codex`; thư mục `~/.codex` | CLI nếu có, không thì sửa TOML | `~/.codex/config.toml` |

Tìm CLI: app giao diện có `PATH` tối thiểu, nên thử theo thứ tự `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, rồi (Codex) `ChatGPT.app/Contents/Resources`. Gọi CLI bằng đường dẫn tuyệt đối, đối số tách rời (không qua shell), có hạn giờ.

## 3. Mục của ta

- Lệnh: đường dẫn tuyệt đối tới `…/Font Atlas.app/Contents/MacOS/app`, đối số `["--mcp"]`, không `env`.
- **"Của ta"** khi `command` kết thúc bằng `Font Atlas.app/Contents/MacOS/app` **và** `args` có `--mcp`. Khác đi là **của người khác**: không đè, không gỡ.

## 4. Trạng thái

| Mã | Điều kiện |
|---|---|
| `not_installed` | không phát hiện được app |
| `not_connected` | đã cài; chưa có file hoặc không có mục `fontatlas` |
| `connected` | mục của ta, `command` đúng app đang chạy |
| `needs_relink` | mục của ta, `command` khác app đang chạy |
| `foreign_entry` | có `fontatlas` nhưng không phải của ta |
| `unreadable` | file không phân tích được, hoặc `mcpServers` không phải object |

Đọc trạng thái **không bao giờ ghi**, và không chạy `claude mcp get` (lệnh đó khởi động server để thử).

## 5. Thao tác

**Nối:** đọc trạng thái → chỉ tiếp tục khi `not_connected` hoặc `needs_relink` → hiện xác nhận (đường dẫn file hoặc lệnh, và đoạn sẽ thêm) → đọc lại, nếu file đổi thì quay lại bước xác nhận → sao lưu → ghi nguyên tử → đọc lại để xác nhận kết quả.
- Claude Code `needs_relink`: `mcp remove` rồi `mcp add` (add không đè). Add thất bại thì báo rõ là mục cũ đã gỡ.
- Codex: **phải tự kiểm `foreign_entry` trước khi gọi `codex mcp add`**, vì nó đè.

**Gỡ:** chỉ khi `connected` hoặc `needs_relink`; xoá đúng mục `fontatlas`; `mcpServers` rỗng thì để nguyên `{}`.

**Sao lưu:** `<file>.fontatlas-backup-<yyyyMMdd-HHmmss>`, cùng thư mục, cùng quyền, giữ 3 bản mới nhất. Chỉ khi file đã tồn tại. Với đường CLI cũng sao lưu file mà CLI sẽ sửa.
**Ghi:** file mới tạo quyền 0600; symlink thì ghi vào đích, không thay link; giữ kiểu xuống dòng, thụt lề, newline cuối.

## 6. An toàn khi phát triển

- Lõi nhận `Env { home, codex_home, app_roots, cli_search_paths, app_command, run_cli }`; **không** đọc `HOME` trực tiếp.
- Bản chạy riêng (`state::is_private_run()`: mọi bản debug) chỉ được ghi khi `FONTATLAS_AI_HOME` đặt và **khác** HOME thật; không thì trả `isolated_build`. Đọc trạng thái trong bản debug cũng dùng HOME giả đó, không đọc cấu hình thật.
- Không ghi nội dung file cấu hình vào log, lỗi hay phản hồi lệnh (có thể chứa token); chỉ đường dẫn và mã.

## 7. Mẫu vàng

`manifest.json` liệt kê 28 trường hợp (`claude_desktop`, `cursor`, `codex`), mỗi thư mục có `before` / `connected` / `disconnected` (thiếu `before` = chưa có file). `expect`:

| expect | Test phải khẳng định |
|---|---|
| `connect`, `relink` | kết quả **bằng về nghĩa** với `connected`; mọi dòng của `before` còn nguyên và đúng thứ tự (trừ dòng được thêm dấu phẩy, hoặc `{}` được mở ra, và với `relink` là dòng của mục cũ); xuống dòng và thụt lề giữ kiểu |
| gỡ sau đó | bằng về nghĩa với `disconnected`; phần ngoài mục của ta không đổi |
| `connect_or_refuse` | ghi thì không mất chú thích hay đổi nghĩa; không chắc thì trả `unreadable` và **không đổi byte nào** |
| `refuse_foreign`, `refuse_unreadable` | trả mã tương ứng, file không đổi byte nào, không tạo bản sao lưu |

Thêm test riêng (không cần mẫu): symlink, quyền 0600 giữ nguyên, file đổi giữa lúc xác nhận và lúc ghi, đường dẫn có khoảng trắng và Unicode, app chạy từ DMG hoặc thư mục tạm thì từ chối nối.

Thụt lề và vị trí chèn trong `connected` là tham khảo, không bắt buộc so từng byte phần của ta.

## 8. Bề mặt lệnh Tauri (pha 2)

Giao diện chỉ gửi **id app**, hành động và **token**; không bao giờ gửi đường dẫn, lệnh hay nội dung. Tên theo quy ước hiện có của dự án; ý nghĩa dưới đây là bắt buộc.

| Lệnh | Vào | Ra |
|---|---|---|
| `ai_apps_status` | — | `[{id, name, status, method: file\|cli\|none, configPath}]` (`configPath` rút gọn `~`, chỉ để hiển thị) |
| `ai_connect_preview` | `appId`, `action: connect\|disconnect` | `{token, action, method, target, addition, willBackup}`: `target` = file hoặc lệnh; `addition` = **chỉ** mục `fontatlas` sẽ thêm hoặc bỏ |
| `ai_connect_apply` | `token` | `{status, backupPath?}` |

- `token`: kế hoạch giữ ở phía Rust (app, hành động, băm nội dung file lúc xem trước), dùng một lần, không dựng được từ giao diện. Gỡ cũng qua xem trước + xác nhận. `needs_relink` đi bằng `action: connect`.
- Mã lỗi: `not_installed`, `foreign_entry`, `unreadable`, `changed` (xem trước lại), `unstable_location`, `isolated_build`, `cli_failed`, `cli_removed_not_added`, `io_failed`, `bad_token`.
- Ba công tắc `ai_mcp_read` (thiếu = bật), `ai_mcp_cases` (thiếu = tắt), `ai_mcp_open_only` (thiếu = tắt): thêm vào đường đọc/ghi settings hiện có (`SettingsDto` và patch), ghi đúng khoá và giá trị `"1"`/`"0"` mà `mcp/session.rs` đang đọc.

## 9. Điểm rà an toàn (bắt buộc)

1. **Biến môi trường của CLI:** khi gọi `claude`/`codex`, đặt `HOME=env.home`, `CODEX_HOME=env.codex_home`, và bỏ `CLAUDE_CONFIG_DIR`. Bản debug chạy từ shell mà thừa hưởng ba biến này sẽ ghi vào cấu hình thật.
2. Bản chạy riêng: so `FONTATLAS_AI_HOME` với HOME thật sau `canonicalize` (symlink tới HOME thật cũng bị từ chối); `app_roots` và đường tìm CLI cũng lấy từ `Env`, test không bao giờ gọi CLI thật.
3. `unstable_location`: `command` không kết thúc bằng `Font Atlas.app/Contents/MacOS/app` (kể cả `cargo run`); App Translocation; thư mục tạm; ổ **chỉ đọc** (DMG). Không từ chối chỉ vì đường dẫn nằm dưới `/Volumes/` (HOME có thể ở ổ ngoài).
4. Không đưa nội dung file, stdout/stderr của CLI, hay mục `foreign_entry` (có thể chứa `env` với token) vào log, lỗi, phản hồi lệnh.
5. Ghi: file tạm cùng thư mục, `create_new`, đặt quyền **trước** khi ghi nội dung, `fsync`, `rename`; giữ quyền cũ. Bản sao lưu cũng vậy. Xoá bản sao cũ chỉ với tên khớp đúng mẫu của chính file đó, và chỉ giữ 3 bản.
6. File JSON có khoá trùng ở gốc hoặc trong `mcpServers` → `unreadable`. BOM: giữ nguyên hoặc `unreadable`. File quá 50 MB → `unreadable`.
7. CLI có hạn giờ; sau lệnh phải đọc lại file để xác nhận, không tin mã thoát.
8. Thư viện gợi ý (giữ định dạng): `jsonc-parser` với feature `cst` (MIT), `toml_edit` (MIT/Apache-2.0). Kiểm lại phiên bản và `deny` trước khi thêm.
