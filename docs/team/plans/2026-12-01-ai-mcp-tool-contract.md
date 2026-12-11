# Hợp đồng tool đọc của MCP (pha 1)

> 08 → 02 · 2026-12-01 · đầu mối đổi hợp đồng: 08. Nguồn: plan `2026-12-01-ai-mcp-connector.md` §2.3–2.4.

## 1. Công tắc (user.db `settings`)

| Khoá | Thiếu = | Tác dụng |
|---|---|---|
| `ai_mcp_read` | **bật** | `"0"`: mọi tool trả `ai_read_disabled` |
| `ai_mcp_cases` | **tắt** | tắt: `list_collections`, `list_tags`, `list_cases`, `get_case` trả `ai_cases_disabled`; bộ lọc `collectionId`/`tagId` cũng trả mã đó; mọi trường tag, collection, Case, tên nguồn bị **bỏ khỏi** phản hồi khác |
| `ai_mcp_open_only` | **tắt** | `"1"`: chỉ trả font giấy phép mở (mọi tool, cả tổng số) |

Đọc lại công tắc ở **mỗi lần gọi** (đổi trong app có hiệu lực ngay).

## 2. Quy ước chung

- Tham chiếu face: `ref = "f_<64 hex>_<faceIndex>"`. Sai dạng hoặc không có trong thư viện → lỗi JSON-RPC `-32602`, mã `unknown_ref`.
- Phân trang: vào `limit` (mặc định 20, tối đa 50), `offset`; ra `{total, offset, limit, items}`. `limit` quá trần thì cắt, không báo lỗi.
- Giới hạn đầu vào (quá thì `invalid_arg`): đối số lạ **bị từ chối**, không bỏ qua; chuỗi ≤ 200 ký tự (`query`, `role`); mảng `class`, `license`, `language`, `styles` ≤ 20 phần tử; `roles`, `locked` ≤ 6; `refs` 2–6.
- `structuredContent` luôn là object: danh sách không phân trang trả `{items}`.
- Chuỗi lấy từ font hoặc do người dùng đặt (family, style, designer, foundry, giấy phép, URL, tên Case/tag/collection): bỏ ký tự điều khiển **và ký tự định dạng Unicode (Cf: bidi, zero-width)**, cắt 200 ký tự. Chỉ nằm trong `structuredContent`, không bao giờ trong mô tả tool, instructions hay chuỗi lỗi.
- Không trả: đường dẫn file hay thư mục, ghi chú và brief tự do, nội dung file, ảnh.
- Mọi tool: `readOnlyHint=true`, `openWorldHint=false`, có `outputSchema`. Mô tả tool bằng tiếng Anh, cố định.
- Không điểm số 0–100. Mức dùng `good|ok|weak|unknown`; lý do là `{code, params}` như API gợi ý.
- Lỗi nghiệp vụ: kết quả `isError: true`, `structuredContent = {code}`. Mã: `ai_read_disabled`, `ai_cases_disabled`, `library_not_ready` (chưa có DB), `library_version` (lược đồ lệch, một trong hai file), `index_unavailable`, `invalid_arg`, `not_found` (id Case lạ), `internal`, `response_too_large` (> 256 KB); lỗi JSON-RPC `-32602`: `unknown_ref`, `unknown_tool`, `invalid_arg` (sai dạng).

## 3. Kiểu chung

```
FaceSummary { ref, family, style, class, subclass?, weight?, width?, italic, variable,
              licenseClass, viStatus, viMissing, active, cloudOnly, missing }
```

## 4. Tool

