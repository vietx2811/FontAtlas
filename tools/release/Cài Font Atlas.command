#!/bin/bash
# Cài Font Atlas từ DMG (bản chưa notarize): chép app vào Applications, gỡ quarantine, ký ad-hoc lại, rồi mở app.
# Double-click trong Finder để chạy. Không tắt Gatekeeper của máy; chỉ áp dụng cho Font Atlas.
#
# Không để lẫn bản cũ và bản mới:
#   - Bản mới được chép và ký vào một thư mục tạm cạnh đích, kiểm chữ ký xong mới đổi chỗ với bản cũ.
#     Lỗi ở bất kỳ bước nào thì bản cũ còn nguyên.
#   - Bản Font Atlas thứ hai ở thư mục Applications còn lại (/Applications hoặc ~/Applications) được báo,
#     và được hỏi để chuyển vào Thùng rác (không xoá hẳn).
#   - Tiến trình MCP của bản cũ (`app --mcp`, do app AI như Claude/Cursor chạy) được báo để mở lại app AI.
#   - In rõ phiên bản cũ → mới, và kiểm lại phiên bản sau khi cài.
#
# Biến môi trường dùng khi kiểm thử (tools/release/test_install.sh):
#   FA_INSTALL_DIR (thư mục đích), FA_OTHER_DIR (thư mục Applications "còn lại"), FA_TRASH_DIR (thay Thùng rác),
#   FA_NO_OPEN=1 (không mở app), FA_YES=1 (không hỏi, chọn mặc định).
set -euo pipefail

APP="Font Atlas.app"
BUNDLE_ID="com.vietx.fontatlas"
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/$APP"
STAGE_ROOT=""

