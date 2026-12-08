#!/usr/bin/env bash
# Thử bộ kiểm an toàn danh mục (tools/gf-catalog/check_catalog.py) bằng catalogue của mock QA; không mạng.
#   bash tools/ci/test_gf_catalog_check.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
Q=tools/online-sources-qa; C=tools/gf-catalog/check_catalog.py; fail=0
source "$(dirname "$0")/lib_trash_guard.sh"; trash_guard_begin   # không file nào được vào Thùng rác thật
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT
python3 $Q/gf_mock.py build "$T/m" >/dev/null || exit 1
V1="$T/m/catalogue.v1.json.gz"; V2="$T/m/catalogue.v2.json.gz"
rc() { python3 $C "$@" >"$T/out" 2>&1; echo $?; }
# edit <ra> <biểu thức python trên d> : bản sao catalogue v1 đã sửa
edit() { python3 - "$V1" "$T/$1" "$2" <<'PY'
import gzip, json, sys
d = json.loads(gzip.decompress(open(sys.argv[1], "rb").read())); exec(sys.argv[3]); open(sys.argv[2], "wb").write(gzip.compress(json.dumps(d).encode()))
PY
}
check "v1 hợp lệ, chưa có bản cũ → 0" "$(rc $V1)" 0
check "v1 → v2 (thêm họ, đổi sha) → 0" "$(rc $V2 --previous $V1)" 0
check "  báo thêm 1 họ" "$(grep -c 'thêm 1' $T/out)" 1
check "cùng repoCommit → 3 (không cần đăng)" "$(rc $V1 --previous $V1)" 3
check "v2 → v1 (giảm 1/11 họ = 9%) → 1" "$(rc $V1 --previous $V2)" 1
check "  nêu lý do giảm" "$(grep -c 'số họ giảm' $T/out)" 1
check "--max-drop 0.2 cho phép" "$(rc $V1 --previous $V2 --max-drop 0.2)" 0
edit few.gz "d['families']=d['families'][:5]"; check "giảm một nửa → 1" "$(rc $T/few.gz --previous $V1)" 1
printf 'không phải gzip' > "$T/bad.gz"; check "không phải gzip → 1" "$(rc $T/bad.gz)" 1
python3 -c "import gzip;open('$T/j.gz','wb').write(gzip.compress(b'{xxx'))"; check "JSON hỏng → 1" "$(rc $T/j.gz)" 1
edit s2.gz "d['schemaVersion']=2"; check "schemaVersion lạ → 1" "$(rc $T/s2.gz)" 1
edit c.gz "d['repoCommit']='abc'"; check "repoCommit sai → 1" "$(rc $T/c.gz)" 1
edit e.gz "d['families']=[]"; check "không có họ → 1" "$(rc $T/e.gz)" 1
edit t.gz "d['families'][0]['files'][0]['path']='ofl/roboto/../../etc/passwd'"; check "path có .. → 1" "$(rc $T/t.gz)" 1
edit a.gz "d['families'][0]['files'][0]['path']='/etc/passwd'"; check "path tuyệt đối → 1" "$(rc $T/a.gz)" 1
edit o.gz "d['families'][0]['files'][0]['path']='ofl/other/x.ttf'"; check "path ngoài dir của họ → 1" "$(rc $T/o.gz)" 1
edit h.gz "d['families'][0]['files'][0]['sha256']='xyz'"; check "sha256 sai định dạng → 1" "$(rc $T/h.gz)" 1
edit z.gz "d['families'][0]['files'][0]['size']=0"; check "size 0 → 1" "$(rc $T/z.gz)" 1
edit d.gz "d['families'][1]['family']=d['families'][0]['family']"; check "tên họ trùng → 1" "$(rc $T/d.gz)" 1
edit dir.gz "d['families'][0]['dir']='evil/roboto'"; check "dir ngoài ofl|apache|ufl → 1" "$(rc $T/dir.gz)" 1
edit st.gz "d['families'][0]['styles'][0]['file']='ofl/roboto/none.ttf'"; check "style trỏ file không có → 1" "$(rc $T/st.gz)" 1
edit ns.gz "d['families'][0]['styles']=[]"; check "họ không có style → 1" "$(rc $T/ns.gz)" 1
check "catalogue cũ hỏng → bỏ qua so sánh, vẫn kiểm cái mới" "$(rc $V2 --previous $T/bad.gz)" 0
python3 - <<PY
import gzip, os
raw = gzip.compress(b'{"a":"' + b'x' * (70 * 1024 * 1024) + b'"}'); open("$T/big.gz", "wb").write(raw)
PY
check "JSON giải nén quá lớn → 1" "$(rc $T/big.gz)" 1
check "bản thu nhỏ của catalogue thật hợp lệ" "$(rc $Q/fixtures/gf-catalog.real-subset.json.gz)" 0
# Bước "Kiểm an toàn" của workflow gf-catalog.yml, chạy y như runner (bash -eo pipefail): đạt → publish=true; không đổi → publish=false; hỏng → thoát 1.
python3 - > "$T/step.sh" <<'PY'
s = open(".github/workflows/gf-catalog.yml").read()
i = s.index("      - name: Kiểm an toàn"); j = s.index("      - name: Đăng lên release")
blk = s[i:j]; run = blk[blk.index("run: |\n") + 7:]
print("\n".join(l[10:] if l.startswith("          ") else l for l in run.splitlines()))
PY
ln -s "$PWD/tools/gf-catalog" "$T/gfc"
wf() { # wf <mới> <cũ|-> → "<exit> <publish>"
  local W="$T/wf$RANDOM"; mkdir -p "$W/work/prev" "$W/tools"; ln -s "$T/gfc" "$W/tools/gf-catalog"; cp "$1" "$W/work/gf-catalog.json.gz"; [ "$2" != "-" ] && cp "$2" "$W/work/prev/gf-catalog.json.gz"; : > "$W/gho"
  ( cd "$W" && GITHUB_OUTPUT="$W/gho" GITHUB_STEP_SUMMARY="$W/sum" bash -eo pipefail "$T/step.sh" >/dev/null 2>&1; echo "$? $(cat "$W/gho")" ); }