| Tool | Vào | Ra |
|---|---|---|
| `search_fonts` | `query?`, `class?[]`, `weightMin?`, `weightMax?` (thang 100–900 như app; Variable khớp theo trục wght), `language?[]`, `vietnamese?` (`full`\|`supported`), `license?[]`, `italic?`, `variable?`, `favorite?`, `active?`, `cloudOnly?`, `tagId?`, `collectionId?`, `sort?` (`auto`\|`family`\|`weight`\|`added`\|`released`\|`file_created`), `limit?`, `offset?` | trang `FaceSummary` |
| `list_facets` | — | `{classes[{id,count}], languages[…], licenses[…], tags?[…]}` (không có nguồn; `tags` ≤50, còn lại dùng `list_tags`) |
| `get_font` | `ref` | `FaceSummary` + `{designer?, foundry?, version?, licenseText?, licenseUrl?, embedding?, glyphCount?, languages{full[code], near[code]}, axes[{id, value?, percentile?, estimated}], variationAxes[{tag,min,default,max}], openType[{group, features[]}], vietnamese{status, missingCount, missing[≤60]}, otherCopies[ref]}` |
| `find_similar` | `ref`, `limit?`, `sameFamily?` (mặc định false) | `{method: "embedding+axes"\|"axes_only", items[{face: FaceSummary, similarOn[], differsOn[]}]}` |
| `suggest_partners` | `ref` (neo, vai Heading), `role?` (vai đối tác, mặc định Body), `styles?[]`, `vietnameseOnly?`, `languages?[]` (ISO 15924, phủ đủ), `contrastAxes?{class,weight,xHeight,personality: similar\|moderate\|contrast}`, `limit?`, `offset?` | trang `{face, gate, roleFit, styles[id], styleFit, reasons[], warnings[], basis{class,weight,xHeight: {level, value?}}}` + `applied{anchorRole,targetRole,styles,languages,contrastAxes,unavailableAxes}` — mức và lý do là của **cả đối tác**, không tách theo style; `personality` chưa tính được (báo trong `unavailableAxes`, không lọc); thêm từ 0.9.3, tương thích ngược |
| `role_fit` | `ref`, `role` | `{fit, reasons[]}` |
| `suggest_combos` | `roles?[]`, `locked?[{role, ref}]`, `k?` (3–6), `seed?`, `styles?[]`, `vietnameseOnly?`, `languages?[]`, `contrastAxes?{…}` (áp cho vai không khoá) | `{combos[{slots[{role, face, fit, reasons[], basis?}], style, reasons[], warnings[], viMissing}]}` (từ 0.9.3 thêm `reasons`, `basis` ở mỗi slot và `viMissing`) |
| `compare_fonts` | `refs[2..6]` | `{items[{face, axes[]}]}` |
| `list_active_fonts` | `limit?`, `offset?` | trang `{face, scope}` |
| `get_library_health` | — | `{duplicateGroups, missingFiles, nameClashes[{postscriptName, refs[]}] (≤50), problems}` (đếm; không đường dẫn; chế độ chỉ-giấy-phép-mở: `problems` = 0) |
| `list_collections` / `list_tags` | `limit?`, `offset?` | trang `{id, name, count}` |
| `list_cases` | `limit?`, `offset?` | trang `{id, name, faceCount}` |
| `get_case` | `id` | `{id, name, faceTotal, faces[{face}] (≤200), combos[{name, slots[{role, face?}]}]}` — Case không gán vai cho face; vai nằm ở combo |

Tên đối số lấy theo dịch vụ sẵn có khi lệch nhỏ; báo 08 để sửa bảng này. Tool nào dịch vụ hiện chưa hỗ trợ được một bộ lọc thì **bỏ bộ lọc đó khỏi schema**, đừng nhận rồi phớt lờ.

## 5. Test bắt buộc

DB không đổi byte sau khi gọi mọi tool; không phản hồi nào chứa đường dẫn thư mục fixture; stdout chỉ có JSON-RPC; từng công tắc; `unknown_ref` (cả chuỗi kiểu `../`); family chứa ký tự điều khiển, bidi và câu lệnh; DB thiếu và lệch phiên bản; app đang mở và ghi trong lúc gọi.
