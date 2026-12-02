#!/usr/bin/env python3
"""Kiểm bất biến của thư mục tải Google Fonts (managed folder) so với một catalogue (gz).
  python3 check_managed.py <managed> <catalogue.json.gz> [--expect "Family A,Family B"] [--empty-ok]
Mỗi thư mục con <managed>/<Family>/ phải có: file font đúng sha256 trong catalogue và trong provenance.json, giấy phép (OFL/LICENSE),
provenance.json (định dạng thật của app) có repoCommit, downloadedAt và files[{name, sha256,…}] gồm cả giấy phép; không có file dở (.part/.tmp/.download). --expect: đúng tập họ này (không thừa/thiếu).
In mỗi vấn đề một dòng; thoát 1 nếu có, 0 nếu sạch."""
import gzip, hashlib, json, os, re, sys

def main(argv):
    a = [x for x in argv if not x.startswith("--")]; opts = argv
    if len(a) < 2: sys.exit(__doc__)
    managed, catp = a[0], a[1]
    expect = None
    if "--expect" in argv: expect = {s for s in argv[argv.index("--expect") + 1].split(",") if s}
    cat = json.loads(gzip.decompress(open(catp, "rb").read()))
    by_family = {f["family"]: f for f in cat["families"]}
    if cat.get("schemaVersion") != 1: sys.exit("catalogue schemaVersion lạ")
    problems = []
    fams = sorted(d for d in os.listdir(managed) if os.path.isdir(os.path.join(managed, d))) if os.path.isdir(managed) else []
    if not fams and "--empty-ok" not in argv and not expect == set(): problems.append("thư mục tải trống")
    if expect is not None:
        for m in sorted(expect - set(fams)): problems.append("thiếu họ: %s" % m)
        for x in sorted(set(fams) - expect): problems.append("thừa họ: %s" % x)
    for root, _, files in os.walk(managed):
        for f in files:
            if re.search(r"\.(part|tmp|download|partial)$", f): problems.append("file dở: %s" % os.path.relpath(os.path.join(root, f), managed))
    for fam in fams:
        d = os.path.join(managed, fam); entry = by_family.get(fam)
        if not entry: problems.append("%s: không có trong catalogue" % fam); continue
        pp = os.path.join(d, "provenance.json")
        if not os.path.isfile(pp): problems.append("%s: thiếu provenance.json" % fam); continue
        try: prov = json.load(open(pp))
        except ValueError: problems.append("%s: provenance.json hỏng" % fam); continue
        for k in ("repoCommit", "downloadedAt"):
            if not prov.get(k): problems.append("%s: provenance thiếu %s" % (fam, k))
        listed = {x.get("name"): x for x in prov.get("files", [])}
        if not listed: problems.append("%s: provenance không liệt kê file" % fam)
        # catalogue: files[{path, sha256, size}] + licenseFile; provenance thật: files[{name, url, sha256, size, version}] gồm cả giấy phép
        want = {os.path.basename(x["path"]): x["sha256"] for x in entry["files"]}
        if entry.get("licenseFile"): want[os.path.basename(entry["licenseFile"]["path"])] = entry["licenseFile"]["sha256"]
        for name, sha in want.items():
            fp = os.path.join(d, name)
            if not os.path.isfile(fp): problems.append("%s: thiếu file %s" % (fam, name)); continue
            got = hashlib.sha256(open(fp, "rb").read()).hexdigest()
            if got != sha: problems.append("%s/%s: sha256 khác catalogue (%s ≠ %s)" % (fam, name, got[:12], sha[:12]))
            ps = (listed.get(name) or {}).get("sha256")
            if ps != got: problems.append("%s/%s: provenance sha256 không khớp file" % (fam, name))
        for name in listed:
            if name not in want: problems.append("%s: provenance liệt kê file lạ %s" % (fam, name))
        if not any(re.search(r"OFL|LICEN[CS]E|COPYING", f, re.I) for f in os.listdir(d)): problems.append("%s: thiếu giấy phép" % fam)
    for p in problems: print(p)
    return 1 if problems else 0

if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
