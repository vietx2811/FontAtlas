# Library: kịch bản QA (07)

Căn cứ: `docs/superpowers/specs/2026-12-02-library-design.md` (nhánh `spec/library` @c929479c). Nền code: dev/mvp @1f47468b (chưa có code Library: kịch bản viết trước, chạy khi 02/05/06 xong từng mốc).
Quy tắc chung: chỉ bản debug; `FONTATLAS_DATA_DIR` và mọi thư mục (Library, watched, đích Move) nằm trong thư mục tạm của lượt; font chỉ là bản sao fixture OFL đổi tên (hậu tố `FALB`); không chạm thư mục thật của chủ máy, `~/Library/Fonts`, Thùng rác thật (bản debug dùng `<data>/trash-sim`; mọi test qua `lib_trash_guard.sh`); không mạng thật (mock Google từ `tools/online-sources-qa/`, `FONTATLAS_NET_LOCALONLY=1`); dừng tiến trình theo PID của mình; giữ khoá `/tmp/fontatlas-native-qa.lock`.
Mức: **R** = test Rust (CI), **G** = GUI QA bản debug, **C** = kiểm bằng script.
Bất biến kiểm cuối MỌI ca (script `check_library.py`, viết cùng harness): (I1) mỗi file trong `Library/<Họ>/` có đúng 1 dòng `file_locations` kind Library và hash khớp nội dung; (I2) không có file dở (`*.part`, tmp) trong Library; (I3) không có file nào của thư mục watched bị đổi/xoá (so băng sha256+mtime chụp trước); (I4) không có file Adobe trong Library; (I5) không file nào vào `~/.Trash` thật; (I6) cấu trúc `Library/<Họ>/<file>`, không lồng sâu hơn.

## LB-1 Chép nền + sống sót khi khởi động lại
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 1a | Thả 1 file (Oswald FALB) | font hiện trong lưới ngay (index từ bản gốc), nhãn "đang chép"; khay có việc `LibraryCopy`; xong → nhãn "trong Library", `Library/Oswald FALB/…` đúng hash; bản gốc nguyên vẹn | G,C |
| 1b | Thả 40 file cùng lúc | tối đa 2 file chép đồng thời (đo bằng log/inotify), UI không đứng, đếm + byte trong khay đúng; xong đủ 40, I1–I6 sạch | G,C |
| 1c | Tạm dừng / tiếp tục / huỷ từ khay giữa chừng | dừng thật (không file mới xuất hiện khi tạm dừng); huỷ → không file dở, các file đã xong giữ nguyên, font chưa chép vẫn dùng được từ bản gốc | G,C |
| 1d | Kill app (PID của mình) giữa lúc chép 40 file, mở lại | hàng đợi khôi phục từ store, tiếp tục đúng phần còn lại, không chép lặp file đã xong, không file dở; kết quả cuối như 1b | G,C |
| 1e | Kill ngay trong lúc 1 file đang ghi | mở lại: file dở bị dọn, chép lại từ đầu, hash khớp | G,C |
| 1f | Có tải Google (mock chậm) + kích hoạt hàng loạt đang chạy | hàng đợi chép **nhường** (tạm dừng) cho tới khi tải/kích hoạt xong, rồi tự chạy tiếp | G |
| 1g | Thả cùng file lần 2 (cùng hash) | không chép thêm, thông báo "đã có trong Library", `Library` không đổi | R,G |
| 1h | Hai file khác nội dung cùng PostScript | giữ cả hai (tên file không đè: `free_dest`), bản mới đánh dấu; cùng họ cùng thư mục | R,G |
| 1i | File nằm ở iCloud chỉ-đám-mây (dataless, thư mục iCloud MỚI do QA tạo, `brctl evict`) | tải về trước rồi mới chép (khay thể hiện 2 bước); xong có bản Library; nếu tải lỗi → việc báo lỗi, font không mất | G (cần iCloud thật, chạy tay khi Lead cho phép) |

