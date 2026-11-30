# Kế hoạch: kết nối AI qua MCP (đọc thư viện font từ các AI app trên máy)

> Người soạn: 08 · Ngày: 2026-12-01 · Trạng thái: **bản 2, chờ Lead review và gửi chủ app; chưa có mã sản phẩm**
> Nền: `dev/mvp` `484e124b`. Dựa trên `docs/team/research/08_ai_mcp.md` (2026-10-15, kèm spike đã chạy) và tài liệu của từng app đọc ngày 2026-12-01.

## 0. Tóm tắt

- AI app (Claude, Cursor, …) tự chạy một tiến trình MCP của Font Atlas qua **stdio**. App Font Atlas không cần đang mở. Bản đầu **chỉ đọc**, chỉ trả metadata và số đo.
- Settings thêm mục **Kết nối AI**: quét app trên máy, hiện trạng thái, nối hoặc gỡ **từng app khi bấm**, luôn cho xem file sẽ sửa trước.
- Ước lượng: bản đầu (chỉ đọc + Kết nối AI) **khoảng 17–20 ngày công**; pha tool ghi sau đó thêm **8–10 ngày công**.
- Q1–Q4 đi tiếp theo đề xuất (Case/Collection tắt sẵn; số đo font thương mại kèm thông báo; đợt 1: Claude Desktop, Claude Code, Cursor, Codex/ChatGPT desktop; đóng gói `app --mcp`). Chủ app có thể đổi sau.

**Bốn lựa chọn đang áp dụng (in đậm):**

| # | Câu hỏi | Đề xuất |
|---|---|---|
| Q1 | AI được thấy **Case và Collection** (tên, danh sách font) không? | **Tắt sẵn**, bật bằng một công tắc |
| Q2 | Có chia sẻ số đo của **font thương mại** với AI không? Dữ liệu sẽ đi tới dịch vụ đám mây của AI app. | **Có, kèm thông báo trách nhiệm** khi nối lần đầu; có tuỳ chọn "chỉ font giấy phép mở" (không chặn xử lý trên máy). Nên hỏi luật sư |
| Q3 | App nào làm trước? | **Claude Desktop, Claude Code, Cursor, Codex/ChatGPT desktop**; còn lại đợt sau |
| Q4 | Cách đóng gói chương trình MCP (§2.1) | **Chạy app với cờ `--mcp`** thay vì thêm một binary riêng |

## 1. Phạm vi

Trong bản đầu: tool đọc, màn Kết nối AI, nối và gỡ, kiểm đường dẫn khi app đổi chỗ. macOS trước.
Pha sau: tool ghi (§2.5, đã thiết kế). Chưa lên lịch: ứng viên §2.6, ảnh specimen, MCP qua HTTP, gói `.mcpb`, Windows.

### 1.1 Bảng tính năng

Bộ cơ bản lấy theo những gì các trình quản lý font có MCP hiện làm (tham khảo RightFont, diễn đạt lại theo cách của ta). **Đọc** = bản đầu (pha 1), **Ghi** = pha 5, **Sau** = chưa lên lịch.