check "workflow: lần đầu (chưa có bản cũ) → đăng" "$(wf $V1 -)" "0 publish=true"
check "workflow: có thay đổi → đăng" "$(wf $V2 $V1)" "0 publish=true"
check "workflow: không đổi → không đăng, job vẫn xanh" "$(wf $V1 $V1)" "0 publish=false"
check "workflow: giảm họ quá 2% → job đỏ, không đăng" "$(wf $V1 $V2)" "1 "
# Đăng sang repo phát hành bằng secret GF_RELEASES_TOKEN; thiếu secret phải đỏ ngay, nói rõ tên.
Y=.github/workflows/gf-catalog.yml
python3 - > "$T/secret.sh" <<'PY'
s = open(".github/workflows/gf-catalog.yml").read(); i = s.find("      - name: Kiểm secret")
if i < 0: print("exit 99")
else:
    blk = s[i:s.index("      - ", i + 10)]; run = blk[blk.index("run: |\n") + 7:]
    print("\n".join(l[10:] if l.startswith("          ") else l for l in run.splitlines()))
PY
check "thiếu secret → job đỏ" "$(GH_TOKEN= bash -eo pipefail "$T/secret.sh" > "$T/secret.out" 2>&1; echo $?)" 1
check "  nói rõ tên secret" "$(grep -c '::error::.*GF_RELEASES_TOKEN' "$T/secret.out")" 1
check "có secret → qua, không in giá trị" "$(GH_TOKEN=bi-mat bash -eo pipefail "$T/secret.sh" > "$T/secret.out" 2>&1; echo "$? $(grep -c bi-mat "$T/secret.out")")" "0 0"
check "bước gh dùng GF_RELEASES_TOKEN (3 bước)" "$(grep -c 'GH_TOKEN: ${{ secrets.GF_RELEASES_TOKEN }}' $Y)" 3
check "không còn dùng GITHUB_TOKEN để đăng" "$(grep -c 'secrets.GITHUB_TOKEN' $Y)" 0
check "job không còn quyền ghi repo nguồn" "$(grep -c 'contents: write' $Y)" 0
check "bản hiện tại lấy từ repo phát hành" "$(grep -c 'release download gf-catalog --repo "$GF_REPO"' $Y)" 1
trash_guard_end
exit $fail
