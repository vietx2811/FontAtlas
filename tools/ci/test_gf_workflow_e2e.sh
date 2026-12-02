#!/usr/bin/env bash
# Đối chiếu workflow gf-catalog.yml với bin gf-catalog THẬT (crate fontatlas-gfonts): chạy nguyên các bước "Checkout thưa", "Dựng catalogue",
# "Kiểm an toàn", "Đăng lên release" trích từ YAML (bash -eo pipefail như runner) trên một "google/fonts" giả (git, partial clone file://), gh giả.
# Cần bin: GF_CATALOG_BIN=<đường dẫn tới gf-catalog> (không đặt thì bỏ qua, thoát 0).
#   GF_CATALOG_BIN=…/gf-catalog bash tools/ci/test_gf_workflow_e2e.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
[ -n "${GF_CATALOG_BIN:-}" ] && [ -x "$GF_CATALOG_BIN" ] || { echo "skip: đặt GF_CATALOG_BIN để chạy"; exit 0; }
ROOT="$PWD"; fail=0
source "$(dirname "$0")/lib_trash_guard.sh"; trash_guard_begin   # không file nào được vào Thùng rác thật
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap '[ -n "${KEEP:-}" ] || rm -rf "${T:?}"' EXIT
[ -n "${KEEP:-}" ] && echo "KEEP: $T"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
# Cây google/fonts giả từ mock: v1 → v2 (đổi Fira, thêm Miltonian) → v2b (đổi 1 file Dancing Script) → v3 (v2b bỏ 2 họ: giảm ~18%)
python3 tools/online-sources-qa/gf_mock.py build "$T/m" --gf-catalog-bin "$GF_CATALOG_BIN" >/dev/null || { echo "FAIL build mock"; exit 1; }
U="$T/up"; mkdir "$U"; cd "$U"; git init -q -b main; git config user.email t@t; git config user.name t; git config uploadpack.allowFilter true; git config uploadpack.allowAnySHA1InWant true
put() { cp -R "$T/m/$1/ofl" "$U/"; git add -A; }
put repo-v1; git commit -qm v1; git branch b1
put repo-v2; git commit -qm v2; git branch b2
printf '\0\0\0\0' >> "ofl/dancingscript/DancingScript[wght].ttf"; git add -A; git commit -qm v2b; git branch b2b
git rm -q -r ofl/bebasneue ofl/oswald; git commit -qm v3; git branch b3
cd "$ROOT"
step() { python3 - "$1" <<'PY'
import sys
s = open(".github/workflows/gf-catalog.yml").read(); i = s.index("      - name: " + sys.argv[1]); j = s.find("      - name:", i + 10); blk = s[i:j if j > 0 else len(s)]
if "run: |\n" in blk:
    run = blk[blk.index("run: |\n") + 7:]; print("\n".join(l[10:] if l.startswith("          ") else l for l in run.splitlines()))
else:
    print(blk.split("run: ", 1)[1].strip())
PY
}
for n in "Checkout thưa" "Dựng catalogue" "Kiểm an toàn" "Đăng lên release"; do step "$n" > "$T/step-${n// /_}.sh"; done
cat > "$T/gh" <<'SH'
#!/usr/bin/env bash
echo "$*" >> "$GHLOG"
case "$1 $2" in
  "release view") [ -f "$GHSTATE/exists" ] || exit 1; [ "${3:-}" = gf-catalog ] && echo "{\"assets\":[{\"name\":\"gf-catalog.json.gz\",\"size\":$(wc -c < "$PUB" | tr -d ' ')}]}" ;;
  "release create") touch "$GHSTATE/exists" ;;
  "release upload") cp "$4" "$PUB" ;;