| Nhóm | Việc AI làm được | Font Atlas hiện có | Pha |
|---|---|---|---|
| Tìm | theo tên, class, weight/width, ngôn ngữ, giấy phép, nguồn, tag, favorite, variable, đang bật | Có | Đọc |
| Chi tiết | designer, foundry, phiên bản, giấy phép, quyền nhúng, ngôn ngữ, class, trục variable, OpenType, số glyph, tag | Có | Đọc |
| Các bản trùng tên | liệt kê các bản của một font | Có (Duplicates) | Đọc |
| Sức khoẻ thư viện | bản trùng, file mất, PostScript name đụng nhau, font lỗi | Có | Đọc (chỉ báo cáo) |
| Đang bật | liệt kê font đang kích hoạt | Có | Đọc |
| Tổ chức (xem) | collection, tag, Case, nguồn | Có | Đọc (collection/Case theo Q1) |
| Bật / tắt | theo font, collection, Case; tạm hoặc giữ | Có | Ghi |
| Tổ chức (sửa) | tạo/đổi tên collection, tag, Case; thêm/bớt font; favorite | Có | Ghi |
| Xoá | collection, tag, Case; dọn bản trùng (tối đa vào Thùng rác) | Có | Ghi |
| Tiến độ | trạng thái việc đã yêu cầu | Có hàng việc nền | Ghi |
| Ghi chú, smart set | note theo font; bộ tự lọc theo luật | Thiếu | Sau |
| Kiểm tài liệu | đọc file thiết kế để biết font thiếu | Một phần (panel Illustrator/InDesign tự bật); chưa đọc file | Sau |
| Đặt font trong app thiết kế | áp font lên chữ đang chọn | Thiếu (có panel CEP) | Sau |
| Xuất gói giao khách | chép font kèm giấy phép, nén | Thiếu (chỉ có sao lưu/khôi phục thư viện) | Sau |
| Nhập từ app font khác | giữ bộ, tag, sao | Thiếu | Sau |
| Google Fonts | tìm và thêm | Thiếu | Sau |

### 1.2 Khác biệt, đưa vào bản đầu

| Tính năng | AI nhận được | Dựa trên |
|---|---|---|
| Giống về hình | font nhìn giống, giống/khác ở trục nào (không chỉ weight/width) | embedding + trục đo |
| Pairing / Combo | gợi ý theo vai (Display, Heading, Body, …), Pairing Style, mức good/ok/weak/unknown **kèm mã lý do**, không điểm số | `suggest_pair`, `role_fit` |
| Case | dự án/khách hàng với vai và Combo (không trả ghi chú tự do) | cases |
| Tiếng Việt bằng số | số ký tự thiếu và danh sách thiếu, trạng thái hỗ trợ | phân tích có sẵn |
| OpenType dễ đọc | nhóm Figures, Small caps, Ligatures… | metadata |
| Trục variable | dải từng trục; phân bố trục đo trong thư viện | metadata, `axis_histogram` |
| Font cloud | font nào chưa tải về máy (không tự tải) | nguồn iCloud/OneDrive |

Đề xuất type scale (cỡ, line-height tính dấu chồng) **chưa có trong app** nên không đưa vào; xếp "Sau".

## 2. Chương trình MCP

### 2.1 Đóng gói — cần chọn (Q4)

| | A. `"…/Font Atlas.app/Contents/MacOS/app" --mcp` | B. Binary sidecar `fontatlas-mcp` |
|---|---|---|
| Dùng lại logic tìm, lọc, gợi ý | Trực tiếp (đang nằm trong crate `app`) | Binary thứ hai liên kết cả crate `app`, hoặc phải tách logic ra crate riêng (+3–4 ngày) |
| Dung lượng | Không tăng | Tăng cỡ một bản app nữa (app hiện ~34 MB), trừ khi tách crate |
| Đóng gói, ký | Không đổi | Thêm `externalBin`, thêm bước build và ký |
| Phiên bản lệch với app | Không thể | Không thể nếu nằm trong bundle |
| Rủi ro | Phải rẽ nhánh **trước** khi khởi tạo Tauri: không cửa sổ, không icon Dock, stdout chỉ có JSON-RPC | Ít rủi ro lẫn với giao diện |

Đề xuất **A**. Giao việc của Lead ghi "binary sidecar `fontatlas-mcp`"; A đổi so với câu đó nên cần Lead/chủ app xác nhận. Phần còn lại của plan đúng cho cả hai.

### 2.2 Chạy thế nào

