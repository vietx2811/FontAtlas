#!/usr/bin/env bash
# Tự kiểm bộ công cụ QA Library (tools/library-qa): fixtures, check_library.py (I1–I6 bắt đúng lỗi, không báo oan), ảnh đĩa nhỏ (chỉ khi --disk, macOS).
# Không chạy app, không mạng, thư mục tạm riêng, không đụng ~/.Trash (chốt lib_trash_guard).
#   bash tools/ci/test_library_qa.sh [--disk]
set -uo pipefail
cd "$(dirname "$0")/../.."
Q=tools/library-qa; fail=0
source tools/ci/lib_trash_guard.sh; trash_guard_begin
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'bash $Q/disk_image.sh detach "$T" >/dev/null 2>&1 || true; rm -rf "${T:?}"' EXIT
F="$T/f"; python3 $Q/fixtures.py make "$F" --bulk 5 >/dev/null || { echo "FAIL fixtures make"; exit 1; }
check "make từ chối thư mục không trống" "$(python3 $Q/fixtures.py make "$F" >/dev/null 2>&1; echo $?)" 1
check "adobe fixture đúng đường dẫn 4 thành phần" "$(ls "$F"/adobe/Adobe/CoreSync/plugins/livetype/.r | wc -l | tr -d ' ')" 3
check "twin: cùng PostScript nhưng nội dung khác" "$(python3 - "$F" <<'PY'
import json,sys; m=json.load(open(sys.argv[1]+"/manifest.json")); s=m["sha256"]
a=m["watched-a"][0]; t=[x for x in m["watched-b"] if x.startswith("watched-b/twin-")][0]; print("diff" if s[a]!=s[t] else "same")
PY
)" diff
# ảnh chụp watched
python3 $Q/fixtures.py snap "$F/watched-a" "$T/snap.json"
python3 $Q/fixtures.py diff "$F/watched-a" "$T/snap.json" >/dev/null; check "diff: không đổi → 0" "$?" 0
echo x >> "$F/watched-a/$(ls "$F/watched-a" | head -1)"; python3 $Q/fixtures.py diff "$F/watched-a" "$T/snap.json" >/dev/null; check "diff: sửa file → 1" "$?" 1
python3 $Q/fixtures.py make "$T/g" --bulk 1 >/dev/null; python3 $Q/fixtures.py snap "$T/g/watched-a" "$T/snap2.json"
rm "$T/g/watched-a/$(ls "$T/g/watched-a" | head -1)"; check "diff: mất file → 1" "$(python3 $Q/fixtures.py diff "$T/g/watched-a" "$T/snap2.json" >/dev/null; echo $?)" 1
check "blake3: vectơ rỗng" "$(python3 -c "import sys;sys.path.insert(0,'$Q');import b3;print(b3.blake3(b'').hex())")" af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262
check "blake3: vectơ 'abc'" "$(python3 -c "import sys;sys.path.insert(0,'$Q');import b3;print(b3.blake3(b'abc').hex())")" 6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85
# DB + Library giả: schema rút gọn đúng cột file_locations/files của index DB
L="$T/Library"; DB="$T/index.db"
python3 - "$F" "$L" "$DB" <<'PY'
import os, shutil, sqlite3, sys
sys.path.insert(0, 'tools/library-qa'); import b3
F, L, DB = sys.argv[1:4]; os.makedirs(L)
c = sqlite3.connect(DB)
c.executescript("CREATE TABLE files(file_id INTEGER PRIMARY KEY, hash BLOB NOT NULL UNIQUE, size INTEGER NOT NULL);"
                "CREATE TABLE file_locations(location_id INTEGER PRIMARY KEY, file_id INTEGER NOT NULL, source_id INTEGER NOT NULL, path TEXT NOT NULL UNIQUE, size INTEGER, missing INTEGER NOT NULL DEFAULT 0);")
for i, n in enumerate(sorted(os.listdir(F + "/loose"))):
    fam = "Fam%d" % i; os.makedirs("%s/%s" % (L, fam)); d = "%s/%s/%s" % (L, fam, n); shutil.copy("%s/loose/%s" % (F, n), d)
    h = b3.blake3(open(d, "rb").read())
    c.execute("INSERT INTO files VALUES(?,?,?)", (i + 1, h, os.path.getsize(d))); c.execute("INSERT INTO file_locations VALUES(?,?,?,?,?,0)", (i + 1, i + 1, 9, d, os.path.getsize(d)))
