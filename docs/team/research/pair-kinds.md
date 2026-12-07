# Kiểu ghép trong Pairing Studio: đang có gì, thiếu gì

Tác giả: 02 (Core Engine), 2026-12-07. Nền: `dev/mvp` e74d8f58 (0.8.0). Chỉ đọc code và tài liệu, không chạy app, không sửa code.
Đường dẫn dưới đây tính từ `UX/src-tauri/` (backend) và `UX/` (giao diện).

## 0. Tóm tắt

- Engine có **6 kiểu ghép** (`PairStyle`), cả 6 đều chọn được trên UI. Giao diện thêm một nhãn thứ 7 là "Cùng họ mở rộng".
- So với 9 kiểu Lead nêu: **đủ 4** (tương phản phân loại, superfamily/cùng designer, display + text, cùng cấu trúc), **một phần 3** (x-height/proportion, cùng thời kỳ, tiếng Việt), **thiếu 2** (tương phản weight/width, mono phụ trợ).
- Cả hai kiểu thiếu đều làm được với dữ liệu đang có, không cần phân tích lại thư viện.
- Có lỗi trình bày cần sửa trước khi thêm kiểu mới: cặp superfamily serif + sans đang hiện là "Serif + Sans" (mục 3.1).

## 1. Kiểu ghép engine đang có

Mô hình: `crates/fontatlas-core/src/pairing.rs` (`pair_style`). Mức ra là good / ok / weak / unknown.

| Id nội bộ | Nhãn UI (vi / en) | Tín hiệu | Điều kiện đạt | Ghi chú |
|---|---|---|---|---|
| `contrast` | Serif + Sans | class hiệu lực | một bên Serif/Slab, bên kia Sans → good; còn lại weak | class chưa chắc và không có candidate → unknown |
| `superfamily` | Superfamily | gốc tên họ (`family_root`), designer, manufacturer | cùng gốc → good; chỉ cùng designer **hoặc manufacturer** → ok | mã: `same_family`, `same_superfamily`, `same_family_extended`, `same_designer` |
| `same_structure` | Cùng cấu trúc / Same structure | x-height, contrast, aperture_e, stem, stress, số tầng a và g | khoảng cách trung bình < 0,25 good; < 0,5 ok | cần ≥ 3 số đo; không xét class |
| `same_era` | Cùng thời kỳ / Same era | subclass → 4 nhóm thời kỳ (`era`) | cùng nhóm good; cách 1 nhóm ok | nhóm tay soạn |
| `display_vs_neutral` | Display + Text | độ cá tính (class, contrast, stem, aperture_e, x/cap) + hợp vai | đúng một bên cá tính; mức = mức thấp hơn giữa hợp vai Display và Body | |
| `harmony` | Hài hoà / Harmony | cosine embedding ảnh (SigLIP) | ≥ 0,85 good; ≥ 0,75 ok | cần model đã tải; chưa có → unknown |

Kiểm chung cho mọi kiểu: x-height lệch > 0,041 em → cảnh báo `xheight_mismatch`, trần mức ok (bỏ qua với `display_vs_neutral` và font cá tính). Cosine 0,55–0,85 giữa hai họ khác gốc → `too_close_not_same`, trần ok (bỏ qua với `harmony`).

Ngoài 6 kiểu, còn hai lớp tín hiệu **không phải kiểu ghép**:

- `pair_score` (điểm liên tục 0..1, dùng để xếp hạng): dùng khung xương dynamic / rational / geometric (`skeleton`), x/cap, width, "khác vỏ" (serif hoặc contrast). Không lộ mã nào ra UI.
- Nhãn 8 trục và cổng an toàn (`crates/fontatlas-index/src/pair_axes.rs`, `pairing.rs`): x-height, weight, contrast, serif, width, aperture, stress, slant; mỗi trục hoà hợp / tương phản / va chạm. Lộ ở tab Pair của chi tiết font và màn "Pair these".

Chỗ lộ 6 kiểu: ô chọn phong cách của Picker (`components/desk/PickerBar.tsx`), lọc và gom theo kỹ thuật ở khay Smart (`components/desk/techniques.ts`), ý đồ theo tên combo (`components/desk/intents.ts`), MCP `suggest_partners`.

## 2. Đối chiếu với kiểu ghép chuẩn trong nghề

Nguồn phân loại "chuẩn nghề" ở đây là danh sách Lead nêu cùng kiến thức chung (Bringhurst, Typewolf, mô hình khung xương của Kupferschmid); phiên này không mở lại tài liệu gốc.