esac
exit 0
SH
chmod +x "$T/gh"; export FONTATLAS_GH="$T/gh" GHLOG="$T/gh.log" GHSTATE="$T/ghs" PUB="$T/published.json.gz"; mkdir "$GHSTATE"
N=0; [ -n "${KEEP:-}" ] && echo "KEEP: $T"
# runner <nhánh upstream> <có bản cũ: 1|0> [FORCE_FULL] → đặt R_MODE, R_BUILT, R_PUBLISHED, R_RC (mã thoát của job), R_DIR
runner() {
  N=$((N+1)); local W="$T/run$N"; mkdir -p "$W/work/prev" "$W/UX/src-tauri/target/release"; R_DIR="$W"
  ln -s "$ROOT/tools" "$W/tools"; ln -s "$GF_CATALOG_BIN" "$W/UX/src-tauri/target/release/gf-catalog"
  [ "$2" = 1 ] && cp "$PUB" "$W/work/prev/gf-catalog.json.gz"
  git clone -q --filter=blob:none --no-checkout --branch "$1" "file://$U" "$W/work/fonts" 2>/dev/null
  : > "$W/gho"; : > "$W/sum"; local env=(GITHUB_OUTPUT="$W/gho" GITHUB_STEP_SUMMARY="$W/sum"); [ -n "${3:-}" ] && env+=(FORCE_FULL=1)
  R_RC=0; R_PUBLISHED=0; R_BUILT=""
  ( cd "$W" && env "${env[@]}" bash -eo pipefail "$T/step-Checkout_thưa.sh" > "$W/prep.log" 2>&1 ) || { R_RC=$?; return; }
  R_MODE="$(grep '^mode=' "$W/gho" | cut -d= -f2)"; local head; head="$(grep '^head=' "$W/gho" | cut -d= -f2)"
  ( cd "$W" && env "${env[@]}" HEAD_SHA="$head" CAN_PREVIOUS="$(grep '^can_previous=' "$W/gho" | cut -d= -f2)" bash -eo pipefail "$T/step-Dựng_catalogue.sh" > "$W/build.log" 2>&1 ) || { R_RC=$?; return; }
  R_BUILT="$(grep '^built=' "$W/gho" | tail -1 | cut -d= -f2)"
  [ "$R_BUILT" = true ] || return
  ( cd "$W" && env "${env[@]}" bash -eo pipefail "$T/step-Kiểm_an_toàn.sh" > "$W/check.log" 2>&1 ) || { R_RC=$?; return; }
  grep -q '^publish=true' "$W/gho" || return
  ( cd "$W" && env "${env[@]}" bash -eo pipefail "$T/step-Đăng_lên_release.sh" > "$W/pub.log" 2>&1 ) || { R_RC=$?; return; }
  R_PUBLISHED=1
}
fams() { python3 -c "
import gzip,json,sys
c=json.loads(gzip.decompress(open(sys.argv[1],'rb').read()))
def clean(f):
    for x in f['files']+([f['licenseFile']] if f.get('licenseFile') else []): x.pop('blob_id',None); x.pop('blobId',None)
    return f
print(json.dumps({f['family']:clean(f) for f in c['families']},sort_keys=True))" "$1"; }
blobs_all() { python3 -c "
import gzip,json,sys
c=json.loads(gzip.decompress(open(sys.argv[1],'rb').read()))
e=[x for f in c['families'] for x in f['files']+([f['licenseFile']] if f.get('licenseFile') else [])]
print(all(x.get('blob_id') or x.get('blobId') for x in e))" "$1"; }

runner b1 0
check "ngày 1 (chưa có bản cũ): full, dựng, đăng" "$R_MODE built=$R_BUILT pub=$R_PUBLISHED rc=$R_RC" "full built=true pub=1 rc=0"
check "  release không Latest (tạo với --latest=false)" "$(grep -c -- 'release create gf-catalog.*--latest=false' "$GHLOG")" 1
check "  catalogue đăng có 10 họ" "$(python3 -c "import gzip,json;print(len(json.loads(gzip.decompress(open('$PUB','rb').read()))['families']))")" 10

runner b1 1
check "cùng commit: bin thoát 3 → không đăng, job xanh" "built=$R_BUILT pub=$R_PUBLISHED rc=$R_RC" "built=false pub=0 rc=0"
check "  bin không ghi file ra" "$([ -e "$R_DIR/work/gf-catalog.json.gz" ] && echo có || echo không)" không
check "  tóm tắt ghi 'không đổi'" "$(grep -c 'không đổi' "$R_DIR/sum")" 1

runner b2 1
check "commit mới (đổi Fira + thêm Miltonian): dựng và đăng" "built=$R_BUILT pub=$R_PUBLISHED rc=$R_RC" "built=true pub=1 rc=0"
check "  sau lần chạy có --previous, catalogue đăng có blob id cho mọi file (để lần sau tăng dần)" "$(blobs_all "$PUB")" True
cp "$PUB" "$T/pub-b2.gz"

runner b2b 1
check "commit kế (đổi 1 file): TĂNG DẦN, dựng và đăng" "$R_MODE built=$R_BUILT pub=$R_PUBLISHED rc=$R_RC" "incremental built=true pub=1 rc=0"
check "  chỉ 1 họ đổi bị tải font" "$(grep '^changed=' "$R_DIR/gho")" "changed=1"
check "  font của họ không đổi KHÔNG được tải về (Roboto)" "$(ls "$R_DIR/work/fonts/ofl/roboto/" | grep -c ttf)" 0
check "  giấy phép của họ không đổi có mặt" "$(ls "$R_DIR/work/fonts/ofl/roboto/" | grep -c OFL)" 1
check "  bin tái dùng file cũ, chỉ băm file đổi (hashed ≤ 2, reused ≥ 10)" "$(grep -o 'reused [0-9]* / hashed [0-9]*' "$R_DIR/build.log" | awk '{print ($2>=10 && $5<=2) ? "ok" : "sai:"$0}')" ok
cp "$R_DIR/work/gf-catalog.json.gz" "$T/inc-b2b.gz"; cp "$PUB" "$T/pub-b2b.gz"

runner b2b 0 full
check "cùng commit nhưng dựng đủ (force_full)" "$R_MODE built=$R_BUILT pub=$R_PUBLISHED rc=$R_RC" "full built=true pub=1 rc=0"
check "KẾT QUẢ TĂNG DẦN GIỐNG HỆT DỰNG ĐỦ (theo họ, bỏ blob id)" "$([ "$(fams "$T/inc-b2b.gz")" = "$(fams "$R_DIR/work/gf-catalog.json.gz")" ] && echo same)" same
cp "$T/pub-b2b.gz" "$PUB"

runner b3 1
check "bỏ 2/11 họ: bin thoát 2 → job ĐỎ, không đăng" "built=$R_BUILT pub=$R_PUBLISHED rc=$([ "$R_RC" -ne 0 ] && echo nonzero)" "built= pub=0 rc=nonzero"
check "  bin không ghi file ra" "$([ -e "$R_DIR/work/gf-catalog.json.gz" ] && echo có || echo không)" không
check "  thông báo lỗi nêu kiểm an toàn" "$(grep -q 'không đạt kiểm an toàn' "$R_DIR/build.log" && echo có)" có
check "  asset trên release giữ nguyên bản trước" "$(cmp -s "$PUB" "$T/pub-b2b.gz" && echo same)" same
trash_guard_end
exit $fail