- `rmcp` (SDK Rust chính thức; spike dùng 3.5.1, hiện crates.io có 3.12.0, phải kiểm lại khi làm), stdio, log ra stderr.
- Mở dữ liệu bằng `Store::open_reader` (`library.db` mở chỉ đọc, `PRAGMA query_only=ON`). **Không chạy boot**: không migrate, không quét, không bật font, không broker, không nguồn font request. Cần một hàm dựng `AppState` chỉ đọc.
- Thư mục dữ liệu chọn bằng cùng hàm với app (`state::choose_dirs`, nhánh `fix/debug-data-dir-dev`): release dùng dữ liệu thật, debug dùng `-dev` hoặc `FONTATLAS_DATA_DIR`. **Plan này phụ thuộc nhánh đó đã vào `dev/mvp`.**
- DB cũ hơn hoặc mới hơn mã, hoặc chưa có: trả lỗi rõ ("mở Font Atlas một lần"), không tự sửa.
- Index (tương tự, gợi ý ghép) dựng khi tool cần lần đầu. Thời gian dựng ở thư viện 5k face **chưa đo**.
- Công tắc **"Cho phép AI đọc thư viện"** trong app: tắt thì mọi tool trả lỗi, kể cả khi cấu hình vẫn còn.

### 2.3 Tool đọc (pha 1; đều `readOnlyHint`, `openWorldHint=false`, phân trang `limit`/`offset`)

| Tool | Trả về | Dựa trên |
|---|---|---|
| `search_fonts` | tên, class, weight/width, ngôn ngữ, tiếng Việt, giấy phép, nguồn, tag, favorite, variable, đang bật, chưa tải về, lọc trục; ≤50; mỗi kết quả có `ref` mờ | `query_faces` |
| `list_facets` | class, ngôn ngữ, giấy phép, tag, nguồn kèm số lượng | `class_facets`, `language_list` |
| `get_font` | chi tiết, số đo, tiếng Việt dạng số, nhóm OpenType, trục variable, các bản trùng, trạng thái cloud/kích hoạt | `get_face` |
| `find_similar` | giống về hình, giống/khác ở đâu | `similar` |
| `suggest_partners`, `role_fit`, `suggest_combos` | gợi ý ghép kèm lý do | dịch vụ gợi ý |
| `compare_fonts` | bảng số đo 2–6 font | `compare_faces` |
| `list_active_fonts` | font đang bật, bật bởi đâu | activation state |
| `get_library_health` | bản trùng, file mất, đụng PostScript name, font lỗi (chỉ báo cáo) | Duplicates, `name_clashes`, `list_problems` |
| `list_collections`, `list_tags`, `list_cases`, `get_case` | khi bật Q1 (tag theo cùng công tắc) | library, cases |

Embedding thiếu (model chưa tải) thì `find_similar` chỉ dùng trục đo và nói rõ trong kết quả.

### 2.4 An toàn dữ liệu

- Chỉ metadata và số đo. Không file font, không ảnh glyph, **không đường dẫn file**. Font được chỉ bằng mã mờ; mã lạ bị từ chối.
- Tên font, family, tên Case là **dữ liệu không tin cậy** (có thể chứa câu lệnh nhắm vào AI): cắt độ dài, bỏ ký tự điều khiển, chỉ đặt trong trường dữ liệu, không bao giờ trong mô tả tool hay thông báo hướng dẫn.
- Giới hạn kích thước mỗi phản hồi. Tool ghi (pha sau) phải được **xác nhận trong app Font Atlas**, không chỉ trong AI app (§2.5).

### 2.5 Tool ghi (pha 5, thiết kế trước)

**Tiến trình MCP không bao giờ ghi DB.** Nó gửi yêu cầu cho app đang chạy qua broker localhost sẵn có (cổng + token trong `broker.json`); app mới là nơi hỏi và thực hiện. App chưa mở thì trả lỗi "mở Font Atlas".

- Tool ghi trả ngay `task_id`; `get_task_status` trả `waiting_for_confirmation | running | done | failed | cancelled`. Yêu cầu chờ quá 10 phút tự huỷ.
- App hiện hộp xác nhận: AI app nào hỏi, làm gì, danh sách font; Tên do AI đặt hiển thị như dữ liệu.
- Nhiều yêu cầu **xoá** trong vài giây gom vào **một** hộp xác nhận.
- **Xác nhận trong chat** (`confirm_token` + `confirm_removal`): chỉ khi người dùng **bật công tắc trong Settings của Font Atlas** (mặc định tắt). Một cờ do mô hình gửi là chưa đủ, vì nội dung độc hại có thể khiến mô hình tự đặt cờ. Token dùng một lần, gắn đúng danh sách đã hiện, hết hạn nhanh.
- Xoá tối đa là **vào Thùng rác**; không có tool xoá hẳn. Không có tool gỡ nguồn.
- Có `dry_run` cho việc làm nhiều mục.