| Kiểu chuẩn | Trạng thái | Engine hiện làm | Còn thiếu | Làm được với số đo hiện có? |
|---|---|---|---|---|
| Tương phản phân loại (serif + sans…) | **Có** | `contrast` | chỉ serif/slab ↔ sans; không có slab ↔ serif, script ↔ sans, mono ↔ sans | Có: class đã có. Script + sans hiện đi qua `display_vs_neutral` |
| Cùng superfamily / cùng designer | **Có** | `superfamily` | hai thứ gộp một nhãn; ba định nghĩa superfamily khác nhau (mục 3.3) | Có: tên, designer, manufacturer, bảng superfamily |
| Khớp x-height / proportion | **Một phần** | cảnh báo `xheight_mismatch`, trục x-height, điểm xếp hạng | không phải kiểu chọn được, không có lý do tích cực "x-height khớp" | Có: `x_height_em`, `x_height_cap`, `ascender_em`, `width` |
| Tương phản weight / width | **Thiếu** | trục weight và width chỉ hiện ở tab Pair / Pair these | không có kiểu, không có mã lý do; khay Smart bỏ họ của font neo | Có: `weight_class`, `stem`, `width`, trục biến thiên `wght`/`wdth`. `PairCtx` cần thêm weight/width class |
| Cùng thời kỳ / lịch sử | **Một phần** | `same_era` | 4 nhóm thô; subclass `glyphic`, `wedge`, `slab`, `typewriter`, mọi mono và script → unknown | Một phần: chỉ từ subclass. Năm thiết kế không đo được từ hình |
| Cùng cấu trúc (humanist + humanist…) | **Có, nhưng đo khác ý nghề** | `same_structure` theo khoảng cách số đo | so cả contrast và stem nên phạt cặp "cùng khung, khác vỏ" (humanist sans + oldstyle serif) | Có: `skeleton` đã tính sẵn. Nhãn tâm cụm do AI gán, chưa người kiểm |
| Display + text | **Có** | `display_vs_neutral` | kiểm mù 2026-11-16: 40% Hợp+Tạm (5 thẻ, mẫu rất nhỏ) | Đã làm; cần hiệu chuẩn, không cần số đo mới |
| Mono phụ trợ | **Thiếu** | vai `Role::Mono` có ở backend, không tính vào số họ | không có kiểu ghép; UI không có vai `mono` trong preset và template; `contrast` coi mono ↔ sans là không tương phản | Có: class Mono, x-height, stem, `has_tnum` |
| Tiếng Việt đủ ở cả hai | **Một phần** (là bộ lọc, đúng bản chất) | bật `projectVi`: loại ứng viên thiếu ký tự, neo thiếu thì chặn (`Block::MissingVietnamese`) | chỉ đếm ký tự, chưa xét chất lượng dấu; `heading_overflow` (dấu tràn dòng) không có trong `suggest_partners` | Phủ ký tự và tràn dấu: có. Chất lượng dấu: chờ metadata anatomy đạt ≥ 90% |

## 3. Chỗ lệch phát hiện khi đọc code (chưa chạy để tái hiện)

1. **Superfamily bị che.** `services/suggest_pair.rs` xét phong cách theo thứ tự `PairStyle::ALL` (`contrast` đứng đầu) và chỉ thay lý do khi mức **cao hơn hẳn**. Source Sans + Source Serif: cả `contrast` và `superfamily` đều good → lý do giữ `serif_vs_sans`, `styles[0] = contrast`. `techniques.ts` ưu tiên `styles[0]`, nên thẻ hiện "Serif + Sans" và nhóm Superfamily gần như không có cặp serif + sans cùng bộ. `ComboSuggestionDto.style` cũng vậy. Đề xuất: thứ tự ưu tiên superfamily > contrast > …, hoặc trả lý do cho từng phong cách khớp.
2. **Tooltip "Hài hoà" sai nguồn.** `tech.harmony.tip` nói "gần nhau theo số đo", thực tế dùng embedding ảnh. Chưa tải model thì kiểu này không bao giờ ra kết quả và UI không nói lý do.
3. **Ba định nghĩa superfamily.** `family_root` (mô hình G4, chỉ theo tên), `SuperfamilyTable::related` (cổng Pairs: bảng tay 24 dòng + designer + từ đầu của tên), `family_key` (gộp ứng viên). Một cặp có thể "cùng bộ" ở màn này và không ở màn khác.
4. **"Cùng designer" gồm cả cùng manufacturer.** `same_foundry` = manufacturer bằng nhau **hoặc** designer bằng nhau, nhưng mã trả ra là `same_designer`. Hai font bất kỳ của cùng một hãng lớn được ghi là cùng designer.
5. **Một họ chỉ ra một face.** Backend giữ một face mỗi họ trước khi trả (`partners`), nên UI không còn kiểu khác của họ đó để đổi sang Regular hay một weight tương phản. Cần giải trước khi làm kiểu weight/width.
6. **Vai backend có mà UI không đưa ra:** `ui`, `mono`, `logo`.