## LB-2 Ghim khi bật / yêu thích
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 2a | Font ở watched folder, bật | bật **ngay** từ bản gốc (CoreText thấy, không chờ chép); việc chép xếp hàng; xong thì thẻ có "trong Library" | G,C |
| 2b | Yêu thích 1 font ở watched folder | chép vào Library như 2a (không cần bật) | G,C |
| 2c | Bật font khi chép lỗi (đích không ghi được / đầy) | vẫn bật từ bản gốc; thẻ có dấu "!" "chưa ở trong Library" + tooltip; không crash | R,G |
| 2d | Bật font đã có bản Library | không chép thêm; bật từ bản **Library** (ưu tiên: đường dẫn CoreText nằm trong Library) | R,G,C |
| 2e | Sau 2a, tắt/bật lại rồi mở lại app | bật lần sau từ Library (đường dẫn Library) | G,C |
| 2f | Sau 2a, xoá/đổi tên bản gốc rồi mở lại app | font vẫn dùng được (từ Library), không báo thiếu | G |
| 2g | Font Adobe Fonts (đường dẫn CoreSync/livetype, fixture) bật/yêu thích | **không** chép (I4); bật bình thường; thẻ KHÔNG có dấu "!" lỗi mà có chú thích "Adobe quản lý" | R,G,C |
| 2h | Bỏ yêu thích / tắt font đã chép | bản Library **giữ nguyên** (không tự xoá) | G |
| 2i | Cùng PostScript hai bản khác (1h), bật bản thứ hai | hỏi đúng 1 lần chọn bản nào; nhớ lựa chọn | G |

## LB-3 Kéo thả file / thư mục
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 3a | Thả thư mục | hỏi "Theo dõi thư mục này" (mặc định) / "Chép vào Library"; Esc/huỷ = không làm gì | G |
| 3b | Chọn "Theo dõi" | thành watched folder, không chép, không đổi gì trong thư mục (I3) | G,C |
| 3c | Chọn "Chép vào Library" | chép toàn bộ (cây con bị dẹt thành `Library/<Họ>/<file>`), I1–I6 sạch, thư mục gốc nguyên | G,C |
| 3d | Tuỳ chọn "Di chuyển" (thay vì chép) | sau khi bản Library xác minh, bản gốc vào Thùng rác (`trash-sim`), có Hoàn tác khôi phục đúng chỗ; nếu chép lỗi → bản gốc KHÔNG bị xoá | R,G,C |
| 3e | Thả file không phải font / file hỏng / .zip | bỏ qua có báo, không chép rác | R,G |
| 3f | Tên có dấu cách + Unicode + tên trùng giữa hai thư mục khác nội dung | không đè nhau; đúng họ | R,G |
| 3g | Thả file Adobe (đường dẫn Adobe) | không chép (I4), báo lý do | R |

## LB-4 Sync + tự đồng bộ thư mục watched
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 4a | Thư mục watched 10 font, bấm "Đồng bộ vào Library" | xem trước (số file + dung lượng) khớp thật; xác nhận → việc trong khay; xong: dòng thư mục hiện "0 chưa vào Library"; I3 sạch | G,C |
| 4b | Đồng bộ lần 2 ngay sau | kế hoạch rỗng ("không có gì để chép"), không việc mới | R,G |
| 4c | Thêm 3 font mới vào thư mục (tay) rồi đồng bộ | chỉ chép 3 font mới | G |
| 4d | Bật "tự đồng bộ font mới", rồi thêm font | font mới tự vào hàng đợi sau khi watcher thấy (≤ vài giây); tắt tuỳ chọn → font mới sau đó KHÔNG tự chép | G |
| 4e | Sửa nội dung 1 font đã sync (cùng tên, hash mới) rồi đồng bộ | giữ cả hai bản (quy tắc 3), không đè bản Library cũ | R,G |
| 4f | Xoá font khỏi thư mục watched sau khi đã sync | bản Library còn, font vẫn dùng được; Font Atlas không xoá gì trong thư mục (I3) | G |
| 4g | Thư mục watched bị ngắt (đổi tên thư mục / rút đĩa giả bằng ảnh đĩa tháo) | font có bản Library vẫn dùng; font chưa có hiện trạng thái thiếu/offline như hiện tại; nối lại → hồi phục không tạo bản trùng | G |
| 4h | Thư mục có Adobe/CoreSync | đồng bộ bỏ qua, kế hoạch ghi rõ "n file Adobe không chép" | R,G |
| 4i | Duplicates: bản trong watched = bản trong Library | hiển thị "đã đồng bộ", **không** phải trùng; không bao giờ đề nghị bỏ bản Library cuối cùng | R,G |

