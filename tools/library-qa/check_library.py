#!/usr/bin/env python3
"""Bất biến Library (I1–I6, docs/team/eval/qa/library/SCENARIOS.md) cho một lượt QA. Chỉ đọc; không sửa gì.
  python3 check_library.py --library <thư mục Library> --db <index.db> [--watched <dir> --snap <snap.json>] [--trash-sim <dir>] [--real-trash-snap <file>]
                           [--adobe-marker] [--expect-families "A,B"] [--allow-missing-db-rows]
I1  mỗi file trong Library/<Họ>/ có đúng 1 dòng file_locations (missing=0) cùng đường dẫn, hash trong `files` = BLAKE3 nội dung (b3.py) (provenance.json/giấy phép/README miễn);
    ngược lại không có dòng file_locations (missing=0) nằm dưới Library mà file không tồn tại.
I2  không file dở (.part .tmp .download .partial, hoặc tên bắt đầu bằng ".falib-").
I3  thư mục watched y hệt ảnh chụp (fixtures.py snap): không thêm/mất/đổi nội dung/mtime.
I4  không file nào trong Library nằm ở/sao từ đường dẫn Adobe: không thành phần Adobe/CoreSync/plugins/livetype trong đường dẫn Library, và không dòng
    file_locations dưới Library có đường dẫn đó; (--adobe-marker) font Adobe fixture không có bản cùng hash trong Library.
I5  Thùng rác thật không đổi: so danh sách ~/.Trash với --real-trash-snap (tạo bằng `--snap-real-trash <file>` lúc bắt đầu lượt). Chỉ ĐỌC tên.
I6  đúng cấu trúc Library/<Họ>/<file> (đúng 2 cấp; file thẳng trong Library hoặc lồng sâu hơn là lỗi, trừ README/dotfile).
In mỗi vấn đề một dòng "I<n> …"; thoát 1 nếu có, 0 nếu sạch."""
import argparse, hashlib, json, os, re, sqlite3, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import b3   # files.hash của app là BLAKE3, không phải sha256

META = {"provenance.json"}
LICENSE = re.compile(r"^(OFL|LICENSE|LICENCE|UFL|COPYING)([._-].*)?(\.txt|\.md)?$", re.I)
PARTIAL = re.compile(r"(\.(part|tmp|download|partial)$)|^\.falib-")

def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""): h.update(b)
    return h.digest()

def is_adobe(path):
    parts = [p.lower() for p in os.path.normpath(path).split(os.sep)]
    for i in range(len(parts) - 3):
        if parts[i:i + 4] == ["adobe", "coresync", "plugins", "livetype"]: return True
    return False

def real_trash(): return os.path.join(os.path.expanduser("~"), ".Trash")
def trash_list(d): return sorted(os.listdir(d)) if os.path.isdir(d) else []

def check(a):
    P = []
    lib = os.path.realpath(a.library)
    on_disk = {}
    for root, dirs, files in os.walk(lib):
        rel = os.path.relpath(root, lib)
        depth = 0 if rel == "." else rel.count(os.sep) + 1
        for f in files:
            p = os.path.join(root, f)
            if PARTIAL.search(f): P.append("I2 file dở: %s" % os.path.relpath(p, lib))
            if f.startswith(".") or f in META or f.lower() == "readme.md": continue
            if depth != 1: P.append("I6 sai cấu trúc (phải Library/<Họ>/<file>): %s" % os.path.relpath(p, lib)); continue
            if LICENSE.match(f): continue
            on_disk[os.path.realpath(p)] = p
        if depth >= 1:
            for d in dirs: P.append("I6 thư mục lồng thêm: %s" % os.path.join(os.path.relpath(root, lib), d))
        if is_adobe(root): P.append("I4 đường dẫn Adobe trong Library: %s" % os.path.relpath(root, lib))
    rows = {}
    if a.db and os.path.isfile(a.db):
        c = sqlite3.connect("file:%s?mode=ro" % a.db, uri=True)
        q = "SELECT l.path, f.hash FROM file_locations l JOIN files f USING(file_id) WHERE l.missing=0"
        for path, h in c.execute(q):
            rp = os.path.realpath(path)
            if rp == lib or rp.startswith(lib + os.sep):
                rows.setdefault(rp, []).append(bytes(h))
                if is_adobe(path): P.append("I4 dòng file_locations Adobe dưới Library: %s" % os.path.relpath(rp, lib))
        c.close()
    elif a.db and not a.allow_missing_db_rows: P.append("I1 không mở được DB: %s" % a.db)
    if a.db and os.path.isfile(a.db):
        for rp, p in sorted(on_disk.items()):
            hs = rows.get(rp, [])
            if len(hs) != 1: P.append("I1 %s dòng file_locations cho %s (cần đúng 1)" % (len(hs), os.path.relpath(p, lib))); continue
            if b3.blake3(open(p, "rb").read()) != hs[0]: P.append("I1 hash trong DB khác nội dung: %s" % os.path.relpath(p, lib))
        for rp in sorted(rows):
            if rp not in on_disk and not os.path.exists(rp): P.append("I1 dòng file_locations (missing=0) mà file không tồn tại: %s" % os.path.relpath(rp, lib))
    if a.expect_families is not None:
        want = {s for s in a.expect_families.split(",") if s}
        have = {d for d in os.listdir(lib) if os.path.isdir(os.path.join(lib, d))} if os.path.isdir(lib) else set()
        for m in sorted(want - have): P.append("I6 thiếu họ: %s" % m)
        for x in sorted(have - want): P.append("I6 thừa họ: %s" % x)
    if a.watched:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import fixtures
        for d in fixtures.diff(a.watched, a.snap): P.append("I3 thư mục watched bị đổi: %s" % d)
    if a.adobe_marker:
        ah = {sha(os.path.join(r, f)) for r, _, fs in os.walk(a.adobe_marker) for f in fs}
        for rp in on_disk:
            if sha(rp) in ah: P.append("I4 font Adobe có bản trong Library: %s" % os.path.relpath(rp, lib))
    if a.real_trash_snap:
        before = set(json.load(open(a.real_trash_snap)))
        for n in sorted(set(trash_list(real_trash())) - before): P.append("I5 mục mới trong Thùng rác thật: %s" % n)
    return P

def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--library"); ap.add_argument("--db"); ap.add_argument("--watched"); ap.add_argument("--snap")
    ap.add_argument("--adobe-marker"); ap.add_argument("--expect-families"); ap.add_argument("--real-trash-snap")
    ap.add_argument("--snap-real-trash", help="ghi danh sách tên trong Thùng rác thật ra file rồi thoát (đầu lượt)")
    ap.add_argument("--allow-missing-db-rows", action="store_true")
    a = ap.parse_args(argv)
    if a.snap_real_trash:
        json.dump(trash_list(real_trash()), open(a.snap_real_trash, "w")); return 0
    if not a.library: ap.error("cần --library")
    if a.watched and not a.snap: ap.error("--watched cần --snap")
    P = check(a)
    for p in P: print(p)
    if not P: print("sạch: I1–I6 đạt")
    return 1 if P else 0

if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
