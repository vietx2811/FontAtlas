#!/usr/bin/env bash
# QA luồng chính trên app native thật (bản DEBUG, dữ liệu tạm; không bao giờ chạm thư viện thật).
# bash UX/src-tauri/tests/qa/run.sh   (cần đã chạy: cd UX && cargo tauri build --debug --bundles app --config src-tauri/tauri.dev.conf.json)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
UX="$(cd "$HERE/../../.." && pwd)"
APP="$UX/src-tauri/target/debug/bundle/macos/Font Atlas.app/Contents/MacOS/app"
# FONTATLAS_QA_PREP_ONLY=1: chỉ chạy phần chuẩn bị (khoá, quét, chép + đổi tên fixture, preflight) rồi dừng, không mở app; dùng cho tools/ci/test_qa_prep.sh.
test -x "$APP" || [ "${FONTATLAS_QA_PREP_ONLY:-}" = 1 ] || { echo "thiếu bản debug: cd UX && cargo tauri build --debug --bundles app --config src-tauri/tauri.dev.conf.json"; exit 1; }
# Không bao giờ chạy QA bằng bundle mang identifier của bản cài (sẽ ghi vào LocalStorage/Logs của bản cài).
[ "${FONTATLAS_QA_PREP_ONLY:-}" = 1 ] || bash "$UX/../tools/ci/assert_dev_bundle.sh" "${APP%/Contents/MacOS/app}"
# QA phải chạy qua CI cục bộ (khoá + hàng đợi) và đúng bundle của SHA đang checkout: bundle nằm ở target/ DÙNG CHUNG nên run khác có thể đã ghi đè nó.
# Chạy lại riêng: bash tools/ci/local_ci.sh <ref> --qa-only. Bỏ qua kiểm (chỉ khi tự biết mình đang làm gì): FONTATLAS_QA_NO_GUARD=1.
if [ "${FONTATLAS_QA_NO_GUARD:-}" != 1 ]; then
  [ "${FONTATLAS_CI_RUN:-}" = 1 ] || { echo "run.sh phải chạy qua khoá CI: bash tools/ci/local_ci.sh <ref> --qa-only (hoặc FONTATLAS_QA_NO_GUARD=1)"; exit 1; }
  STAMP="$UX/src-tauri/target/debug/bundle/.built-sha"   # ghi bởi local_ci sau khi build xong
  WANT="$(git -C "$UX" rev-parse HEAD 2>/dev/null || true)"
  HAVE="$(cat "$STAMP" 2>/dev/null || true)"
  echo "bundle SHA: ${HAVE:-không có}; mã nguồn SHA: ${WANT:-?}"
  [ -n "$WANT" ] && [ "$HAVE" = "$WANT" ] || { echo "bundle không khớp SHA đang checkout → từ chối chạy QA (build lại: bash tools/ci/local_ci.sh <ref>)"; exit 1; }
fi
echo "tải máy: $(uptime | sed 's/.*load averages*: //')"
# Chỉ MỘT lượt QA native tại một thời điểm trên máy: font đăng ký phiên (CoreText) của app đang chạy là toàn người dùng, nên lượt QA khác
# (CI cục bộ, worktree khác) làm font của mình thành "đã có sẵn · ứng dụng khác" và dọn không sạch (conflict-clean left:5, available-*).
LOCK="${FONTATLAS_QA_LOCK:-/tmp/fontatlas-native-qa.lock}"
LAST_HOLDER=""
for _ in $(seq 1 600); do
  if mkdir "$LOCK" 2>/dev/null; then echo $$ > "$LOCK/pid"; break; fi
  holder="$(cat "$LOCK/pid" 2>/dev/null || true)"; [ -n "$holder" ] && LAST_HOLDER="$holder"
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then rm -rf "$LOCK"; continue; fi   # người giữ khoá đã chết
  [ $((_ % 30)) -eq 1 ] && echo "chờ lượt QA native khác (pid ${holder:-?}) xong…"
  sleep 3
