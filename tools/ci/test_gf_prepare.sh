#!/usr/bin/env bash
# Thử tools/gf-catalog/prepare_checkout.sh trên một "google/fonts" giả cục bộ (file://, partial clone): full / incremental / commit cũ không có / dir lạ.
#   bash tools/ci/test_gf_prepare.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
P="$PWD/tools/gf-catalog/prepare_checkout.sh"; fail=0
source "$(dirname "$0")/lib_trash_guard.sh"; trash_guard_begin   # không file nào được vào Thùng rác thật
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
U="$T/upstream"; mkdir -p "$U" && cd "$U" && git init -q -b main && git config user.email t@t && git config user.name t && git config uploadpack.allowFilter true && git config uploadpack.allowAnySHA1InWant true
fam() { mkdir -p "$1/$2"; printf 'name: "%s"\n' "$2" > "$1/$2/METADATA.pb"; printf 'font-%s-%s' "$2" "$3" > "$1/$2/$2-Regular.ttf"; echo lic > "$1/$2/OFL.txt"; echo img > "$1/$2/specimen.png"; }
fam ofl alpha 1; fam ofl beta 1; mkdir -p ofl/calsans; echo 'name: "calsans"' > ofl/calsans/METADATA.pb; echo lic > ofl/calsans/OFL.txt; printf fv > 'ofl/calsans/CalSans[GEOM,SHRP,opsz,wght].ttf'; printf fi > 'ofl/calsans/CalSans-Italic[GEOM,SHRP,opsz,wght].ttf'; fam apache gamma 1; git add -A; git commit -qm c1; C1="$(git rev-parse HEAD)"
fam ofl beta 2; git add -A; git commit -qm c2; C2="$(git rev-parse HEAD)"
mkdir -p ofl/delta; fam ofl delta 1; git rm -q -r ofl/alpha; git add -A; git commit -qm c3; C3="$(git rev-parse HEAD)"
cd "$T"
clone() { git clone -q --filter=blob:none --no-checkout "file://$U" "$1" 2>/dev/null; }
mk_prev() { python3 -c "import gzip,json;open('$2','wb').write(gzip.compress(json.dumps({'schemaVersion':1,'repoCommit':'$1','families':[{'files':[{'path':'ofl/x/a.ttf','sha256':'0'*64,'size':1,'blob_id':'abc'}]}]}).encode()))"; }
mk_prev_noblob() { python3 -c "import gzip,json;open('$2','wb').write(gzip.compress(json.dumps({'schemaVersion':1,'repoCommit':'$1','families':[{'files':[{'path':'ofl/x/a.ttf','sha256':'0'*64,'size':1}]}]}).encode()))"; }
vals() { git -C "$1" ls-files -s >/dev/null; (cd "$1" && find . -path ./.git -prune -o -type f -print | sort | tr '\n' ' '); }

clone full; out="$(bash "$P" full)"
check "full: mode=full" "$(grep '^mode=' <<<"$out")" "mode=full"
check "full: có METADATA + font + giấy phép của mọi họ" "$(cd full && ls ofl/beta ofl/delta apache/gamma | grep -c -E 'METADATA.pb|Regular.ttf|OFL.txt')" 9
check "full: tên font nhiều trục [GEOM,SHRP,opsz,wght] vẫn được lấy (không bị coi là glob)" "$(ls full/ofl/calsans | grep -c '^CalSans.*opsz,wght\].ttf$')" 2
check "full: không tải ảnh specimen" "$(find full -name specimen.png | wc -l | tr -d ' ')" 0
check "full: họ đã xoá (alpha) không còn" "$([ -e full/ofl/alpha ] && echo có || echo không)" không

mk_prev $C1 prev1.gz; clone inc1; out="$(bash "$P" inc1 prev1.gz)"
check "incremental: mode=incremental" "$(grep '^mode=' <<<"$out")" "mode=incremental"
check "incremental: số họ đổi (beta, delta, alpha bị xoá, không tính) = 2" "$(grep '^changed=' <<<"$out")" "changed=2"
check "incremental: METADATA của mọi họ hiện có" "$(ls inc1/ofl/*/METADATA.pb inc1/apache/*/METADATA.pb | wc -l | tr -d ' ')" 4
check "incremental: font của họ đổi có" "$([ -f inc1/ofl/beta/beta-Regular.ttf ] && [ -f inc1/ofl/delta/delta-Regular.ttf ] && echo yes)" yes
check "incremental: giấy phép của họ không đổi (gamma) vẫn có (bin cần để giữ licenseFile)" "$([ -f inc1/apache/gamma/OFL.txt ] || [ -f inc1/apache/gamma/LICENSE.txt ] && echo có || echo không)" có
check "incremental: font của họ KHÔNG đổi (gamma) không bị tải" "$([ -e inc1/apache/gamma/gamma-Regular.ttf ] && echo có || echo không)" không
check "incremental: nội dung font mới nhất" "$(cat inc1/ofl/beta/beta-Regular.ttf)" "font-beta-2"

mk_prev $C3 prev3.gz; clone inc3; out="$(bash "$P" inc3 prev3.gz)"
check "không có gì đổi: incremental, changed=0, vẫn đủ METADATA" "$(grep -c -E '^mode=incremental|^changed=0' <<<"$out") $(ls inc3/ofl/*/METADATA.pb inc3/apache/*/METADATA.pb | wc -l | tr -d ' ')" "2 4"
check "không có gì đổi: không tải font nào" "$(find inc3 -name '*.ttf' -not -path '*/.git/*' | wc -l | tr -d ' ')" 0

mk_prev 1111111111111111111111111111111111111111 prevx.gz; clone incx; out="$(bash "$P" incx prevx.gz)"
check "commit cũ không có trong clone → quay về full" "$(grep '^mode=' <<<"$out")" "mode=full"
printf 'x' > bad.gz; clone incb; out="$(bash "$P" incb bad.gz)"; check "catalogue cũ hỏng → full" "$(grep '^mode=' <<<"$out")" "mode=full"
clone incn; out="$(bash "$P" incn /nonexistent.gz)"; check "không có catalogue cũ → full" "$(grep '^mode=' <<<"$out")" "mode=full"

mk_prev_noblob $C1 prevnb.gz; clone incnb; out="$(bash "$P" incnb prevnb.gz)"; check "catalogue cũ không có blob id (dựng lần đầu) → full" "$(grep '^mode=' <<<"$out")" "mode=full"

# dir lạ giữa hai commit → full (không đoán)
cd "$U"; mkdir -p 'ofl/we ird'; echo 'name: "w"' > 'ofl/we ird/METADATA.pb'; git add -A; git commit -qm c4; cd "$T"
clone inc4; out="$(bash "$P" inc4 prev3.gz)"; check "thư mục tên lạ đổi → full" "$(grep '^mode=' <<<"$out")" "mode=full"
GITHUB_OUTPUT="$T/gho" bash "$P" inc4 prev3.gz >/dev/null; check "ghi GITHUB_OUTPUT" "$(grep -c -E '^(mode|changed|head)=' "$T/gho")" 3
trash_guard_end
exit $fail
