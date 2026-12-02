#!/usr/bin/env bash
# Thử mock catalogue + mock file server cho QA Online Sources (tools/online-sources-qa): nội dung, các chế độ lỗi, log, bộ kiểm thư mục tải.
# Chỉ nghe 127.0.0.1, chỉ fixture trong repo; không gọi mạng thật.
#   bash tools/ci/test_online_sources_mock.sh            (GF_CATALOG_BIN=<bin gf-catalog> để so catalogue với bản do crate fontatlas-gfonts sinh)
set -uo pipefail
cd "$(dirname "$0")/../.."
Q=tools/online-sources-qa; fail=0
source "$(dirname "$0")/lib_trash_guard.sh"; trash_guard_begin   # không file nào được vào Thùng rác thật
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; SPID=""
trap '[ -n "$SPID" ] && kill "$SPID" 2>/dev/null; rm -rf "${T:?}"' EXIT
python3 $Q/gf_mock.py build "$T/m" >/dev/null || { echo "FAIL build"; exit 1; }
python3 $Q/gf_mock.py serve "$T/m" --portfile "$T/port.json" > "$T/srv.out" 2>&1 & SPID=$!
for _ in $(seq 1 50); do [ -s "$T/port.json" ] && break; sleep 0.1; done
PORT="$(python3 -c "import json;print(json.load(open('$T/port.json'))['port'])")"; B="http://127.0.0.1:$PORT"
ctl() { curl -s -X POST -d "$1" "$B/__ctl" >/dev/null; }
reset() { curl -s -X POST "$B/__reset" >/dev/null; }
cat_json() { curl -s "$B/release/gf-catalog.json.gz" | gunzip; }
jq_() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)"; }

check "chỉ nghe loopback" "$(lsof -nP -a -p $SPID -iTCP -sTCP:LISTEN 2>/dev/null | grep -c "127.0.0.1:$PORT")" 1
check "catalogue v1: 10 họ, tên đã đổi (FAGF)" "$(cat_json | jq_ "len(d['families']), d['families'][0]['family']")" "10 Roboto FAGF"
check "catalogue có trường theo đặc tả" "$(cat_json | jq_ "all(k in d['families'][0] for k in ('family','dir','category','designers','license','dateAdded','axes','subsets','vietnamese','styles','files','licenseFile')) and d['schemaVersion']==1 and set(d['families'][0]['styles'][0])=={'style','weight','postScriptName','fullName','file'} and set(d['families'][0]['files'][0])=={'path','sha256','size'}")" True
check "có họ hỗ trợ tiếng Việt và họ không" "$(cat_json | jq_ "sorted({'vietnamese' in f['subsets'] for f in d['families']})")" "[False, True]"
# mọi file trong catalogue tải được và khớp sha256
bad=0; while IFS=$'\t' read -r path sha; do
  got="$(curl -s --globoff "$B/raw/$(cat_json | jq_ "d['repoCommit']")/$(python3 -c "import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))" "$path")" | shasum -a 256 | cut -d' ' -f1)"; [ "$got" = "$sha" ] || { bad=$((bad+1)); echo "  lệch: $path"; }
done < <(cat_json | python3 -c "import sys,json;[print(x['path']+'\t'+x['sha256']) for f in json.load(sys.stdin)['families'] for x in f['files']+[f['licenseFile']]]")
check "mọi file v1 khớp sha256 của catalogue" "$bad" 0
check "giấy phép phục vụ được" "$(curl -s -o /dev/null -w '%{http_code}' "$B/raw/$(cat_json | jq_ "d['repoCommit']")/ofl/roboto/OFL.txt")" 200
check "file không có → 404" "$(curl -s -o /dev/null -w '%{http_code}' "$B/raw/xx/none.ttf")" 404
check "chặn .. trong đường dẫn" "$(curl -s --path-as-is -o /dev/null -w '%{http_code}' "$B/raw/../../etc/passwd")" 400