done
[ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] || { echo "không lấy được khoá QA native sau 30 phút"; exit 1; }
echo "khoá QA: $LOCK, pid $$ (người giữ trước: ${LAST_HOLDER:-không})"
release_lock() { [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$LOCK"; true; }
trap release_lock EXIT
# Thư mục tạm của QA (ảnh chụp + dữ liệu, ~40 MB/lượt) đặt ở ổ dữ liệu khi có, không ở ổ hệ thống (đang thiếu chỗ).
# Đường dẫn riêng của máy không nằm trong repo: đặt FONTATLAS_QA_TMP trong ~/.fontatlas-ci/env (không commit). Không đặt thì dùng TMPDIR.
if [ -z "${FONTATLAS_CI_HOME:-}" ] && [ -f "$HOME/.fontatlas-ci/env" ]; then . "$HOME/.fontatlas-ci/env"; fi
QA_BASE="${FONTATLAS_QA_TMP:-}"
# Dọn đăng ký font còn sót từ lượt QA trước bị ngắt giữa chừng (persistent scope sống qua tiến trình). Chỉ file dưới thư mục QA có qa.js,
# dưới thư mục QA tạm (QA_BASE) hoặc dưới các thư mục trong FONTATLAS_QA_SWEEP_DIRS (phân cách bằng ':'). Không bao giờ font hệ thống / Fonts.
sweep_qa_fonts() {
  command -v swift >/dev/null || return 0
  local extra=() d; IFS=: read -r -a extra <<< "${FONTATLAS_QA_SWEEP_DIRS:-}"
  swift "$HERE/unregister_qa_fonts.swift" ${QA_BASE:+"$QA_BASE"} ${extra[@]+"${extra[@]}"} 2>/dev/null || true
}
sweep_qa_fonts
if [ -n "$QA_BASE" ]; then
  mkdir -p "$QA_BASE"
  # Dọn lượt QA cũ hơn 7 ngày, chỉ thư mục có qa.js do chính script này tạo.
  find "$QA_BASE" -maxdepth 1 -name 'qa.*' -type d -mtime +7 -exec test -f '{}/qa.js' \; -exec rm -rf '{}' + 2>/dev/null || true
  QA="$(mktemp -d "$QA_BASE/qa.XXXXXX")"
else
  QA="$(mktemp -d)"
fi
F="$UX/src-tauri/crates/fontatlas-core/tests/fixtures"
mkdir -p "$QA/A" "$QA/B" "$QA/C" "$QA/E" "$QA/G" "$QA/H" "$QA/data"
cp "$F"/{roboto,roboto_italic_vf,open_sans,public_sans_vf}.ttf "$QA/A/"
cp "$F"/{playfair_display,libre_baskerville,libre_baskerville_italic_vf,fira_sans_regular}.ttf "$QA/B/"
cp "$F"/{bebas_neue,oswald_vf,dancing_script_vf,miltonian,source_code_pro}.ttf "$QA/C/"
# G (cuối QA): bản chép một font hệ thống (giống hệt từng byte) → trạng thái "Có sẵn trên máy". Không có thì QA bỏ qua bước.
SYS="/System/Library/Fonts/Supplemental/Academy Engraved LET Fonts.ttf"; [ -f "$SYS" ] && cp "$SYS" "$QA/G/academy_copy.ttf" || true
cp "$F/roboto_vf.ttf" "$QA/H/" # H (cuối QA): VF Roboto trùng PostScript "Roboto-Regular" với roboto.ttf static → bước «Giữ cả hai» G7b
cp "$F/roboto.ttf" "$QA/C/roboto_copy.ttf" # cùng nội dung với A/roboto.ttf: nhóm "Cùng tệp" cho bước duplicates-view
# Đổi tên (family/full/PostScript, hậu tố « FAQA») của MỌI bản sao fixture trừ G (font hệ thống), chỉ trong thư mục QA tạm: QA không phụ thuộc vào font
# đã cài/đăng ký trên máy (RightFont, Adobe Fonts…), mà bản gốc trong repo không đổi. VF và static cùng họ vẫn cùng PostScript sau khi đổi.
python3 "$HERE/patch_font_names.py" "$QA/A" "$QA/B" "$QA/C" "$QA/H" > "$QA/patched_names.tsv" || { echo "đổi tên font fixture thất bại"; exit 1; }
# 0.9.3: cặp cùng tên khác định dạng (TTF + OTF) cho bước "trùng tên"; nguồn J chỉ được thêm ở bước đó (cuối lượt) nên không đổi số đếm các bước khác.
mkdir -p "$QA/J"; cp "$QA/C/bebas_neue.ttf" "$QA/J/bebas_neue.otf" && printf '\0\0\0\0' >> "$QA/J/bebas_neue.otf" # đổi byte (chèn đệm cuối) để không bị gộp "cùng tệp" với bản .ttf; tên giữ nguyên
# K: 8 bản sao đổi tên khác nhau (>= 30 face đã đo cùng 27 face sẵn) để Thấp/Vừa/Cao (p33/p67 của chính thư viện, ẩn khi N < 30) hiện ra; nguồn K chỉ được thêm ở bước Anatomy 0.9.3.
mkdir -p "$QA/K"; _k=1; for _f in open_sans fira_sans_regular playfair_display libre_baskerville bebas_neue miltonian source_code_pro roboto; do cp "$F/$_f.ttf" "$QA/K/k$_k.ttf"; python3 "$HERE/patch_font_names.py" --suffix "FAQAK$_k" "$QA/K/k$_k.ttf" >> "$QA/patched_names.tsv" || exit 1; _k=$((_k+1)); done
# I (chỉ trong bước card-layout, thêm rồi gỡ): một họ 3 kiểu để chụp được thẻ có 2 lớp xếp chồng mà không đổi số đếm của các bước khác.
mkdir -p "$QA/I"
for st in Regular Medium Bold; do cp "$F/fira_sans_regular.ttf" "$QA/I/stack_$st.ttf"; python3 "$HERE/patch_font_names.py" --suffix FAQAStack --style "$st" "$QA/I/stack_$st.ttf" >> "$QA/patched_names.tsv" || { echo "đổi tên font fixture thất bại"; exit 1; }; done
# E (chỉ thêm ở bước cuối của QA): 12 bản SỬA 2 byte của font đã có (cùng tên PostScript ĐÃ ĐỔI, khác nội dung) để có xung đột kích hoạt thật,
# tự QA đăng ký bản gốc trước rồi kiểm hộp thoại «đã có trên máy»: giữ nguyên độ phủ đường xung đột.
for n in roboto roboto_italic_vf open_sans public_sans_vf playfair_display libre_baskerville fira_sans_regular bebas_neue oswald_vf dancing_script_vf miltonian source_code_pro; do src="$(ls "$QA"/{A,B,C}/$n.ttf 2>/dev/null | head -1 || true)"; [ -n "$src" ] || { echo "thiếu fixture đã đổi tên: $n"; exit 1; }; cp "$src" "$QA/E/$n.ttf"; printf 'QA' >> "$QA/E/$n.ttf"; done
# Preflight: tên đã ĐỔI của fixture không được đã đăng ký từ file khác (app khác, lượt QA cũ chưa dọn). Font thật của chủ máy không còn va chạm. Nếu có, các bước
# kích hoạt ra «Chưa bật» / «1 font đã có trên máy» và QA đỏ giả. Báo đường dẫn font trùng + người giữ khoá để biết ai gây ra. Bỏ qua có chủ đích:
# FONTATLAS_QA_ALLOW_REGISTERED=1 (QA vẫn sẽ chạy và có thể đỏ ở các bước kích hoạt).
if command -v swift >/dev/null; then
  PRC=0; PRE="$(swift "$HERE/qa_preflight_fonts.swift" "$QA/A" "$QA/B" "$QA/C" "$QA/H" 2>/dev/null)" || PRC=$?   # set -e: không để mã 2 giết script trước khi in
  if [ $PRC -eq 2 ]; then
    echo "QA preflight: font fixture đã được đăng ký ở nơi khác trên máy:"; echo "$PRE" | sed 's/^/  /'
    echo "  (khoá QA: pid $$, người giữ trước: ${LAST_HOLDER:-không}; app đang chạy có thể đã đăng ký: Adobe Fonts/Illustrator, Font Book, lượt QA/worktree khác)"
    if [ "${FONTATLAS_QA_ALLOW_REGISTERED:-}" = 1 ]; then echo "  FONTATLAS_QA_ALLOW_REGISTERED=1: vẫn chạy"; else echo "  Dừng (exit 3). Gỡ các font trên rồi chạy lại, hoặc đặt FONTATLAS_QA_ALLOW_REGISTERED=1."; exit 3; fi
  fi
fi
if [ "${FONTATLAS_QA_PREP_ONLY:-}" = 1 ]; then echo "PREP-OK $QA"; exit 0; fi
sed -e "s#__QA_DIR__#$QA#g" -e "s#__QA_LANG__#${QA_LANG:-vi}#g" -e "s#__QA_WIN__#${FONTATLAS_QA_WIN:-}#g" "$HERE/main_flows.js" > "$QA/qa.js"
# QA_LANG=en: các bộ chọn theo aria-label viết bằng tiếng Việt đổi sang đúng chuỗi tiếng Anh của app (khoá i18n tương ứng), để các bước vẫn tìm được phần tử và chụp ảnh bản tiếng Anh.
if [ "${QA_LANG:-vi}" = "en" ]; then
  for pair in 'Thanh bên|Sidebar' 'Cài đặt|Settings' 'Giao diện sáng/tối|Light/dark theme' 'Chi tiết font|Font details' 'Tương tự|Similar' 'Tên dự án|Project name' 'Phân loại|Class' 'Giải phẫu|Anatomy' 'Ghép cặp|Pairing'; do
    sed -i '' "s#aria-label=\"${pair%%|*}\"#aria-label=\"${pair##*|}\"#g" "$QA/qa.js"
  done
  sed -i '' "s#'Xem family'#'View family'#g" "$QA/qa.js"
fi
# Lỗi cú pháp trong kịch bản làm QA "treo" 15 phút mà không ghi bước nào: kiểm trước khi mở app.
if command -v node >/dev/null; then node --check "$QA/qa.js" || { echo "qa.js lỗi cú pháp"; exit 1; }; fi
mkdir -p "$QA/zipout"
FONTATLAS_DATA_DIR="$QA/data" FONTATLAS_QA_SCRIPT="$QA/qa.js" "$APP" > "$QA/app.log" 2>&1 &
PID=$!
# Cầu nối cho bước QA "AI bật/tắt font": client thử gửi lệnh tới mcp.sock của app QA (dữ liệu tạm), xem ai_watch.py. Dừng khi app thoát.
python3 -I "$HERE/ai_watch.py" "$QA/data" "$QA" "$PID" "$APP" > "$QA/ai_watch.log" 2>&1 &
WATCH=$!
# Ghi app đang ở trước mỗi 2 giây (chỉ tên app): báo cáo dùng để giải thích bước ENV.
( while kill -0 "$PID" 2>/dev/null; do printf '%s\t%s\n' "$(date +%s)" "$(lsappinfo info "$(lsappinfo front)" 2>/dev/null | head -1 | cut -d'"' -f2)"; sleep 2; done ) > "$QA/front.log" 2>/dev/null &
FRONTW=$!
trap 'kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; kill "$WATCH" 2>/dev/null || true; kill "$FRONTW" 2>/dev/null || true; sweep_qa_fonts; release_lock' EXIT   # chỉ PID của chính mình
q() { sqlite3 "file:$QA/data/user.db?mode=ro" "$1" 2>/dev/null || true; }
# Tối đa 15 phút (máy bận chạy chậm hơn); kiểm mỗi 2 giây để dừng ngay khi script báo xong.
for _ in $(seq 1 450); do
  sleep 2
  # Dừng khi script ghi bước kết thúc. So TÊN BƯỚC (json_extract), không so chuỗi: chi tiết của bước thường có thể chứa chữ "error".
  [ -n "$(q "select 1 from settings where key like 'ui.qa.%' and json_extract(value,'\$.step') in ('done','error','onb-stuck') limit 1")" ] && break
done
for t in "$QA"/data/snap-*.tiff; do [ -f "$t" ] && sips -s format png "$t" --out "${t%.tiff}.png" >/dev/null && rm "$t"; done
echo "ảnh: $QA/data/snap-*.png"
for th in light dark; do b64="$(q "select value from settings where key like 'ui.qapng.$th.%' order by key" | tr -d '\n')"; [ -n "$b64" ] && printf '%s' "$b64" | base64 -D > "$QA/data/png-$th.png" && echo "ảnh PNG xuất ($th): $QA/data/png-$th.png"; done
q "select value from settings where key like 'ui.qa.%' order by key" | FONTATLAS_QA_FRONT_LOG="$QA/front.log" python3 -I "$HERE/report.py"