say()  { printf '%s\n' "$*"; }
fail() { say ""; say "✗ $*"; say ""; [ "${FA_YES:-}" = 1 ] || read -r -p "Nhấn Enter để đóng…" _ || true; exit 1; }
ask()  { # ask "<câu hỏi>" → 0 nếu đồng ý (mặc định Y)
  [ "${FA_YES:-}" = 1 ] && return 0
  local ans; read -r -p "$1 [Y/n] " ans || ans=y
  case "${ans:-y}" in [nN]*) return 1 ;; *) return 0 ;; esac
}
version_of() { /usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$1/Contents/Info.plist" 2>/dev/null || echo "?"; }
# Dòng lệnh của các tiến trình chạy từ app tại $1 (khớp đúng đường dẫn, không khớp theo tên).
procs_of() { ps -axww -o pid=,command= | grep -F -- "$1/Contents/MacOS/" | grep -v -F "grep -F" || true; }
cleanup() { [ -n "$STAGE_ROOT" ] && [ -d "$STAGE_ROOT" ] && rm -rf "$STAGE_ROOT"; return 0; }
trap cleanup EXIT

say "Cài Font Atlas"
say "──────────────"
[ -d "$SRC" ] || fail "Không thấy \"$APP\" cạnh script này. Hãy chạy script từ trong cửa sổ DMG."
NEW_VER="$(version_of "$SRC")"

# Thư mục đích: /Applications nếu ghi được, nếu không thì ~/Applications.
if [ -n "${FA_INSTALL_DIR:-}" ]; then
  DIR="$FA_INSTALL_DIR"
  OTHER="${FA_OTHER_DIR:-}"
elif [ -w /Applications ]; then
  DIR="/Applications"
  OTHER="$HOME/Applications"
else
  DIR="$HOME/Applications"
  OTHER="/Applications"
  say "Không có quyền ghi /Applications, sẽ cài vào $DIR"
fi
mkdir -p "$DIR"
DST="$DIR/$APP"

# App đang chạy thì xin đóng nhẹ nhàng (như bấm Quit), không ép tắt.
if [ -z "${FA_INSTALL_DIR:-}" ] && osascript -e "application id \"$BUNDLE_ID\" is running" 2>/dev/null | grep -q true; then
  say "Font Atlas đang mở, đang đóng app…"
  osascript -e "tell application id \"$BUNDLE_ID\" to quit" >/dev/null 2>&1 || true
  for _ in $(seq 1 20); do
    osascript -e "application id \"$BUNDLE_ID\" is running" 2>/dev/null | grep -q true || break
    sleep 0.5
  done
  osascript -e "application id \"$BUNDLE_ID\" is running" 2>/dev/null | grep -q true \
    && fail "Font Atlas vẫn đang mở. Hãy thoát app (⌘Q) rồi chạy lại script."
fi
# Cửa sổ app chính chạy từ đúng thư mục đích (không tính tiến trình MCP) thì dừng, không thay app đang chạy.
if procs_of "$DST" | grep -v -q -- " --mcp"; then
  fail "Font Atlas ở $DST vẫn đang chạy. Hãy thoát app (⌘Q) rồi chạy lại script."
fi

if [ -e "$DST" ]; then
  OLD_VER="$(version_of "$DST")"
  say "Đang có: $OLD_VER   →   bản cài: $NEW_VER"
  if [ "$OLD_VER" != "?" ] && [ "$OLD_VER" != "$NEW_VER" ] \
     && [ "$(printf '%s\n%s\n' "$OLD_VER" "$NEW_VER" | sort -V | tail -1)" = "$OLD_VER" ]; then
    say "! Bản đang có MỚI HƠN bản cài này (hạ phiên bản)."
  fi
  ask "Thay $DST bằng bản $NEW_VER? Thư viện và cài đặt của bạn được giữ nguyên." \
    || { say "Đã huỷ, không thay đổi gì."; exit 0; }
else
  OLD_VER=""
  say "Cài mới bản $NEW_VER vào $DIR"
fi

# Tiến trình MCP của bản cũ: app AI giữ nó chạy bằng mã cũ cho tới khi app AI được mở lại.
MCP_OLD="$(procs_of "$DST" | grep -- " --mcp" || true)"

# 1) Chép + gỡ quarantine + ký vào thư mục tạm cùng ổ với đích (để bước đổi chỗ là đổi tên tức thì).
STAGE_ROOT="$(mktemp -d "$DIR/.fontatlas-install.XXXXXX")" || fail "Không tạo được thư mục tạm trong $DIR."
STAGE="$STAGE_ROOT/$APP"
say "• Chép app (vào thư mục tạm)"
ditto "$SRC" "$STAGE" 2>/dev/null || fail "Không chép được app. Bản đang có không bị đổi."
# ditto có thể trả 0 dù bỏ sót tệp trong bundle (vd. tệp không đọc được): đối chiếu danh sách tệp và kích thước.
list_files() { (cd "$1" && find . \( -type f -o -type l \) -print0 | xargs -0 stat -f '%z %N' | LC_ALL=C sort); }
[ "$(list_files "$SRC")" = "$(list_files "$STAGE")" ] || fail "Bản chép ra thiếu hoặc khác tệp. Bản đang có không bị đổi."
say "• Gỡ quarantine"
xattr -dr com.apple.quarantine "$STAGE" 2>/dev/null || true
say "• Ký ad-hoc lại"
codesign --force --deep --sign - --preserve-metadata=entitlements,requirements,flags,runtime "$STAGE" >/dev/null 2>&1 \
  || fail "Ký ad-hoc không thành công. Bản đang có không bị đổi."
codesign --verify --deep --strict "$STAGE" >/dev/null 2>&1 || fail "Chữ ký không hợp lệ. Bản đang có không bị đổi."
[ "$(version_of "$STAGE")" = "$NEW_VER" ] || fail "Bản chép ra không đúng phiên bản $NEW_VER. Bản đang có không bị đổi."

# 2) Đổi chỗ: bản cũ sang thư mục tạm, bản mới vào chỗ; lỗi thì trả bản cũ về.
say "• Thay bản cũ bằng bản mới"
if [ -e "$DST" ]; then
  mv "$DST" "$STAGE_ROOT/old.app" || fail "Không dời được bản cũ. Bản đang có không bị đổi."
fi
if ! mv "$STAGE" "$DST"; then
  [ -e "$STAGE_ROOT/old.app" ] && mv "$STAGE_ROOT/old.app" "$DST"
  fail "Không đặt được bản mới vào $DIR. Đã trả lại bản cũ."
fi
[ "$(version_of "$DST")" = "$NEW_VER" ] || fail "Sau khi cài, $DST không phải bản $NEW_VER."
cleanup; STAGE_ROOT=""

# 3) Bản Font Atlas thứ hai ở thư mục Applications còn lại: dễ mở nhầm từ Launchpad/Spotlight.
if [ -n "$OTHER" ] && [ -e "$OTHER/$APP" ] && [ "$OTHER/$APP" != "$DST" ]; then
  OTHER_VER="$(version_of "$OTHER/$APP")"
  say ""
  say "! Còn một bản Font Atlas khác: $OTHER/$APP (bản $OTHER_VER)."
  if procs_of "$OTHER/$APP" | grep -q .; then
    say "  Bản này đang chạy nên không đụng tới. Hãy thoát nó, rồi tự chuyển vào Thùng rác để tránh mở nhầm."
  elif ask "Chuyển bản $OTHER_VER đó vào Thùng rác (khôi phục được) để tránh mở nhầm?"; then
    TRASH="${FA_TRASH_DIR:-$HOME/.Trash}"
    T="$TRASH/Font Atlas $OTHER_VER $(date +%Y%m%d-%H%M%S).app"
    if mkdir -p "$TRASH" && mv "$OTHER/$APP" "$T" 2>/dev/null; then
      say "  Đã chuyển vào Thùng rác."
    else
      say "  Không chuyển được. Hãy tự kéo $OTHER/$APP vào Thùng rác."
    fi
  else
    say "  Giữ nguyên. Lưu ý mở đúng bản ở $DST."
  fi
fi

say ""
if [ -n "$OLD_VER" ]; then say "✓ Đã thay $OLD_VER → $NEW_VER: $DST"; else say "✓ Đã cài $NEW_VER: $DST"; fi
if [ -n "$MCP_OLD" ]; then
  say ""
  say "! Một app AI (Claude, Cursor, Codex…) đang dùng Font Atlas bản $OLD_VER qua Kết nối AI."
  say "  Hãy thoát rồi mở lại app AI đó để nó dùng bản $NEW_VER."
fi
if [ "${FA_NO_OPEN:-}" != 1 ]; then
  say "Đang mở Font Atlas…"
  open "$DST"
fi
say "Có thể đóng cửa sổ này và tháo (eject) DMG."