# v2: một họ đổi sha (Fira), thêm một họ (Miltonian), phần còn lại giữ nguyên
cat_json > "$T/v1.json"; ctl '{"catalogue":"v2"}'; cat_json > "$T/v2.json"
check "v2 có 11 họ" "$(jq_ "len(d['families'])" < "$T/v2.json")" 11
check "v2 chỉ đổi sha của đúng một họ" "$(python3 - "$T/v1.json" "$T/v2.json" <<'PY'
import json,sys
a={f['family']:f for f in json.load(open(sys.argv[1]))['families']}; b={f['family']:f for f in json.load(open(sys.argv[2]))['families']}
print(sorted(k for k in a if a[k]['files']!=b[k]['files']), sorted(set(b)-set(a)))
PY
)" "['Fira Sans FAGF'] ['Miltonian FAGF']"
c2="$(jq_ "d['repoCommit']" < "$T/v2.json")"; sha2="$(jq_ "[x['sha256'] for f in d['families'] if f['dir']=='ofl/firasans' for x in f['files']][0]" < "$T/v2.json")"
check "path có [ ] , (font biến thiên) tải được qua %5B…%5D" "$(curl -s -o /dev/null -w '%{http_code}' --globoff "$B/raw/$(jq_ "d['repoCommit']" < "$T/v1.json")/ofl/oswald/Oswald%5Bwght%5D.ttf")" 200
check "file v2 của Fira tải được và khớp sha mới" "$(curl -s "$B/raw/$c2/ofl/firasans/FiraSans-Regular.ttf" | shasum -a 256 | cut -d' ' -f1)" "$sha2"
check "đổi byte vẫn là sfnt hợp lệ (đầu file)" "$(curl -s "$B/raw/$c2/ofl/firasans/FiraSans-Regular.ttf" | head -c 4 | xxd -p)" "00010000"
reset

# lỗi: sha sai (cùng độ dài), 503, cắt ngang, offline, trễ
c1="$(cat_json | jq_ "d['repoCommit']")"; ctl '{"corrupt":["Roboto-Regular.ttf"]}'
good="$(jq_ "[x['sha256'] for f in d['families'] if f['dir']=='ofl/roboto' for x in f['files'] if x['path'].endswith('/Roboto-Regular.ttf')][0]" < "$T/v1.json")"
got="$(curl -s "$B/raw/$c1/ofl/roboto/Roboto-Regular.ttf" | shasum -a 256 | cut -d' ' -f1)"
check "corrupt: sha256 khác" "$([ "$got" != "$good" ] && echo diff)" diff
check "corrupt: họ khác không bị ảnh hưởng" "$(curl -s --globoff "$B/raw/$c1/ofl/oswald/Oswald%5Bwght%5D.ttf" | shasum -a 256 | cut -d' ' -f1)" "$(jq_ "[x['sha256'] for f in d['families'] if f['dir']=='ofl/oswald' for x in f['files']][0]" < "$T/v1.json")"
reset; ctl '{"status":{"Roboto-Regular":503}}'; check "status 503 theo đường dẫn" "$(curl -s -o /dev/null -w '%{http_code}' "$B/raw/$c1/ofl/roboto/Roboto-Regular.ttf")" 503
reset; ctl '{"redirect":{"Roboto-Regular.ttf":"http://192.0.2.1:9/evil.ttf"}}'
check "redirect: 302 kèm Location do test đặt" "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "$B/raw/$c1/ofl/roboto/Roboto-Regular.ttf")" "302 http://192.0.2.1:9/evil.ttf"
check "redirect: họ khác không bị ảnh hưởng" "$(curl -s -o /dev/null -w '%{http_code}' --globoff "$B/raw/$c1/ofl/oswald/Oswald%5Bwght%5D.ttf")" 200
check "redirect: log ghi 302" "$(curl -s "$B/__log" | jq_ "[x['status'] for x in d if 'Roboto-Regular' in x['path']][0]")" 302
reset; ctl '{"truncate":["Roboto-Regular.ttf"]}'; curl -s -o /dev/null "$B/raw/$c1/ofl/roboto/Roboto-Regular.ttf"; check "truncate: curl báo thiếu dữ liệu (mã 18)" "$?" 18
reset; ctl '{"offline":true}'; curl -s -o /dev/null --max-time 5 "$B/release/gf-catalog.json.gz"; rc=$?
check "offline: không có phản hồi (kết nối đóng)" "$([ $rc -ne 0 ] && echo fail)" fail
check "offline: điều khiển vẫn dùng được" "$(curl -s "$B/__state" | jq_ "d['offline']")" True
reset; ctl '{"delay_ms":400}'; s=$(python3 -c "import time;print(time.time())"); curl -s -o /dev/null "$B/release/gf-catalog.json.gz"; e=$(python3 -c "import time;print(time.time())")
check "delay_ms làm chậm phản hồi" "$(python3 -c "print($e-$s>=0.4)")" True