## LB-5 Migration một lần (Loose / Google / Organized)
Dựng dữ liệu trước-migration bằng `FONTATLAS_DATA_DIR` tạo từ bản cũ (tag/commit trước 1f47468b) hoặc fixture DB; sau đó mở bằng bản mới.
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 5a | Dữ liệu có font Loose (kéo thả cũ) | một lần: chép vào Library (bản gốc nguyên vẹn), nguồn Loose rỗng/ẩn; đếm khớp; mở lại app KHÔNG chạy lại | R,G,C |
| 5b | Có thư mục Google managed (provenance.json) | chuyển dưới `Library/`; `provenance.json` còn; `gf_managed_dir` = Library root; font Google đang bật vẫn bật với đường dẫn mới; `check_managed` sạch | R,G,C |
| 5c | Có Organized Library root đã đặt | đề nghị dùng làm vị trí Library; chấp nhận → dùng nguyên không chép lại; từ chối → Library mặc định, Organized giữ nguyên | R,G |
| 5d | Cả ba cùng lúc, cùng một font ở hai nơi | một bản Library (khử trùng theo hash), mọi `file_locations` đúng; không mất font nào; số font thư viện trước = sau | R,C |
| 5e | Kill giữa migration | mở lại: tiếp tục/rollback nhất quán (mỗi font đúng một nơi hoặc còn nguyên chỗ cũ), không nhân đôi | G |
| 5f | DB cũ thiếu cột/không có Loose | migration không lỗi, Library trống tạo sẵn | R |
| 5g | Cài mới (không dữ liệu) | Library được tạo ở lần chạy đầu, hiện đầu tiên trong Sidebar | G |

## LB-6 Move Library…
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 6a | Đổi vị trí sang thư mục tạm khác | việc trong khay: chép-kiểm-xác minh, rồi bản cũ vào Thùng rác (`trash-sim`); font đang bật vẫn bật (đường dẫn mới); `file_locations` cập nhật; I1–I6 ở chỗ mới | G,C |
| 6b | Đích không ghi được / không đủ chỗ / nằm trong chính Library | từ chối ngay, không đổi cấu hình, không file nào dịch chuyển | R,G |
| 6c | Đích nằm trong iCloud Drive / Google Drive / Dropbox / OneDrive (đường dẫn giả có thành phần tên đó trong thư mục tạm) | hiện cảnh báo rõ, cho phép tiếp tục sau khi xác nhận | R,G |
| 6d | Huỷ giữa chừng / kill app | cấu hình giữ vị trí cũ; không file dở ở đích; mở lại nhất quán (không nhân đôi) | G,C |
| 6e | Đường dẫn dấu cách + Unicode | như 6a | G |
| 6f | Sau Move: bật font chưa bật, kéo thả, sync | mọi thứ dùng vị trí mới; vị trí cũ không bị ghi | G,C |
| 6g | Thư mục Google trong Library khi Move | `provenance.json` đi theo; cập nhật Google sau Move vẫn đúng | G |