**Bật/tắt font (đề xuất):** không cần hộp xác nhận khi đủ cả ba: bật tạm (hết phiên là mất), tối đa 20 face, không đụng tên font nào đang có. App vẫn hiện thông báo kèm **Hoàn tác** và ghi nhật ký. Tắt không cần hỏi chỉ với font mà chính AI đã bật trong phiên đó. Mọi trường hợp khác (giữ lâu dài, thay font trùng, tắt font người dùng tự bật, tắt hàng loạt) đều hỏi.

### 2.6 Ứng viên cho sau (chưa ước lượng)

- `check_document` / `delivery_report`: đọc file .ai, .indd, .pdf để biết font đang dùng, font thiếu.
- `apply_font_to_selection` qua panel CEP (Illustrator trước).
- Xuất gói giao khách: font + file giấy phép + zip. Cần rà giấy phép; app hiện trách nhiệm, không chặn.
- Nhập từ app font khác, không sửa dữ liệu của họ.
- Smart set, ghi chú theo font, Google Fonts, đề xuất type scale, tìm bằng câu mô tả.

## 3. Màn "Kết nối AI"

### 3.1 App và cách nối

Ghi theo tài liệu chính chủ đọc ngày 2026-12-01. "Cần kiểm" = phải thử trên máy giả hoặc bản cài thật trước khi bật.

| App | Cách nối | File bị sửa | Khoá | Khởi động lại | Phát hiện đã cài | Đợt |
|---|---|---|---|---|---|---|
| Claude Desktop | sửa file | `~/Library/Application Support/Claude/claude_desktop_config.json` | `mcpServers.fontatlas` | Có | app / thư mục cấu hình (bundle id cần kiểm) | 1 |
| Claude Code | **gọi CLI** `claude mcp add --transport stdio --scope user fontatlas -- <lệnh>`; gỡ bằng `claude mcp remove` | do CLI ghi (`~/.claude.json`); **ta không đụng** | — | phiên mới | CLI `claude` | 1 |
| Cursor | sửa file | `~/.cursor/mcp.json` | `mcpServers.fontatlas` (`type: "stdio"`) | Cần kiểm | app (cần kiểm) | 1 |
| Codex CLI + **ChatGPT desktop** | CLI `codex mcp add`, không có CLI thì sửa file | `~/.codex/config.toml` | `[mcp_servers.fontatlas]` | ChatGPT desktop: có | CLI `codex` / app | 1 |
| VS Code (Copilot) | sửa file | `~/.copilot/mcp-config.json`; định dạng cũ `mcp.json` khoá `servers` | `mcpServers.fontatlas` | Cần kiểm | app, CLI `code` | 2 |
| Gemini CLI | CLI `gemini mcp add` (mặc định là phạm vi dự án, phải chỉ định user) | `~/.gemini/settings.json` | `mcpServers.fontatlas` | Cần kiểm | CLI `gemini` | 2 |
| LM Studio | mở link `lmstudio://add_mcp?name=…&config=<base64>` để LM Studio tự hỏi và ghi | LM Studio ghi `mcp.json` (đường dẫn không có trong tài liệu) | `mcpServers.fontatlas` | Cần kiểm | app | 2 |
| Windsurf → nay là **Devin Desktop** | CLI `devin mcp add -s user` hoặc sửa file | `~/.config/devin/mcp_config.json` (đường dẫn Windsurf cũ không còn trong tài liệu) | `mcpServers.fontatlas` | Cần kiểm | app, CLI `devin` | 2 |
| ChatGPT trên web | **chưa hỗ trợ** (chỉ MCP từ xa) | — | — | — | — | hiện dòng giải thích |