## 4. Đề xuất thứ tự làm

| # | Việc | Ai | Cỡ | Rủi ro |
|---|---|---|---|---|
| 1 | Sửa che superfamily (3.1), tách mã `same_foundry` khỏi `same_designer` (3.4), sửa tooltip Hài hoà (3.2) | 02 + 05 | nhỏ | đổi thứ tự gợi ý; phải cập nhật `pair_golden` |
| 2 | Kiểu mới `weight_width`: cùng họ hoặc cùng bộ, khác ≥ 2 bậc weight hoặc khác width, x-height giữ nguyên; trả nhiều face của một họ | 02, rồi 05 | vừa | đụng quy tắc "một họ một chỗ" và việc bỏ họ của neo ở khay Smart |
| 3 | Kiểu mới `mono_companion` + vai `mono` trong preset/template; ưu tiên cùng bộ, rồi x-height và stem khớp | 02 + 05 | vừa | thư viện ít mono thì kết quả nghèo |
| 4 | Lý do tích cực `proportion_match` (x-height, x/cap, width gần nhau) thay vì làm thành kiểu riêng | 02 | nhỏ | ngưỡng chưa hiệu chuẩn |
| 5 | `same_structure` dùng thêm khung xương để nhận cặp "cùng khung, khác vỏ" | 04/02 | vừa | cần nhãn người cho khung xương |
| 6 | Mở rộng bảng thời kỳ (`glyphic`, `wedge`, `typewriter`) | 04 | nhỏ | gán thời kỳ là phán đoán nghề, cần chủ app duyệt |

Mọi ngưỡng mới là giả thuyết. Bộ kiểm mù 2026-11-16 đã dùng, không chỉnh theo nó; thêm kiểu mới thì cần bộ kiểm mới. Giữ nhãn "Thử nghiệm".

## 5. Cho 05 (nhóm thuật toán trên UI)

Gợi ý gom theo cách người thiết kế nghĩ, dùng id đang có; mục "(mới)" chưa có ở backend.

| Nhóm | Id | Một câu |
|---|---|---|
| Cùng hệ (an toàn nhất) | `superfamily`, `extended_family` (nhãn UI), `weight_width` (mới) | vẽ chung, khác vai |
| Tương phản | `contrast`, `display_vs_neutral`, `mono_companion` (mới) | khác rõ để phân cấp |
| Đồng điệu | `same_structure`, `same_era`, `harmony` | gần nhau về khung, thời kỳ hoặc hình |
| Điều kiện (bộ lọc, không phải kiểu) | tiếng Việt đủ, x-height khớp | áp lên mọi nhóm |

## 6. Đã làm trên `feat/081-pair-kinds` (0.8.1)

Mục 1–3 ở trên mô tả 0.8.0. Trên nhánh này:

- Mục 3.1–3.4 đã sửa; 3.5 sửa cho riêng `weight_width` (chỉ khi hỏi đúng một kiểu đó). 3.6 và tooltip Hài hoà do 05 làm.
- Superfamily dùng một định nghĩa ở cổng Pairs, nhãn ghép và đếm số họ. Khoá gộp ứng viên (`family_key`) vẫn theo gốc tên.
- Hai kiểu mới, ngưỡng là **giả thuyết chưa kiểm**:

| Kiểu | Điều kiện | good | ok |
|---|---|---|---|
| `weight_width` | cùng superfamily, cùng class (trừ khi đúng cùng họ), cùng đứng hoặc cùng nghiêng | weight cách ≥ 300, hoặc bề ngang ≥ 1,2 lần | weight cách ≥ 200, hoặc bề ngang ≥ 1,1 lần |
| `mono_companion` | đúng một bên là Mono | cùng superfamily; hoặc lệch x-height ≤ 0,025 em và stem ≤ 0,02 | x-height ≤ 0,041 em và stem ≤ 0,04 |

Cảnh báo chung (`xheight_mismatch`, `too_close_not_same`) vẫn hạ trần xuống ok.

Giới hạn đã biết:

- `weight_width` chỉ so giữa các **tệp/face** riêng. Một variable font chỉ có một face nên không tự ghép Regular với Bold của chính nó.
- Cổng va chạm: cặp đạt `mono_companion` luôn được trả `safe` (Lead quyết 2026-12-07: mono là vai phụ trợ, không phải cặp chữ chính), nên chế độ "An toàn" không ẩn chúng. Cặp bị chặn vì thiếu tiếng Việt vẫn bị loại.
- Ví dụ từ font mẫu: Roboto (x 0,528) và Source Code Pro (x 0,486) lệch 0,042 nên bị từ chối, sát ngưỡng.

## 7. Bộ kiểm mù MỚI cho hai kiểu mới (đăng ký trước, chưa dựng, chưa chấm)

