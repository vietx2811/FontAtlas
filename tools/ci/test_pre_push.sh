#!/usr/bin/env bash
# Thử hook pre-push: dev/mvp, main cần note CI máy xanh VÀ lượt GitHub `ci` thành công trên đúng SHA; chỉ đổi docs/*.md thì chỉ cần note.
# Dùng repo git tạm và `gh` giả (FONTATLAS_GH), không gọi mạng.
#   bash tools/ci/test_pre_push.sh
set -uo pipefail
HOOK="$(cd "$(dirname "$0")" && pwd)/pre-push"
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT
fail=0; check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
unset FONTATLAS_CI_SKIP
cat > "$T/gh" <<'SH'
#!/usr/bin/env bash
echo "$*" >> "$GHFAKE/args"
sha=""; while [ $# -gt 0 ]; do [ "$1" = --commit ] && sha="$2"; shift; done
[ -f "$GHFAKE/broken" ] && { echo "HTTP 401" >&2; exit 1; }
if [ -f "$GHFAKE/$sha.json" ]; then cat "$GHFAKE/$sha.json"; else echo '[]'; fi
SH
chmod +x "$T/gh"; export FONTATLAS_GH="$T/gh" GHFAKE="$T/fake"; mkdir -p "$GHFAKE"
R="$T/repo"; mkdir -p "$R"; cd "$R" || exit 2
git init -q; git config user.email t@t; git config user.name t
commit() { git add -A; git commit -qm "$1"; git rev-parse HEAD; }
mkdir -p src docs; echo 1 > src/a.rs; BASE="$(commit base)"
echo 2 > src/a.rs; CODE="$(commit code)"
echo x > docs/n.png.txt; mkdir -p tools; echo y > tools/README.md; DOCS="$(commit docs)"
echo 3 > src/a.rs; echo z > docs/z.md; MIXED="$(commit mixed)"
git mv src/a.rs docs/a.rs; MOVED="$(commit moved)"
ZERO=0000000000000000000000000000000000000000
URL=https://github.com/o/r.git
note() { git notes --ref=ci add -f -m "$2" "$1" >/dev/null 2>&1; }
green_note() { note "$1" "pass tree=x qa=1 mode=light"; }
runs() { echo "$2" > "$GHFAKE/$1.json"; }
OK='[{"status":"completed","conclusion":"success","createdAt":"2026-01-01T00:00:00Z"}]'
# push <sha đẩy> <ref đích> <sha trên remote> → mã thoát của hook; log ở $T/out
push() { printf 'refs/heads/x %s %s %s\n' "$1" "$2" "$3" | bash "$HOOK" origin "${PUSH_URL:-$URL}" > "$T/out" 2>&1; echo $?; }
MVP=refs/heads/dev/mvp

check "chưa có gì → chặn" "$(push $CODE $MVP $BASE)" 1
runs $CODE "$OK"
check "chỉ có GitHub xanh, thiếu note → chặn" "$(push $CODE $MVP $BASE)" 1
check "  báo thiếu (a)" "$(grep -c '(a)' "$T/out")" 1
green_note $CODE
check "note xanh + GitHub xanh → cho" "$(push $CODE $MVP $BASE)" 0
check "main không nhận note light" "$(push $CODE refs/heads/main $BASE)" 1
check "  báo cần --full" "$(grep -c -- '--full' "$T/out")" 1
note $CODE "pass tree=x qa=1"; check "main không nhận note không ghi mode" "$(push $CODE refs/heads/main $BASE)" 1
note $CODE "pass tree=x qa=1 mode=full"; check "main nhận note full + GitHub xanh" "$(push $CODE refs/heads/main $BASE)" 0
check "dev/mvp cũng nhận note full" "$(push $CODE $MVP $BASE)" 0
green_note $CODE
check "gh được hỏi đúng repo, workflow, SHA, sự kiện push" "$(tail -1 "$GHFAKE/args" | grep -c -- "--repo o/r --workflow ci.yml --commit $CODE --event push")" 1
PUSH_URL=git@github.com:o/r.git; check "URL kiểu ssh" "$(push $CODE $MVP $BASE)" 0
PUSH_URL=/tmp/elsewhere.git; check "remote không phải GitHub → chặn" "$(push $CODE $MVP $BASE)" 1; unset PUSH_URL
note $CODE "pass tree=x qa=0 mode=light"; check "note không có QA native → chặn" "$(push $CODE $MVP $BASE)" 1
note $CODE "fail tree=x qa=1 mode=light"; check "note đỏ → chặn" "$(push $CODE $MVP $BASE)" 1
note $CODE "pass tree=x qa=1"; check "note cũ không ghi mode vẫn được" "$(push $CODE $MVP $BASE)" 0
green_note $CODE
rm "$GHFAKE/$CODE.json"; check "không có lượt GitHub → chặn" "$(push $CODE $MVP $BASE)" 1
check "  báo thiếu (b) và cách làm" "$(grep -c 'int/' "$T/out")" 1
runs $CODE '[{"status":"in_progress","conclusion":"","createdAt":"2026-01-01T00:00:00Z"}]'; check "lượt đang chạy → chặn" "$(push $CODE $MVP $BASE)" 1
runs $CODE '[{"status":"completed","conclusion":"failure","createdAt":"2026-01-01T00:00:00Z"}]'; check "lượt đỏ → chặn" "$(push $CODE $MVP $BASE)" 1
runs $CODE '[{"status":"completed","conclusion":"failure","createdAt":"2026-01-02T00:00:00Z"},{"status":"completed","conclusion":"success","createdAt":"2026-01-01T00:00:00Z"}]'; check "lượt mới nhất đỏ (dù trước đó xanh) → chặn" "$(push $CODE $MVP $BASE)" 1
runs $CODE '[{"status":"completed","conclusion":"cancelled","createdAt":"2026-01-02T00:00:00Z"},{"status":"completed","conclusion":"success","createdAt":"2026-01-01T00:00:00Z"}]'; check "lượt bị huỷ không tính → cho" "$(push $CODE $MVP $BASE)" 0
runs $CODE "$OK"; touch "$GHFAKE/broken"; check "gh lỗi → chặn (đóng khi không chắc)" "$(push $CODE $MVP $BASE)" 1; rm "$GHFAKE/broken"

# chỉ docs/*.md: không cần GitHub
check "docs-only nhưng chưa có note → chặn" "$(push $DOCS $MVP $CODE)" 1
green_note $DOCS; : > "$GHFAKE/args"
check "docs/** + *.md, có note → cho" "$(push $DOCS $MVP $CODE)" 0
check "  không hỏi GitHub" "$(wc -l < "$GHFAKE/args" | tr -d ' ')" 0
check "đổi docs nhưng nhánh đích còn thiếu commit code → cần GitHub" "$(push $DOCS $MVP $BASE)" 1
check "nhánh đích mới (chưa có trên remote) → cần GitHub" "$(push $DOCS $MVP $ZERO)" 1
check "không biết commit của nhánh đích → cần GitHub" "$(push $DOCS $MVP 1111111111111111111111111111111111111111)" 1
green_note $MIXED; check "docs lẫn code → cần GitHub" "$(push $MIXED $MVP $DOCS)" 1
green_note $MOVED; check "dời file code vào docs/ → cần GitHub" "$(push $MOVED $MVP $MIXED)" 1

# docs được mã include/import thì không miễn
git checkout -q -f "$MOVED"; mkdir -p crates/c/tests docs/team UX/components UX/src-tauri
echo v1 > docs/team/fonts.sha256; echo v1 > docs/team/note.md; echo v1 > docs/team/raw.md; echo v1 > docs/team/man.md; mkdir -p other/docs/team; echo v1 > other/README.md; echo v1 > README.md
printf 'const A: &str = include_str!(\n    "../../../docs/team/fonts.sha256"\n);\nconst B: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../docs/team/man.md"));\n#![doc = include_str!("../../../other/README.md")]\n' > crates/c/tests/t.rs
printf "import raw from '../../docs/team/raw.md?raw';\n" > UX/components/a.ts
SETUP="$(commit setup)"
edit() { git checkout -q -f "$SETUP"; echo v2 > "$1"; local s; s="$(commit "edit $1")"; green_note "$s"; echo "$s"; }
S="$(edit docs/team/note.md)"; check "docs không ai include → miễn" "$(push $S $MVP $SETUP)" 0
S="$(edit README.md)"; check "README gốc không bị nhầm với README được include ở chỗ khác → miễn" "$(push $S $MVP $SETUP)" 0
S="$(edit docs/team/fonts.sha256)"; check "file include_str! (viết nhiều dòng) → cần GitHub" "$(push $S $MVP $SETUP)" 1
check "  nói rõ file nào" "$(grep -c 'docs/team/fonts.sha256 được mã include' "$T/out")" 1
S="$(edit docs/team/man.md)"; check "include_str!(concat!(env!(…))) → cần GitHub" "$(push $S $MVP $SETUP)" 1
S="$(edit other/README.md)"; check "*.md được include làm doc → cần GitHub" "$(push $S $MVP $SETUP)" 1
S="$(edit docs/team/raw.md)"; check "import ?raw trong UX → cần GitHub" "$(push $S $MVP $SETUP)" 1

# merge cùng cây với cha đã xanh: (a) được, (b) vẫn đòi đúng SHA
git checkout -q -b side "$BASE"; MERGE="$(git commit-tree "$CODE^{tree}" -p "$BASE" -p "$CODE" -m merge)"
check "merge vào main: cha chỉ có note light → chặn" "$(runs $MERGE "$OK"; push $MERGE refs/heads/main $BASE; rm "$GHFAKE/$MERGE.json")" 1
note $CODE "pass tree=x qa=1 mode=full"
check "merge cùng cây: thiếu lượt GitHub cho SHA merge → chặn" "$(push $MERGE refs/heads/main $BASE)" 1
runs $MERGE "$OK"; check "merge cùng cây: note của cha + GitHub trên SHA merge → cho" "$(push $MERGE refs/heads/main $BASE)" 0

rm "$GHFAKE/$CODE.json"
check "FONTATLAS_CI_SKIP=1 bỏ qua có cảnh báo" "$(FONTATLAS_CI_SKIP=1 push $CODE $MVP $BASE)" 0
check "  có chữ CẢNH BÁO" "$(grep -c 'CẢNH BÁO' "$T/out")" 1
check "nhánh int/** không bị cổng" "$(push $MIXED refs/heads/int/topic $ZERO)" 0
check "xoá dev/mvp không bị cổng" "$(push $ZERO $MVP $CODE)" 0
exit $fail