## LB-7 Đĩa gần đầy (< 1 GB trống)
Giả lập thật, không cần cờ giả: tạo ảnh đĩa nhỏ trong thư mục tạm (`hdiutil create -size 64m -fs APFS`), gắn vào mount point trong thư mục tạm của lượt, đặt Library ở đó. Ổ đó luôn < 1 GB trống nên "giữ ≥ 1 GB trống" luôn kích hoạt. Chỉ tháo (`hdiutil detach <dev của mình>`) đúng thiết bị đã gắn.
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 7a | Thả font khi đĩa < 1 GB trống | việc chép dừng với thông báo rõ (vi+en) "đĩa gần đầy", không file dở, font vẫn dùng từ bản gốc, ghim (2c) hiện dấu "!" | R,G |
| 7b | Đĩa vừa đủ trước nhưng đầy giữa chừng (ảnh đĩa 8 MB + font lớn hơn) | dừng sạch, không file dở, các file đã xong giữ nguyên | G |
| 7c | Giải phóng chỗ (hoặc đổi Library sang ổ khác), bấm tiếp tục | hàng đợi tiếp tục đúng phần còn lại | G |
| 7d | Đĩa gần đầy + Move Library | từ chối trước khi chép (6b) | G |
| 7e | Test đơn vị ngưỡng: 1 GB − 1 byte / đúng 1 GB / +1 | hành vi đúng ranh giới (cần hàm đọc dung lượng trống tiêm được; xin 02 một điểm tiêm `free_bytes` cho test R) | R |

## LB-8 Adobe không bao giờ chép
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 8a | Font Adobe (fixture đặt dưới `…/Adobe/CoreSync/plugins/livetype/…` trong thư mục tạm) hiện trong Sidebar Adobe | mọi đường vào Library (thả, sync, bật, yêu thích, migration, Move) đều **không** tạo bản Library (I4 sau mỗi đường) | R,G,C |
| 8b | Cùng font Adobe nhưng bị sao chép tay ra thư mục thường | coi như font thường (chép được): ranh giới chỉ theo đường dẫn nguồn, không theo tên | R |
| 8c | Mock Google: họ tải về thì vào `Library/<Họ>/` kèm `provenance.json`; Adobe vẫn chỉ đọc | I1–I6 sạch; `check_no_remote` ngoài loopback không có | G,C |

## LB-9 Xoá khỏi Library + Duplicates
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 9a | Xoá font không bật, không yêu thích | vào `trash-sim`, Hoàn tác khôi phục đúng chỗ, hash cũ | G,C |
| 9b | Xoá font đang bật / yêu thích | hỏi xác nhận trước; huỷ → không đổi | G |
| 9c | Xoá bản Library của font còn bản ở watched | font vẫn dùng từ bản gốc; thẻ lại có "chưa ở trong Library"; pin rule chép lại khi bật | G |
| 9d | Duplicates không đề nghị xoá bản Library cuối cùng | đúng như 4i | R |

## Dependencies và thứ tự chạy
1. Có thể viết trước và chạy ngay khi có: test R cho model/migration/dedupe (02), CI script `test_library_*.sh` (tôi viết, dùng `lib_trash_guard.sh`).
2. 06 xong prefer-Library + pin-on-activate → LB-2, 8.
3. 05 xong UI Sidebar/Settings/khay → các ca G.
4. Harness: mở rộng `tools/online-sources-qa/` thành `tools/library-qa/` (tạo thư mục fixture, `check_library.py`, GUI driver theo mẫu `gui/run12.py`).
**Xin 02**: (a) điểm tiêm đọc dung lượng trống cho test R (7e); (b) tên khoá `ui.qa` hoặc lệnh Tauri để kiểm hàng đợi `LibraryCopy` (đếm, trạng thái); (c) cờ debug chỉ định `FONTATLAS_LIBRARY_DIR` để QA đặt Library khi cài mới.

## Bổ sung cho lượt chính thức (Lead 2026-12-02)
## LB-10 Sao lưu dữ liệu
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 10a | Tạo bản sao lưu vào thư mục tạm | file/thư mục sao lưu đủ DB người dùng + cài đặt; **không** chứa font (Library nằm ngoài) hoặc ghi rõ cái gì có/không; không đụng dữ liệu đang chạy | R,G |
| 10b | Khôi phục vào `FONTATLAS_DATA_DIR` mới | yêu thích/bộ sưu tập/Case/cài đặt trở lại; nguồn Library vẫn một; font Library còn nguyên (hash) | R,G |
| 10c | Khôi phục khi Library đã mất / đổi chỗ | báo rõ, không crash; font không còn thì hiện trạng thái thiếu, không tạo Library rỗng đè | G |
| 10d | Sao lưu rồi khôi phục không đổi số liệu (số font, yêu thích) | trước = sau | R |