Khác với giả định ban đầu: theo tài liệu hiện tại **ChatGPT bản desktop chạy được MCP cục bộ** (dùng chung `config.toml` với Codex); chỉ bản web là không. Mới có một nguồn, phải thử trên bản cài thật.
Claude Desktop hỗ trợ `.mcpb`, nhưng gói đó **chép binary vào trong Claude**, lệch phiên bản và lược đồ DB khi Font Atlas cập nhật; vì vậy bản đầu sửa file cấu hình.

### 3.2 Trạng thái (icon + chữ ngắn + tooltip)

`Chưa cài` · `Chưa nối` · `Đã nối` · `Cần nối lại` (đường dẫn trong cấu hình không còn trỏ tới app này) · `Không đọc được` (file cấu hình hỏng, ta không sửa) · `Đã có "fontatlas" khác` · `Chưa hỗ trợ`.

### 3.3 Quy tắc ghi cấu hình app khác

1. Chỉ khi người dùng bấm; không có việc nền nào tự ghi.
2. Trước khi ghi, hộp xác nhận hiện **đường dẫn file** (hoặc **lệnh CLI**) và đúng đoạn sẽ thêm.
3. Sao lưu cạnh file gốc, **giữ nguyên quyền** (các file này có thể chứa token), giữ tối đa 3 bản. Không chép vào thư mục dữ liệu của app, không ghi nội dung vào log.
4. Chỉ thêm/sửa/xoá khoá `fontatlas`; giữ nguyên mọi khoá, thứ tự, chú thích và định dạng. JSON/JSONC dùng trình sửa giữ định dạng (`jsonc-parser` CST), TOML dùng `toml_edit`. Không đọc được thì **không ghi**.
5. Ghi nguyên tử (file tạm rồi đổi tên); file là symlink thì ghi vào đích; đọc lại ngay trước khi ghi, có thay đổi thì làm lại.
6. **Gỡ** = xoá đúng khoá của ta (hoặc `mcp remove`). Không chép đè cả bản sao lưu, vì sẽ mất những thay đổi người dùng làm sau đó; bản sao lưu để khôi phục tay.
7. Khoá `fontatlas` có sẵn mà không trỏ tới Font Atlas thì không đè.

### 3.4 Đường dẫn chương trình bền

- Cấu hình ghi đường dẫn tuyệt đối vào bên trong `Font Atlas.app` đang chạy. Chỉ cho nối khi app nằm trong `/Applications` hoặc `~/Applications`; chạy từ DMG hoặc bị macOS chạy ở thư mục tạm (translocation) thì yêu cầu chuyển app vào Applications trước.
- Cập nhật đè bundle: đường dẫn không đổi. Di chuyển hay đổi tên: lần mở app sau, trạng thái thành **Cần nối lại**, người dùng bấm để sửa (không tự sửa).

### 3.5 Chuỗi và thuật ngữ

Mọi chuỗi có vi và en; mã trạng thái và lỗi từ backend, giao diện dịch. TermTip cho "MCP" ("cách chuẩn để app AI gọi công cụ của app khác"), "server", "CLI", "config".

## 4. QA: không bao giờ đụng cấu hình AI thật

- Lõi nối/gỡ là module thuần nhận `home`, danh sách thư mục app và trình chạy CLI làm tham số. Test dùng `mktemp -d` làm HOME giả, app giả, CLI giả ghi lại đối số.
- **Bản debug không được ghi vào HOME thật**: chỉ ghi khi có `FONTATLAS_AI_HOME` trỏ tới HOME giả (cùng nguyên tắc `is_private_run`). Có test cho việc từ chối này.
- Mỗi định dạng có bộ mẫu vàng: file rỗng, thiếu `mcpServers`, có server khác, có chú thích, có khoá `fontatlas` lạ, file hỏng, symlink, quyền 0600. So từng byte phần không thuộc khoá của ta.
- Server: test giao thức qua stdin/stdout với DB fixture; khẳng định DB không đổi một byte sau mọi tool; không có đường dẫn trong phản hồi; tên font độc hại.
- Thử thật với một AI app trên máy: **chỉ sau khi Lead hỏi và chủ app đồng ý**, nêu rõ app và file.

