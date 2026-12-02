#!/usr/bin/env python3
"""Kiểm an toàn một gf-catalog.json.gz MỚI trước khi đăng lên release (workflow gf-catalog.yml).
  python3 check_catalog.py <mới.json.gz> [--previous <cũ.json.gz>] [--max-drop 0.02]
Thoát: 0 = đạt, đăng được; 3 = không đổi (cùng repoCommit với bản cũ), không cần đăng; 1 = hỏng (in lý do từng dòng), KHÔNG đăng.
Kiểm: gzip + JSON hợp lệ và không quá lớn; schemaVersion 1; repoCommit 40 hex; có họ; tên họ không trùng; dir nằm dưới ofl|apache|ufl, không có `..`/tuyệt đối;
mỗi file có path dưới dir của họ, sha256 64 hex, size > 0; mỗi style.file nằm trong files; licenseFile hợp lệ nếu có;
số họ không giảm quá --max-drop (mặc định 2%) so với bản cũ. Nội dung nguồn là dữ liệu không tin cậy: chỉ đọc, không chạy gì."""
import gzip, json, re, sys

MAX_GZ = 20 * 1024 * 1024
MAX_JSON = 64 * 1024 * 1024
HEX64 = re.compile(r"^[0-9a-f]{64}$")


def load(path):
    raw = open(path, "rb").read()
    if len(raw) > MAX_GZ: raise ValueError("file nén quá lớn (%d byte)" % len(raw))
    try:
        d = gzip.GzipFile(fileobj=__import__("io").BytesIO(raw)); js = d.read(MAX_JSON + 1)
    except (OSError, EOFError) as e: raise ValueError("không giải nén được: %s" % e)
    if len(js) > MAX_JSON: raise ValueError("JSON quá lớn sau giải nén")
    try: return json.loads(js)
    except ValueError as e: raise ValueError("JSON hỏng: %s" % e)


def bad_path(p, family_dir):
    return (not isinstance(p, str) or p.startswith("/") or ".." in p.split("/") or "\\" in p or not p.startswith(family_dir + "/"))


def check(cat, prev, max_drop):
    errs = []
    if not isinstance(cat, dict) or cat.get("schemaVersion") != 1: return ["schemaVersion không phải 1"]
    if not re.match(r"^[0-9a-f]{40}$", str(cat.get("repoCommit", ""))): errs.append("repoCommit không phải 40 hex")
    fams = cat.get("families")
    if not isinstance(fams, list) or not fams: return errs + ["không có họ nào"]
    seen = set()
    for f in fams:
        n = f.get("family") if isinstance(f, dict) else None
        if not n or not isinstance(n, str): errs.append("họ không có tên"); continue
        if n.lower() in seen: errs.append("%s: tên họ trùng" % n)
        seen.add(n.lower())
        d = f.get("dir", "")
        if not re.match(r"^(ofl|apache|ufl)/[A-Za-z0-9._-]+$", d): errs.append("%s: dir lạ (%r)" % (n, d)); continue
        files = f.get("files") or []
        if not files: errs.append("%s: không có file" % n)
        paths = set()
        for x in files:
            p = x.get("path")
            if bad_path(p, d): errs.append("%s: path không an toàn %r" % (n, p)); continue
            if not HEX64.match(str(x.get("sha256", ""))): errs.append("%s: sha256 sai định dạng (%s)" % (n, p))
            if not isinstance(x.get("size"), int) or x["size"] <= 0: errs.append("%s: size không hợp lệ (%s)" % (n, p))
            paths.add(p)
        if not f.get("styles"): errs.append("%s: không có style" % n)
        for s in f.get("styles") or []:
            if s.get("file") not in paths: errs.append("%s: style trỏ file không có trong files (%s)" % (n, s.get("file")))
        lf = f.get("licenseFile")
        if lf is not None and (bad_path(lf.get("path"), d) or not HEX64.match(str(lf.get("sha256", "")))): errs.append("%s: licenseFile không hợp lệ" % n)
    if prev is not None:
        old, new = len(prev.get("families", [])), len(fams)
        if old and new < old * (1 - max_drop): errs.append("số họ giảm từ %d xuống %d (quá %.0f%%)" % (old, new, max_drop * 100))
    return errs


def main(argv):
    if not argv or argv[0].startswith("-"): sys.exit(__doc__)
    new_p, prev_p, drop = argv[0], None, 0.02
    if "--previous" in argv: prev_p = argv[argv.index("--previous") + 1]
    if "--max-drop" in argv: drop = float(argv[argv.index("--max-drop") + 1])
    try: cat = load(new_p)
    except (ValueError, OSError) as e: print("catalogue mới: %s" % e); return 1
    prev = None
    if prev_p:
        try: prev = load(prev_p)
        except (ValueError, OSError) as e: print("catalogue cũ không đọc được (%s): bỏ qua so sánh" % e)
    errs = check(cat, prev, drop)
    if errs:
        for e in errs[:40]: print(e)
        if len(errs) > 40: print("… và %d lỗi nữa" % (len(errs) - 40))
        return 1
    if prev is not None and prev.get("repoCommit") == cat.get("repoCommit"):
        print("không đổi: cùng repoCommit %s" % cat["repoCommit"][:12]); return 3
    if prev is not None:
        a, b = {f["family"] for f in prev.get("families", [])}, {f["family"] for f in cat["families"]}
        print("họ: %d → %d (thêm %d, bỏ %d)" % (len(a), len(b), len(b - a), len(a - b)))
        for n in sorted(a - b)[:20]: print("  bỏ: %s" % n)
    else: print("họ: %d (chưa có bản cũ)" % len(cat["families"]))
    print("ok")
    return 0


if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