## LB-11 Nhận (adopt) Organized Library + Onboarding mới
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 11a | Dữ liệu cũ có Organized root: mở bản mới | được đề nghị làm vị trí Library; chấp nhận → dùng tại chỗ, không chép lại, file giữ nguyên inode; từ chối → Library mặc định, Organized giữ nguyên | R,G |
| 11b | Onboarding lần đầu: bước Library | giải thích ngắn (vi+en), mặc định `<data>/Library`, đổi được trước khi tạo; cảnh báo cloud nếu chọn chỗ trong iCloud/Dropbox | G |
| 11c | Onboarding: thả thư mục/ font mẫu vào | hỏi Theo dõi / Chép; xong Sidebar có Library đầu tiên | G |

## LB-12 Kéo thả Finder thật + UI
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 12a | Kéo file font từ Finder (thư mục tạm) vào cửa sổ app (computer-use, nếu được cấp) | như 3a–3c qua UI thật; thẻ hiện "đang chép" rồi "trong Library" | G |
| 12b | UI: Sidebar thứ tự Library → Online Sources → Watched; dòng watched "n chưa vào Library" + nút Đồng bộ; Settings → Library (vị trí, Move…, tự đồng bộ từng thư mục); dấu "!" khi chưa vào Library; khay (tạm dừng/huỷ, đếm + byte) | đúng như spec, vi+en, tooltip thuật ngữ, ảnh cửa sổ thật (`screencapture -l`) | G |
| 12c | Duplicates: bản trong watched = bản Library hiện "đã đồng bộ", không đề nghị xoá bản Library cuối | như 4i qua UI | G |

## LB-13 Chuyển Library khác ổ khi có font đang bật
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 13a | Bật 3 font (từ Library), Move sang ảnh đĩa khác ổ (hdiutil, thư mục tạm hệ thống) | chép-kiểm-xác minh, bản cũ vào Thùng rác giả; font đang bật vẫn bật với đường dẫn mới (CoreText), không bật lại thừa | G,C |
| 13b | Ổ đích đầy giữa chừng | dừng sạch, Library cũ nguyên vẹn và vẫn là nguồn, không file dở ở đích | G |
| 13c | Kill giữa lúc Move khác ổ | mở lại nhất quán, mọi font ở đúng một nơi, font bật còn dùng được | G |

## LB-14 Ca thêm từ review độc lập (Lead 2026-12-02)
| # | Bước | Đạt khi | Mức |
|---|---|---|---|
| 14a | Họ trùng tên: Library có bản local `Oswald FAGF` (không `provenance.json`) VÀ họ Google cùng tên; cập nhật rồi gỡ bản Google | chỉ file có trong `provenance.json` bị đổi/gỡ; file local trong cùng thư mục họ nguyên vẹn (hash, mtime); hoàn tác khôi phục đúng | R,G,C |
| 14b | Bắt đầu Move Library khi hàng đợi chép đang chạy (bulk 40) | hoặc từ chối rõ ràng, hoặc tạm dừng hàng đợi, chép xong rồi chuyển; kết quả cuối: đủ 40 ở đích, không file ở cả hai nơi, không mất việc đang chờ | G,C |
| 14c | Kill app giữa lúc Move Library (cùng ổ và khác ổ) | mở lại nhất quán: mọi font đúng một nơi (cũ hoặc mới), cấu hình trỏ đúng nơi có đủ file, font bật dùng được, không file dở; tiếp tục hoặc huỷ được | G,C |
| 14d | Khôi phục bản sao lưu CŨ NHẤT khi đã đủ 5 bản auto | khôi phục thành công, bản an toàn trước khôi phục không đẩy mất bản cần khôi phục (dọn chỉ theo thứ tự tuổi sau khi xong); sau mở lại dữ liệu đúng | G |
| 14e | Đặt/Move Library vào thư mục đang theo dõi (watched) hoặc vào `~/Library/Fonts` (dùng HOME giả) | bị từ chối, cấu hình cũ giữ nguyên, không file nào dịch chuyển | R,G |