Chấm **một lần**. Không dùng lại và không chỉnh gì theo bộ 2026-11-16.

- Nguồn: google/fonts (ghi rõ commit khi dựng), chỉ OFL, đủ tiếng Việt cho cả hai bên. Loại mọi họ đã xuất hiện trong `docs/team/eval/pairing/blind/key.json`. Seed mới, ghi vào README của bộ.
- 40 thẻ, xáo trộn, người chấm không thấy kiểu, mức hay nhóm:

| Nhóm | Thẻ | Cách chọn |
|---|---|---|
| `weight_width`, mô hình | 14 | cùng họ, mô hình cho good hoặc ok; ít nhất 4 thẻ theo bề ngang |
| `weight_width`, đối chứng | 6 | cùng họ, bước weight/width ngẫu nhiên mà mô hình cho weak |
| `mono_companion`, mô hình | 14 | một mono + một font chữ nền khác bộ cho good/ok; tối đa 3 thẻ cùng bộ |
| `mono_companion`, đối chứng | 6 | mono và font chữ nền ngẫu nhiên mà mô hình cho weak |

- Thang: Hợp / Tạm / Không.
- Ngưỡng đạt, tính riêng từng kiểu: mô hình Hợp+Tạm ≥ 70% (≥ 10/14); mô hình Không ≤ 15% (≤ 2/14); Hợp+Tạm của mô hình cao hơn đối chứng ≥ 20 điểm phần trăm.
- Không đạt: giữ nhãn "Thử nghiệm", ghi nguyên nhân, **không** chỉnh theo bộ này; muốn chỉnh thì cần bộ mới.
- Mẫu nhỏ, một người chấm: là kiểm khói, không phải thống kê.
- Còn phải làm trước khi dựng: thêm chế độ hai kiểu mới vào `pairing_blind` (thẻ `weight_width` cần hai face cùng họ). Nếu kho font eval không còn trên đĩa thì việc tải lại cần chủ app đồng ý.

## 8. Gán thời kỳ (chủ app đã duyệt, đã vào code)

**Quyết định:** gán theo kiểu dáng gốc, không theo năm phát hành; nhóm không chắc thì để trống. Đã áp chỗ chắc; để trống `wedge`, `calligraphic_unjoined` (độ chắc thấp) và `monoline_script`, `upright_script` (có mẫu gốc trước thế kỷ 20). `same_era` chỉ ghép khi cả hai font có nhãn. Bảng dưới là đề xuất gốc, giữ lại làm lý do.

Bốn nhóm hiện có: **A** Phục hưng (venetian, garalde), **B** chuyển tiếp thế kỷ 18 (transitional), **C** thế kỷ 19 (didone, clarendon, egyptian, grotesque), **D** thế kỷ 20 trở đi (neo-grotesque, geometric, humanist sans, humanist slab, flared, rounded, squarish). Subclass ngoài bảng hiện ra "chưa rõ". Đề xuất dưới đây là phán đoán nghề của 02, chưa đối chiếu tài liệu trong phiên này.

| Subclass | Đề xuất | Lý do ngắn | Độ chắc |
|---|---|---|---|
| `glyphic` | không gán | phỏng chữ khắc đá; mẫu trải từ cổ điển La Mã tới thiết kế thế kỷ 20 (Trajan, Albertus) | chắc là không nên gán |
| `wedge` | C | serif tam giác gắn với chữ Latin/Latinesque thế kỷ 19 | thấp |
| `slab` (nhãn cũ trên Serif) | C | slab serif ra đời đầu thế kỷ 19 | vừa; nhiều slab hiện đại vẽ theo lối humanist |
| `typewriter` (Slab, Mono) | C | máy chữ từ cuối thế kỷ 19, dạng slab đều nét | vừa |
| `serif_mono` | không gán | hình serif của mono rất đa dạng | vừa |
| `sans_mono`, `coding` | D | sans đơn cách phần lớn là thiết kế thời màn hình | vừa |
| `formal_copperplate` | B | chữ viết đĩa đồng thịnh thế kỷ 18 | vừa |
| `calligraphic_unjoined` | A | gốc chữ viết bút dẹt Phục hưng | thấp |
| `brush`, `casual_brush`, `monoline_script`, `signature`, `upright_script`, `handwritten` | D | phong cách quảng cáo và viết tay thế kỷ 20 | vừa |
| Blackletter (không có subclass) | không gán | trước cả bốn nhóm; muốn gán phải thêm nhóm "Trung cổ" | chắc là cần quyết định riêng |
| Display, Handwriting | không gán | theo mốt, không theo thời kỳ chữ in | vừa |

Câu hỏi cho chủ app: (1) có chấp nhận gán theo **kiểu dáng gốc** thay vì năm phát hành của font không; (2) các dòng "độ chắc thấp" giữ hay để "chưa rõ".
