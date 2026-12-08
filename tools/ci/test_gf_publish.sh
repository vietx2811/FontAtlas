#!/usr/bin/env bash
# Thử tools/gf-catalog/publish.sh với `gh` giả: tạo release không Latest khi chưa có, --clobber, kiểm kích thước asset, từ chối tên sai.
#   bash tools/ci/test_gf_publish.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
P=tools/gf-catalog/publish.sh; fail=0
source "$(dirname "$0")/lib_trash_guard.sh"; trash_guard_begin   # không file nào được vào Thùng rác thật
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT
cat > "$T/gh" <<'SH'
#!/usr/bin/env bash
echo "$*" >> "$GHLOG"
case "$1 $2" in
  "release view") [ -f "$GHSTATE/exists" ] || exit 1
     if [ "${3:-}" = "gf-catalog" ] && [ "${4:-}" = "--json" ]; then echo "{\"assets\":[{\"name\":\"gf-catalog.json.gz\",\"size\":$(cat "$GHSTATE/size" 2>/dev/null || echo 0)}]}"; fi ;;
  "release create") touch "$GHSTATE/exists" ;;
  "release upload") wc -c < "$4" | tr -d ' ' > "$GHSTATE/size"; [ -f "$GHSTATE/lie" ] && echo 1 > "$GHSTATE/size"; true ;;
esac
exit 0
SH
chmod +x "$T/gh"; export FONTATLAS_GH="$T/gh" GHLOG="$T/log" GHSTATE="$T/state"; mkdir -p "$GHSTATE"
mkdir "$T/ok"; printf 'catalogue-bytes' > "$T/ok/gf-catalog.json.gz"
unset GITHUB_SHA GF_REPO
bash $P "$T/ok/gf-catalog.json.gz" >"$T/out" 2>&1; check "release chưa có → tạo rồi đăng, thoát 0" "$?" 0
check "  tạo với --latest=false" "$(grep -c -- 'release create gf-catalog.*--latest=false' "$T/log")" 1
check "  tạo xong mới upload --clobber" "$(grep -c -- 'release upload gf-catalog .*gf-catalog.json.gz --clobber' "$T/log")" 1
check "  mọi lệnh gh trỏ repo phát hành" "$(grep -vc -- '--repo vietx2811/FontAtlas-releases' "$T/log")" 0
: > "$T/log"; bash $P "$T/ok/gf-catalog.json.gz" >"$T/out" 2>&1; check "release đã có → không tạo lại" "$(grep -c 'release create' "$T/log")" 0
check "  vẫn upload --clobber" "$(grep -c -- '--clobber' "$T/log")" 1
rm "$GHSTATE/exists"; : > "$T/log"; GITHUB_SHA=abc123 bash $P "$T/ok/gf-catalog.json.gz" >/dev/null 2>&1; check "SHA repo nguồn không có ở repo phát hành → không --target" "$(grep -c -- '--target' "$T/log")" 0
touch "$GHSTATE/lie"; bash $P "$T/ok/gf-catalog.json.gz" >"$T/out" 2>&1; check "asset sai kích thước → thoát 1" "$?" 1; rm "$GHSTATE/lie"
mkdir "$T/bad"; printf x > "$T/bad/other.gz"; bash $P "$T/bad/other.gz" >/dev/null 2>&1; check "tên asset sai → thoát 2" "$?" 2
: > "$T/empty.gz"; bash $P "$T/empty.gz" >/dev/null 2>&1; check "file rỗng → thoát 2" "$?" 2
bash $P >/dev/null 2>&1; check "thiếu đối số → lỗi" "$([ $? -ne 0 ] && echo err)" err
rm "$GHSTATE/exists"; : > "$T/log"; GF_REPO=o/r bash $P "$T/ok/gf-catalog.json.gz" >/dev/null 2>&1; check "GF_REPO đổi repo đích" "$(grep -vc -- '--repo o/r' "$T/log")" 0
trash_guard_end
exit $fail
