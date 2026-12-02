#!/usr/bin/env python3
"""Dựng fixture cho QA Library trong một thư mục tạm (KHÔNG BAO GIỜ dùng font thật của máy): chỉ bản sao fixture OFL trong repo, đổi tên bằng
patch_font_names.py (hậu tố FALB, FALB01…, để không va chạm font cài thật). Không mạng.
  python3 fixtures.py make <outdir> [--bulk N]     # dựng cây fixture, in manifest JSON ra <outdir>/manifest.json
  python3 fixtures.py snap <dir> <snap.json>       # chụp (đường dẫn tương đối → sha256, size, mtime_ns) để so I3
  python3 fixtures.py diff <dir> <snap.json>       # in mọi khác biệt; thoát 1 nếu có
Cây tạo ra:
  watched-a/   10 font khác họ        watched-b/   3 font + 1 font trùng PostScript khác nội dung với watched-a (quy tắc "giữ cả hai")
  loose/       4 font (migration Loose)    bulk/    N font khác họ (mặc định 40, ca 1b)
  adobe/Adobe/CoreSync/plugins/livetype/.r/   3 font (không bao giờ chép)
  tiếng Việt có dấu cách/  2 font (đường dẫn Unicode + dấu cách)    junk/  file không phải font + .zip + file hỏng
"""
import hashlib, json, os, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
FIX = os.path.join(REPO, "UX/src-tauri/crates/fontatlas-core/tests/fixtures")
PATCH = os.path.join(REPO, "UX/src-tauri/tests/qa/patch_font_names.py")
BASE = [f for f in ("roboto.ttf", "open_sans.ttf", "playfair_display.ttf", "libre_baskerville.ttf", "source_code_pro.ttf", "fira_sans_regular.ttf",
                    "bebas_neue.ttf", "oswald_vf.ttf", "dancing_script_vf.ttf", "miltonian.ttf", "chonburi.ttf", "dm_serif_display.ttf", "public_sans_vf.ttf")]

def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""): h.update(b)
    return h.hexdigest()

def make_font(dest_dir, base, suffix, name=None):
    """Chép fixture `base`, đổi tên với hậu tố `suffix`; trả đường dẫn. Cùng (base, suffix) → cùng byte."""
    os.makedirs(dest_dir, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="falb-")
    try:
        shutil.copy(os.path.join(FIX, base), os.path.join(tmp, base))
        subprocess.run([sys.executable, PATCH, "--suffix", suffix, tmp], check=True, stdout=subprocess.DEVNULL)
        out = os.path.join(dest_dir, name or "%s-%s" % (suffix, base))
        shutil.move(os.path.join(tmp, base), out)
        return out
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

def make_all(out, bulk=40):
    if os.path.exists(out) and os.listdir(out): sys.exit("thư mục đích phải trống: %s" % out)
    os.makedirs(out, exist_ok=True)
    man = {}
    def add(group, paths): man.setdefault(group, []).extend(os.path.relpath(p, out) for p in paths)
    n = 0
    def uniq(group_dir, count, start=0):  # `count` font khác họ nhau (base xoay vòng, hậu tố khác nhau ⇒ PostScript khác nhau)
        nonlocal n
        res = []
        for i in range(count):
            b = BASE[(start + i) % len(BASE)]; n += 1
            res.append(make_font(os.path.join(out, group_dir), b, "FALB%03d" % n))
        return res
    add("watched-a", uniq("watched-a", 10))
    wb = uniq("watched-b", 3)
    # cùng PostScript với font đầu của watched-a nhưng NỘI DUNG khác (thêm 1 byte đệm cuối bảng, SFNT vẫn hợp lệ vì độ dài bảng đã nêu trong thư mục)
    first = os.path.join(out, man["watched-a"][0]); twin = os.path.join(out, "watched-b", "twin-" + os.path.basename(first))
    shutil.copy(first, twin)
    with open(twin, "ab") as f: f.write(b"\0\0\0\0")
    add("watched-b", wb + [twin])
    add("loose", uniq("loose", 4))
    add("bulk", uniq("bulk", bulk))
    ad = os.path.join(out, "adobe", "Adobe", "CoreSync", "plugins", "livetype", ".r")
    add("adobe", uniq(os.path.relpath(ad, out), 3))
    add("unicode", uniq("tiếng Việt có dấu cách", 2))
    j = os.path.join(out, "junk"); os.makedirs(j)
    open(os.path.join(j, "readme.txt"), "w").write("không phải font\n")
    open(os.path.join(j, "gia.ttf"), "wb").write(b"\0" * 64)                 # đuôi .ttf nhưng hỏng
    open(os.path.join(j, "goi.zip"), "wb").write(b"PK\x05\x06" + b"\0" * 18)  # .zip rỗng
    add("junk", [os.path.join(j, x) for x in sorted(os.listdir(j))])
    man["sha256"] = {r: sha(os.path.join(out, r)) for g, v in man.items() if g != "sha256" for r in v}
    json.dump(man, open(os.path.join(out, "manifest.json"), "w"), indent=1, ensure_ascii=False)
    return man

def snapshot(d):
    s = {}
    for root, _, files in os.walk(d):
        for f in files:
            p = os.path.join(root, f); st = os.stat(p)
            s[os.path.relpath(p, d)] = {"sha256": sha(p), "size": st.st_size, "mtime_ns": st.st_mtime_ns}
    return s

def diff(d, snapfile):
    old = json.load(open(snapfile)); new = snapshot(d); out = []
    for k in sorted(set(old) | set(new)):
        if k not in new: out.append("mất: %s" % k)
        elif k not in old: out.append("thêm: %s" % k)
        elif old[k]["sha256"] != new[k]["sha256"]: out.append("nội dung đổi: %s" % k)
        elif old[k]["mtime_ns"] != new[k]["mtime_ns"]: out.append("mtime đổi: %s" % k)
    return out

def main(a):
    if len(a) >= 2 and a[0] == "make":
        bulk = int(a[a.index("--bulk") + 1]) if "--bulk" in a else 40
        m = make_all(a[1], bulk); print(json.dumps({g: len(v) for g, v in m.items() if g != "sha256"}))
    elif len(a) == 3 and a[0] == "snap":
        json.dump(snapshot(a[1]), open(a[2], "w"))
    elif len(a) == 3 and a[0] == "diff":
        d = diff(a[1], a[2]); print("\n".join(d)); sys.exit(1 if d else 0)
    else: sys.exit(__doc__)

if __name__ == "__main__": main(sys.argv[1:])