# log + số yêu cầu raw đồng thời (đặc tả: xem trước tối đa 4 cái một lúc)
reset; ctl '{"delay_ms":300}'
for i in 1 2 3 4 5 6; do curl -s -o /dev/null --globoff "$B/raw/$c1/ofl/oswald/Oswald%5Bwght%5D.ttf" & done; wait $(jobs -p | grep -v "^$SPID$") 2>/dev/null
check "đo được số yêu cầu raw đồng thời tối đa" "$(curl -s "$B/__state" | jq_ "d['max_inflight_raw']")" 6
check "log ghi đủ yêu cầu" "$(curl -s "$B/__log" | jq_ "len([x for x in d if x['path'].endswith('Oswald[wght].ttf') and x['status']==200])")" 6
curl -s "$B/__log?clear=1" >/dev/null; check "xoá log" "$(curl -s "$B/__log" | jq_ "len(d)")" 0
check "khoá điều khiển lạ bị từ chối" "$(curl -s -o /dev/null -w '%{http_code}' -X POST -d '{"xyz":1}' "$B/__ctl")" 400
reset

# Khi có bin gf-catalog của crate fontatlas-gfonts (GF_CATALOG_BIN=<đường dẫn>): catalogue do bin đó sinh phải GIỐNG HỆT bản mock tự sinh.
if [ -n "${GF_CATALOG_BIN:-}" ] && [ -x "$GF_CATALOG_BIN" ]; then
  python3 $Q/gf_mock.py build "$T/g" --gf-catalog-bin "$GF_CATALOG_BIN" >/dev/null 2>&1
  check "bin gf-catalog (02) sinh đúng catalogue của mock (v1 và v2)" "$(python3 - "$T/g" <<'PY'
import gzip, json, sys
ok = True
for v in (1, 2):
    L = lambda p: json.loads(gzip.decompress(open(p, "rb").read()))
    a, b = L("%s/catalogue.v%d.json.gz" % (sys.argv[1], v)), L("%s/catalogue.v%d.json.gz.py" % (sys.argv[1], v))
    def clean(c):   # bin ghi thêm blob_id cho mọi file (từ f4d76395); mock tự sinh không có
        for f in c["families"]:
            for x in f["files"] + ([f["licenseFile"]] if f.get("licenseFile") else []): x.pop("blob_id", None); x.pop("blobId", None)
        return {f["family"]: f for f in c["families"]}
    ok &= a["repoCommit"] == b["repoCommit"] and clean(a) == clean(b)
print(ok)
PY
)" True
else echo "skip bin gf-catalog (đặt GF_CATALOG_BIN để so với bản của 02)"; fi

