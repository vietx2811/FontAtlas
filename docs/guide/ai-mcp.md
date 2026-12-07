# Font Atlas và AI (MCP) · Font Atlas and AI (MCP)

[Tiếng Việt](#tiếng-việt) · [English](#english)

## Tiếng Việt

Font Atlas có một máy chủ MCP chạy ngay trên máy. Ứng dụng AI đã kết nối (Claude Desktop, Claude Code, Cursor, Codex) có thể hỏi về thư viện font của bạn.

### Kết nối

1. Mở **Cài đặt → Kết nối AI**, bấm tìm ứng dụng AI.
2. Bấm **Kết nối** ở ứng dụng muốn dùng. Font Atlas cho xem trước thay đổi trong tệp cấu hình và sao lưu bản cũ.
3. Khởi động lại ứng dụng AI (hoặc mở phiên mới).

### Hỏi được gì

Cứ nói bằng lời thường, AI tự chọn công cụ. Ví dụ:

- "Tìm font sans có small caps và số oldstyle."
- "Font màu nào đang có trong thư viện?"
- "Họ chữ nào có từ 8 kiểu trở lên?"
- "Font serif có đỉnh chữ A phẳng."
- "Font giống Inter về cấu trúc."

| Lọc theo | Tham số | Giá trị |
|---|---|---|
| Tính năng OpenType | `otFeatures`, `otMode` | thẻ 4 ký tự (`smcp`, `onum`, `lnum`, `tnum`, `liga`, `ss01`…), tối đa 12; `all` (mặc định) hoặc `any` |
| Font màu | `color` | `true` / `false` |
| Định dạng tệp | `formats` | `ttf`, `otf`, `ttc`, `otc`, `woff`, `woff2` |
| Số kiểu của họ | `styleMin`, `styleMax` | số nguyên |
| Chi tiết hình chữ | `anatomy`, `anatomyGroup` | xem bảng dưới |

`list_facets` với `facet: "filters"` cho biết thư viện có những thẻ OpenType, định dạng nào và bao nhiêu font màu. `facet: "anatomy"` cho số lượng theo từng chi tiết hình chữ.

Chi tiết hình chữ đo được: đỉnh chữ A, M, V, W (nhọn, phẳng, tròn), thanh ngang trên chữ I, hình dấu chấm, kiểu số mặc định, đỉnh số 4, chân chữ m, đầu số 1, gạch ngang số 7, kiểu số 0. Giá trị đánh dấu **beta** được đo kém chắc hơn. Font chưa đo được thì không khớp bộ lọc.

### Cho AI nhận đường dẫn hoặc tệp font

Hai công tắc này **mặc định tắt**, nằm trong **Cài đặt → Kết nối AI → Gửi đường dẫn và file font cho AI**:

- **Cho AI nhận đường dẫn font:** AI thấy vị trí tệp trên máy. Đường dẫn có thể chứa tên người dùng hoặc tên khách hàng.
- **Cho AI nhận file font:** AI nhận chính tệp font, tệp đi tới nhà cung cấp AI.

Điều cần biết:

- Lần bật đầu tiên có hộp cảnh báo giấy phép. Nhiều giấy phép font không cho gửi hay sao chép font cho bên thứ ba; việc gửi là quyết định và trách nhiệm của bạn.
- Font Atlas phải đang mở, vì mỗi lần gửi đều được ghi vào nhật ký trước (giữ 30 ngày).
- Giới hạn: tệp tối đa 5 MB, 20 tệp mỗi phút, 200 đường dẫn mỗi phút.
- Font Adobe CC và Adobe Fonts không bao giờ được gửi.
- Bật hoặc tắt có hiệu lực ngay, không cần khởi động lại ứng dụng AI.
- Chỉ muốn AI nhìn hình chữ thì không cần bật hai công tắc này: công tắc xem mẫu chữ chỉ gửi một ảnh.

| AI báo | Nghĩa là |
|---|---|
| `font_path_disabled` / `font_file_disabled` | công tắc tương ứng đang tắt |
| `app_not_running` | Font Atlas chưa mở |
| `file_too_large` | tệp lớn hơn 5 MB |
| `adobe_managed` | font do Adobe quản lý |
| `rate_limited` | vượt giới hạn mỗi phút |

## English

Font Atlas ships a local MCP server. Connected AI apps (Claude Desktop, Claude Code, Cursor, Codex) can ask about your font library.

### Connect

1. Open **Settings → AI connections** and click **Check for AI apps**.
2. Click **Connect** on the app you use. Font Atlas previews the config change and backs up the old file.
3. Restart the AI app (or start a new session).

### What you can ask

Use plain language; the AI picks the tool. For example:

- "Find sans fonts with small caps and oldstyle figures."
- "Which color fonts do I have?"
- "Families with 8 styles or more."
- "Serifs with a flat apex on the A."
- "Fonts structurally similar to Inter."

| Filter by | Parameter | Values |
|---|---|---|
| OpenType features | `otFeatures`, `otMode` | 4-character tags (`smcp`, `onum`, `lnum`, `tnum`, `liga`, `ss01`…), at most 12; `all` (default) or `any` |
| Color fonts | `color` | `true` / `false` |
| File format | `formats` | `ttf`, `otf`, `ttc`, `otc`, `woff`, `woff2` |
| Styles in the family | `styleMin`, `styleMax` | integers |
| Letterform details | `anatomy`, `anatomyGroup` | see below |

`list_facets` with `facet: "filters"` shows which OpenType tags and formats your library has and how many color fonts. `facet: "anatomy"` counts each letterform detail.

Measured details: apex of A, M, V and W (pointed, flat, round), bars on capital I, dot shape, default figures, top of the 4, legs of the m, flag of the 1, bar on the 7, zero style. Values marked **beta** are measured less reliably. Fonts without a measurement never match.

### Letting AI receive font paths or files

Both switches are **off by default**, under **Settings → AI connections → Send font paths and files to AI**:

- **Let AI receive font paths:** the AI sees where files are on your Mac. Paths may contain your user name or a client name.
- **Let AI receive font files:** the AI receives the font file itself, which goes to the AI provider.

Good to know:

- Turning one on for the first time shows a license warning. Many font licenses do not allow sending or copying fonts to third parties; sending is your decision and your responsibility.
- Font Atlas must be open, because every send is logged first (kept 30 days).
- Limits: 5 MB per file, 20 files per minute, 200 paths per minute.
- Adobe CC and Adobe Fonts fonts are never sent.
- Switching on or off takes effect immediately; no need to restart the AI app.
- To let the AI only see how a font looks, you need neither switch: the specimen switch sends a picture only.

| The AI reports | Meaning |
|---|---|
| `font_path_disabled` / `font_file_disabled` | that switch is off |
| `app_not_running` | Font Atlas is not open |
| `file_too_large` | the file is over 5 MB |
| `adobe_managed` | the font is managed by Adobe |
| `rate_limited` | over the per-minute limit |