## 5. Pha, ước lượng, chia việc

| Pha | Nội dung | 02 (Rust) | 05 (FE) | 08 | Ngày công | Xong khi |
|---|---|---|---|---|---|---|
| 0 | Kiểm chứng: `rmcp`; mở DB chỉ đọc khi app đóng và khi đang ghi (WAL); dựng Index 5k face | — | — | kiểm chứng | 1–2 | có số đo |
| 1 | Server đọc: `--mcp`, `AppState` chỉ đọc, tool §2.3 | tool, test | — | hợp đồng, rà an toàn | 6–7 | JSON-RPC gọi đủ tool trên fixture, DB không đổi |
| 2 | Lõi kết nối đợt 1: phát hiện, trạng thái, sao lưu, sửa, gỡ, lệnh Tauri | module + lệnh | — | rà định dạng từng app | 4–5 | mẫu vàng xanh trên HOME giả |
| 3 | Màn Kết nối AI, công tắc, hộp xác nhận ghi cấu hình, vi+en | — | UI | chuỗi, TermTip | 3–4 | vitest + QA native HOME giả |
| 4 | QA tổng, thử một app thật (khi được phép), tài liệu | sửa lỗi | sửa lỗi | QA (cùng 07) | 3 | cổng đầy đủ xanh → **phát hành bản đọc** |
| 5 | Tool ghi §2.5 | broker, hàng việc, tool (4–5) | hộp xác nhận, thông báo, Hoàn tác (3) | hợp đồng, kiểm tấn công (1–2) | 8–10 | test đủ các đường từ chối/huỷ |

Bản đầu (pha 0–4): **17–20 ngày công**. Thứ tự: 0 → 1 và 2 song song (khác file) → 3 → 4 → 5.

## 6. Rủi ro

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Làm hỏng hoặc làm lộ file cấu hình của app khác (có token) | Cao | §3.3, mẫu vàng, ưu tiên CLI chính chủ, QA chỉ HOME giả |
| Số đo/tên font thương mại tới AI đám mây | Trung bình | Q2, thông báo, công tắc, không gửi file/ảnh |
| Prompt injection qua tên font hay Case | Trung bình | §2.4; không có tool ghi ở bản đầu |
| App AI đổi đường dẫn, định dạng (đã xảy ra: Windsurf → Devin, VS Code đổi file) | Cao | bảng app là dữ liệu trong một chỗ; không nhận ra thì hiện "chưa hỗ trợ", không đoán |
| SQLite WAL mở chỉ đọc khi app chưa từng chạy hoặc đang migrate | Trung bình | kiểm ở pha 0, trả lỗi rõ |
| App đang chạy ghi đè file cấu hình sau khi ta sửa | Thấp–TB | đọc lại, hiện trạng thái thật, nhắc khởi động lại |
| (Pha 5) Mô hình bị dẫn dắt để yêu cầu ghi/xoá | Cao | hộp xác nhận trong app, công tắc cho xác nhận trong chat, Thùng rác là mức tối đa, nhật ký |
| Chế độ `--mcp` vô tình khởi tạo phần giao diện hoặc ghi stdout | Trung bình | test chạy binary thật, kiểm stdout từng dòng là JSON |

## 7. Nguồn (đọc 2026-12-01)
- https://modelcontextprotocol.io/docs/develop/connect-local-servers · https://claude.com/docs/connectors/building/mcpb
- https://code.claude.com/docs/en/mcp · https://cursor.com/docs/context/mcp
- https://code.visualstudio.com/docs/copilot/customization/mcp-servers · https://code.visualstudio.com/docs/agents/reference/mcp-configuration
- https://lmstudio.ai/docs/app/mcp · https://lmstudio.ai/docs/app/mcp/deeplink
- https://learn.chatgpt.com/docs/extend/mcp?surface=cli
- https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md
- https://docs.devin.ai/desktop/cascade/mcp · https://docs.devin.ai/cli/extensibility/mcp/configuration.md
