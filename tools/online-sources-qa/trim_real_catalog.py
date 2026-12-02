#!/usr/bin/env python3
"""Thu nhỏ một gf-catalog.json.gz THẬT (do tools/gf-catalog dựng) về các họ có font fixture nguyên bản trong repo (khớp sha256).
  python3 trim_real_catalog.py <gf-catalog.json.gz thật> [<ra>]    (mặc định fixtures/gf-catalog.real-subset.json.gz)
Giữ metadata thật (OFL, công khai) nhưng chỉ các file có sha256 trùng một fixture; styles chỉ còn style trỏ vào file được giữ. Không có font nào được chép vào."""
import gzip, hashlib, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); FIX = os.path.join(HERE, "..", "..", "UX/src-tauri/crates/fontatlas-core/tests/fixtures")
have = {hashlib.sha256(open(os.path.join(FIX, f), "rb").read()).hexdigest(): f for f in os.listdir(FIX) if f.endswith(".ttf")}
cat = json.loads(gzip.decompress(open(sys.argv[1], "rb").read())); out = []
for fam in cat["families"]:
    keep = [x for x in fam["files"] if x["sha256"] in have]
    if not keep: continue
    paths = {x["path"] for x in keep}
    out.append({**fam, "files": keep, "styles": [s for s in fam["styles"] if s["file"] in paths]})
cat["families"] = out
dst = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "fixtures", "gf-catalog.real-subset.json.gz")
with open(dst, "wb") as fh: fh.write(gzip.compress(json.dumps(cat, sort_keys=True, ensure_ascii=False).encode(), mtime=0))
print("%d họ → %s" % (len(out), dst)); [print("  ", f["family"], {x["path"]: have[x["sha256"]] for x in f["files"]}) for f in out]