# check_managed.py
M="$T/managed"; mkdir -p "$M"
mkfam() { # mkfam <slug> <thư mục> : chép file + giấy phép + provenance từ raw của v1
  local slug="$1" dir="$2" fam; fam="$(cat_json | jq_ "[f['family'] for f in d['families'] if f['dir']=='ofl/$slug'][0]")"
  mkdir -p "$dir/$fam"; python3 - "$T/m" "$slug" "$dir/$fam" "$T/v1.json" <<'PY'
import json,sys,shutil,os,hashlib
root,slug,dst,catp=sys.argv[1:]; c=json.load(open(catp)); f=[x for x in c['families'] if x['dir']=='ofl/'+slug][0]; files=[]
for x in f['files']:
    shutil.copy(os.path.join(root,'raw',c['repoCommit'],x['path']), dst); files.append({"name":os.path.basename(x['path']),"url":"mock","sha256":x['sha256'],"size":x['size'],"version":None})
shutil.copy(os.path.join(root,'raw',c['repoCommit'],f['licenseFile']['path']), os.path.join(dst,'OFL.txt'))
files.append({"name":os.path.basename(f['licenseFile']['path']),"url":"mock","sha256":f['licenseFile']['sha256'],"size":f['licenseFile']['size'],"version":None})
json.dump({"schemaVersion":1,"family":f['family'],"repoCommit":c['repoCommit'],"dir":f['dir'],"license":"OFL","downloadedAt":1796201148,"files":files}, open(os.path.join(dst,'provenance.json'),'w'))
PY
}
gz1="$T/m/catalogue.v1.json.gz"
mkfam roboto "$M"; mkfam oswald "$M"
check "managed sạch → 0" "$(python3 $Q/check_managed.py "$M" "$gz1" --expect "Roboto FAGF,Oswald FAGF" >/dev/null; echo $?)" 0
check "thiếu họ mong đợi → 1" "$(python3 $Q/check_managed.py "$M" "$gz1" --expect "Roboto FAGF,Oswald FAGF,Fira Sans FAGF" | grep -c 'thiếu họ')" 1
check "thừa họ → 1" "$(python3 $Q/check_managed.py "$M" "$gz1" --expect "Roboto FAGF" | grep -c 'thừa họ')" 1
printf 'x' >> "$M/Oswald FAGF/Oswald[wght].ttf"; out="$(python3 $Q/check_managed.py "$M" "$gz1")"
check "sha lệch bị bắt (catalogue và provenance)" "$(grep -c 'sha256' <<<"$out")" 2
mkfam oswald "$T/fresh" >/dev/null; rm -r "$M/Oswald FAGF"; cp -R "$T/fresh/Oswald FAGF" "$M/"
touch "$M/Roboto FAGF/x.ttf.part"; check "file .part bị bắt" "$(python3 $Q/check_managed.py "$M" "$gz1" | grep -c 'file dở')" 1; rm "$M/Roboto FAGF/x.ttf.part"
rm "$M/Roboto FAGF/OFL.txt"; check "thiếu giấy phép bị bắt" "$(python3 $Q/check_managed.py "$M" "$gz1" | grep -c 'thiếu giấy phép')" 1
rm "$M/Roboto FAGF/provenance.json"; check "thiếu provenance bị bắt" "$(python3 $Q/check_managed.py "$M" "$gz1" | grep -c 'provenance')" 1
mkdir -p "$T/empty"; check "thư mục trống bị coi là vấn đề (trừ --empty-ok)" "$(python3 $Q/check_managed.py "$T/empty" "$gz1" >/dev/null; echo $?)" 1
check "--empty-ok" "$(python3 $Q/check_managed.py "$T/empty" "$gz1" --empty-ok >/dev/null; echo $?)" 0
check "catalogue v2 + file v1 của Fira → lệch (cập nhật chưa chạy)" "$(mkfam firasans "$T/old" >/dev/null; python3 $Q/check_managed.py "$T/old" "$T/m/catalogue.v2.json.gz" | grep -c 'sha256 khác catalogue')" 1

# check_no_remote.sh: phân tích đầu ra lsof
printf 'COMMAND PID USER FD TYPE NAME\napp 1 u 5u IPv4 TCP 127.0.0.1:51000->127.0.0.1:%s (ESTABLISHED)\n' "$PORT" > "$T/l1"
check "chỉ loopback → 0" "$(bash $Q/check_no_remote.sh --lsof-file "$T/l1" >/dev/null; echo $?)" 0
printf 'app 1 u 6u IPv4 TCP 10.0.0.5:51001->140.82.112.3:443 (ESTABLISHED)\n' >> "$T/l1"
check "kết nối ra ngoài → 1" "$(bash $Q/check_no_remote.sh --lsof-file "$T/l1" >/dev/null; echo $?)" 1
trash_guard_end
exit $fail