c.commit()
PY
open() { python3 $Q/check_library.py --library "$L" --db "$DB" "$@"; }
out="$(open --expect-families Fam0,Fam1,Fam2,Fam3)"; check "Library sạch → 0" "$?" 0
echo '{}' > "$L/Fam0/provenance.json"; echo x > "$L/Fam0/OFL.txt"; out="$(open)"; check "provenance + giấy phép không bị tính là font" "$?" 0
touch "$L/Fam1/a.ttf.part"; out="$(open)"; rc=$?; check "I2 file dở → 1" "$rc" 1; check "  nêu I2" "$(grep -c '^I2' <<<"$out")" 1; rm "$L/Fam1/a.ttf.part"
cp "$F/bulk/$(ls "$F/bulk" | head -1)" "$L/ngoai-db.ttf"; out="$(open)"; check "I6 file thẳng trong Library → 1" "$(grep -c '^I6' <<<"$out")" 1; rm "$L/ngoai-db.ttf"
mkdir -p "$L/Fam2/lồng"; cp "$F/bulk/$(ls "$F/bulk" | head -1)" "$L/Fam2/lồng/x.ttf"; out="$(open)"; check "I6 lồng sâu hơn" "$(grep -c '^I6' <<<"$out" | tr -d ' ')" 2; rm -r "$L/Fam2/lồng"
cp "$F/bulk/$(ls "$F/bulk" | head -1)" "$L/Fam3/them.ttf"; out="$(open)"; check "I1 file không có dòng DB" "$(grep -c '^I1 0 dòng' <<<"$out")" 1; rm "$L/Fam3/them.ttf"
f0="$(ls "$L"/Fam0/*.ttf | head -1)"; cp "$f0" "$T/bak"; echo y >> "$f0"; out="$(open)"; check "I1 hash khác nội dung" "$(grep -c 'hash trong DB khác' <<<"$out")" 1; cp "$T/bak" "$f0"
mv "$f0" "$T/moved"; out="$(open)"; check "I1 DB nói có mà file mất" "$(grep -c 'file không tồn tại' <<<"$out")" 1; mv "$T/moved" "$f0"
open >/dev/null; check "khôi phục → sạch" "$?" 0
mkdir -p "$L/Fam1/Adobe/CoreSync/plugins/livetype"; out="$(open)"; check "I4 đường dẫn Adobe trong Library" "$(grep -c '^I4' <<<"$out")" 1; rm -r "$L/Fam1/Adobe"
cp "$F/adobe/Adobe/CoreSync/plugins/livetype/.r/$(ls "$F/adobe/Adobe/CoreSync/plugins/livetype/.r" | head -1)" "$L/Fam1/adobe-copy.ttf"
out="$(open --adobe-marker "$F/adobe")"; check "I4 font Adobe có bản trong Library" "$(grep -c 'I4 font Adobe' <<<"$out")" 1; rm "$L/Fam1/adobe-copy.ttf"
out="$(open --watched "$F/watched-a" --snap "$T/snap.json")"; check "I3 watched bị đổi (đã sửa ở trên)" "$(grep -c '^I3' <<<"$out")" 1
# I5 Thùng rác thật (dùng HOME giả để KHÔNG đọc ~/.Trash thật)
mkdir -p "$T/home/.Trash"; touch "$T/home/.Trash/cu.ttf"
HOME="$T/home" python3 $Q/check_library.py --snap-real-trash "$T/trash.json"
HOME="$T/home" python3 $Q/check_library.py --library "$L" --db "$DB" --real-trash-snap "$T/trash.json" >/dev/null; check "I5 không đổi → 0" "$?" 0
touch "$T/home/.Trash/moi.ttf"; out="$(HOME="$T/home" python3 $Q/check_library.py --library "$L" --db "$DB" --real-trash-snap "$T/trash.json")"; check "I5 có mục mới → 1" "$(grep -c 'moi.ttf' <<<"$out")" 1
# ảnh đĩa nhỏ (macOS, chỉ khi --disk: gắn ảnh thật bằng hdiutil trong thư mục tạm)
if [ "${1:-}" = "--disk" ] && [ "$(uname)" = Darwin ]; then
  mkdir "$T/d"; M="$(bash $Q/disk_image.sh attach "$T/d" 16)"; check "attach in mount point" "$M" "$T/d/mnt"
  avail="$(df -k "$M" | awk 'NR==2{print $4}')"; check "ảnh 16 MB có < 1 GB trống" "$([ "$avail" -lt 1048576 ] && echo yes || echo no)" yes
  bash $Q/disk_image.sh detach "$T/d"; check "detach xoá dấu thiết bị" "$([ -e "$T/d/dev" ] && echo con || echo het)" het
fi
trash_guard_end
exit $fail
