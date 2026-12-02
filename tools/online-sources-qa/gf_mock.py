#!/usr/bin/env python3
"""Mock catalogue + mock file server cho QA Online Sources (Google Fonts). Chỉ stdlib, chỉ nghe 127.0.0.1, chỉ phục vụ fixture OFL của repo.

  python3 gf_mock.py build <thư mục ra> [--suffix FAGF] [--gf-catalog-bin BIN]   dựng catalogue v1/v2 + file (đổi tên bản sao fixture, không đụng repo);
                                                       có --gf-catalog-bin thì catalogue do chính bin gf-catalog (crate fontatlas-gfonts) sinh
  python3 gf_mock.py serve <thư mục đã build> [--port 0] [--portfile F]   chạy server; in một dòng `READY {"port":N,...}`

Đường dẫn phục vụ (giả google/fonts + release asset):
  GET /release/gf-catalog.json.gz        catalogue hiện hành (v1 hoặc v2 tuỳ điều khiển), gzip
  GET /raw/<commit>/<path>               file font / giấy phép (giả raw.githubusercontent.com/google/fonts/<commit>/<path>)
Điều khiển (JSON, chỉ để test):
  POST /__ctl     gộp vào trạng thái: {"catalogue":"v1|v2","offline":bool,"corrupt":[chuỗi con của path],"status":{chuỗi con:mã},
                  "truncate":[chuỗi con],"redirect":{chuỗi con: URL đích},"delay_ms":N,"bytes_per_sec":N}
  POST /__reset   về mặc định + xoá log     GET /__state     trạng thái + thống kê     GET /__log[?clear=1]   log yêu cầu
"""
import argparse, socketserver, gzip, hashlib, json, os, shutil, struct, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
FIX = os.path.join(REPO, "UX/src-tauri/crates/fontatlas-core/tests/fixtures")
PATCH = os.path.join(REPO, "UX/src-tauri/tests/qa/patch_font_names.py")
LIC_DIR = os.path.join(FIX, "accuracy-licenses")
COMMIT1 = "1" * 40
COMMIT2 = "2" * 40
# slug → (fixture file(s), thể loại, nhà thiết kế, trục, có tiếng Việt)
# slug → (cặp (fixture, tên file trong repo google/fonts)…, thể loại METADATA.pb, nhà thiết kế, trục, có tiếng Việt)
FAMILIES = [
    ("roboto", [("roboto.ttf", "Roboto-Regular.ttf"), ("roboto_italic_vf.ttf", "Roboto-Italic[wdth,wght].ttf")], "SANS_SERIF", ["Christian Robertson"], [("wdth", 75, 100), ("wght", 100, 900)], True),
    ("opensans", [("open_sans.ttf", "OpenSans-Regular.ttf")], "SANS_SERIF", ["Steve Matteson"], [], True),
    ("playfairdisplay", [("playfair_display.ttf", "PlayfairDisplay-Regular.ttf")], "SERIF", ["Claus Eggers Sørensen"], [], True),
    ("librebaskerville", [("libre_baskerville.ttf", "LibreBaskerville-Regular.ttf"), ("libre_baskerville_italic_vf.ttf", "LibreBaskerville-Italic[wght].ttf")], "SERIF", ["Impallari Type"], [("wght", 400, 700)], False),
    ("sourcecodepro", [("source_code_pro.ttf", "SourceCodePro-Regular.ttf")], "MONOSPACE", ["Paul D. Hunt"], [], True),
    ("publicsans", [("public_sans_vf.ttf", "PublicSans[wght].ttf")], "SANS_SERIF", ["Pablo Impallari"], [("wght", 100, 900)], True),
    ("firasans", [("fira_sans_regular.ttf", "FiraSans-Regular.ttf")], "SANS_SERIF", ["Carrois Apostrophe"], [], True),
    ("bebasneue", [("bebas_neue.ttf", "BebasNeue-Regular.ttf")], "DISPLAY", ["Ryoichi Tsunekawa"], [], False),
    ("oswald", [("oswald_vf.ttf", "Oswald[wght].ttf")], "SANS_SERIF", ["Vernon Adams"], [("wght", 200, 700)], True),
    ("dancingscript", [("dancing_script_vf.ttf", "DancingScript[wght].ttf")], "HANDWRITING", ["Impallari Type"], [("wght", 400, 700)], True),
]
V2_NEW = ("miltonian", [("miltonian.ttf", "Miltonian-Regular.ttf")], "DISPLAY", ["Astigmatic"], [], False)   # họ chỉ có ở catalogue v2
V2_CHANGED = "firasans"                                                          # file đổi byte ở v2 → sha mới → "có bản cập nhật"


def sha256(b): return hashlib.sha256(b).hexdigest()


def _name(data, nid):
    """nameID `nid` (ưu tiên Windows/Unicode) của font sfnt, hoặc None."""
    n = struct.unpack(">H", data[4:6])[0]
    for i in range(n):
        tag, _, off, ln = struct.unpack(">4sIII", data[12 + 16 * i: 28 + 16 * i])
        if tag != b"name": continue
        t = data[off: off + ln]; fmt, cnt, sto = struct.unpack(">HHH", t[:6]); best = None
        for j in range(cnt):
            pid, eid, lid, id_, l, o = struct.unpack(">6H", t[6 + 12 * j: 18 + 12 * j])
            if id_ == nid:
                raw = t[sto + o: sto + o + l]
                s = raw.decode("utf-16-be" if pid in (0, 3) else "mac_roman", "replace")
                if pid == 3: return s
                best = best or s
        return best
    return None


def metadata_pb(fam):
    """METADATA.pb của một họ (cùng dạng google/fonts) từ mục catalogue của mock."""
    q = lambda x: '"' + x.replace('\\', '\\\\').replace('"', '\\"') + '"'
    L = ['name: %s' % q(fam['family']), 'designer: %s' % q(', '.join(fam['designers'])), 'license: %s' % q(fam['license']), 'category: %s' % q(fam['category']), 'date_added: %s' % q(fam['dateAdded'])]
    for st in fam['styles']:
        L.append('fonts { name: %s style: %s weight: %d filename: %s post_script_name: %s full_name: %s }' % (q(fam['family']), q(st['style']), st['weight'], q(os.path.basename(st['file'])), q(st['postScriptName']), q(st['fullName'])))
    L += ['subsets: %s' % q(x) for x in fam['subsets']]
    L += ['axes { tag: %s min_value: %s max_value: %s }' % (q(a['tag']), a['min'], a['max']) for a in fam['axes']]
    return '\n'.join(L) + '\n'


def build(out, suffix="FAGF", gf_bin=None):
    if os.path.isdir(out) and os.listdir(out): sys.exit("thư mục ra phải trống hoặc chưa có: %s" % out)
    os.makedirs(out, exist_ok=True)
    stage = tempfile.mkdtemp(prefix="gfmock-", dir=out)
    fams = FAMILIES + [V2_NEW]
    for _, files, *_r in fams:
        for f, _n in files: shutil.copy(os.path.join(FIX, f), os.path.join(stage, f))
    subprocess.run([sys.executable, PATCH, "--suffix", suffix, stage], check=True, stdout=subprocess.DEVNULL)
    lic = next(iter(sorted(os.listdir(LIC_DIR))), None)
    lic_text = open(os.path.join(LIC_DIR, lic), "rb").read() if lic else b"SIL Open Font License 1.1 (mock)\n"
    def put(commit, path, data):
        dst = os.path.join(out, "raw", commit, path); os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, "wb").write(data)
        return {"path": path, "sha256": sha256(data), "size": len(data)}
    def entry(spec, version, commit):   # đúng schema của crate fontatlas-gfonts (camelCase)
        slug, files, cat, designers, axes, viet = spec
        items, styles, fam_name = [], [], None
        for f, real in files:
            data = open(os.path.join(stage, f), "rb").read()
            fam_name = fam_name or _name(data, 16) or _name(data, 1)
            ps, full = _name(data, 6) or "", _name(data, 4) or ""
            if version == 2 and slug == V2_CHANGED: data = data + b"\0\0\0\0"      # vẫn là font hợp lệ, sha khác
            fe = put(commit, "ofl/%s/%s" % (slug, real), data); fe["version"] = _name(data, 5); items.append(fe)   # crate fontatlas-gfonts ghi version (nameID 5) cho file font
            styles.append({"style": "italic" if "Italic" in real else "normal", "weight": 400, "postScriptName": ps, "fullName": full, "file": fe["path"]})
        lic = put(commit, "ofl/%s/OFL.txt" % slug, lic_text)
        return {"family": fam_name, "dir": "ofl/" + slug, "category": cat, "designers": designers, "license": "OFL", "dateAdded": "2026-01-01",
                "axes": [{"tag": t, "min": float(a), "max": float(b)} for t, a, b in axes],
                "subsets": ["latin"] + (["vietnamese"] if viet else []), "vietnamese": viet, "styles": styles, "files": items, "licenseFile": lic}
    for v, commit, specs in ((1, COMMIT1, FAMILIES), (2, COMMIT2, FAMILIES + [V2_NEW])):
        cat = {"schemaVersion": 1, "repoCommit": commit, "families": [entry(s, v, commit) for s in specs]}
        gz = os.path.join(out, "catalogue.v%d.json.gz" % v)
        with open(gz, "wb") as fh:
            fh.write(gzip.compress(json.dumps(cat, sort_keys=True, ensure_ascii=False).encode(), mtime=0))
        if gf_bin:   # sinh lại bằng CHÍNH bin gf-catalog của crate fontatlas-gfonts trên một repo google/fonts giả, ghi đè bản tự sinh
            repo = os.path.join(out, "repo-v%d" % v)
            for fam in cat["families"]:
                d = os.path.join(repo, fam["dir"]); os.makedirs(d, exist_ok=True)
                open(os.path.join(d, "METADATA.pb"), "w").write(metadata_pb(fam))
                for fe in fam["files"] + [fam["licenseFile"]]:
                    shutil.copy(os.path.join(out, "raw", commit, fe["path"]), os.path.join(repo, fe["path"]))
            os.replace(gz, gz + ".py")
            subprocess.run([gf_bin, "--repo", repo, "--out", gz, "--commit", commit, "--strict"], check=True)
    shutil.rmtree(stage)
    print("đã dựng: %d họ ở v1, %d họ ở v2 (đổi byte: %s; thêm: %s) → %s" % (len(FAMILIES), len(FAMILIES) + 1, V2_CHANGED, V2_NEW[0], out))


class State:
    DEFAULT = {"catalogue": "v1", "offline": False, "corrupt": [], "status": {}, "truncate": [], "redirect": {}, "delay_ms": 0, "bytes_per_sec": 0}

    def __init__(self):
        self.lock = threading.Lock(); self.reset()

    def reset(self):
        with self.lock:
            self.s = json.loads(json.dumps(self.DEFAULT)); self.log = []; self.inflight = 0; self.max_inflight = 0; self.max_inflight_raw = 0; self.inflight_raw = 0

    def snapshot(self):
        with self.lock:
            return {**self.s, "requests": len(self.log), "max_inflight": self.max_inflight, "max_inflight_raw": self.max_inflight_raw}


def make_handler(root, st):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "gf-mock"
        def log_message(self, *a): pass

        def _json(self, code, obj):
            b = json.dumps(obj, ensure_ascii=False).encode()
            self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)

        def _body(self):
            n = int(self.headers.get("Content-Length") or 0)
            return json.loads(self.rfile.read(n) or b"{}") if n else {}

        def do_POST(self):
            p = urlparse(self.path).path
            if p == "/__reset": st.reset(); return self._json(200, st.snapshot())
            if p == "/__ctl":
                body = self._body()
                with st.lock:
                    for k, v in body.items():
                        if k not in State.DEFAULT: return self._json(400, {"error": "khoá lạ: " + k})
                        st.s[k] = v
                return self._json(200, st.snapshot())
            self._json(404, {"error": "không có"})

        def do_GET(self):
            u = urlparse(self.path); p = unquote(u.path)
            if p == "/__state": return self._json(200, st.snapshot())
            if p == "/__log":
                with st.lock: out = list(st.log)
                if parse_qs(u.query).get("clear"):
                    with st.lock: st.log.clear()
                return self._json(200, out)
            with st.lock:
                cfg = json.loads(json.dumps(st.s)); st.inflight += 1; st.max_inflight = max(st.max_inflight, st.inflight)
                raw = p.startswith("/raw/")
                if raw: st.inflight_raw += 1; st.max_inflight_raw = max(st.max_inflight_raw, st.inflight_raw)
            code, sent = 200, 0
            try:
                if cfg["offline"]:
                    code = 0; self.close_connection = True; self.connection.close(); return    # như mất mạng: đóng kết nối, không trả lời
                if cfg["delay_ms"]: time.sleep(cfg["delay_ms"] / 1000)
                forced = next((c for sub, c in cfg["status"].items() if sub in p), None)
                if forced: code = forced; self.send_response(code); self.send_header("Content-Length", "0"); self.end_headers(); return
                red = next((u for sub, u in cfg["redirect"].items() if sub in p), None)
                if red: code = 302; self.send_response(302); self.send_header("Location", red); self.send_header("Content-Length", "0"); self.end_headers(); return
                if p == "/release/gf-catalog.json.gz": fp = os.path.join(root, "catalogue.%s.json.gz" % cfg["catalogue"]); ctype = "application/gzip"
                elif raw:
                    rel = p[len("/raw/"):]
                    if ".." in rel.split("/"): code = 400; self.send_response(400); self.send_header("Content-Length", "0"); self.end_headers(); return
                    fp = os.path.join(root, "raw", rel); ctype = "application/octet-stream"
                else: fp = ""; ctype = ""
                if not fp or not os.path.isfile(fp): code = 404; self.send_response(404); self.send_header("Content-Length", "0"); self.end_headers(); return
                data = open(fp, "rb").read()
                if any(sub in p for sub in cfg["corrupt"]): data = data[:-1] + bytes([data[-1] ^ 0xFF])       # sha256 sai, cùng độ dài
                cut = any(sub in p for sub in cfg["truncate"])
                self.send_response(200); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(data))); self.end_headers()
                body = data[: len(data) // 2] if cut else data
                bps = cfg["bytes_per_sec"]
                if bps:
                    step = max(1, bps // 10)
                    for i in range(0, len(body), step): self.wfile.write(body[i:i + step]); self.wfile.flush(); sent += len(body[i:i + step]); time.sleep(0.1)
                else: self.wfile.write(body); sent = len(body)
                if cut: self.close_connection = True; self.connection.close()
            except (BrokenPipeError, ConnectionResetError): code = code or 499
            finally:
                with st.lock:
                    st.inflight -= 1
                    if raw: st.inflight_raw -= 1
                    st.log.append({"t": round(time.time(), 3), "method": "GET", "path": p, "status": code, "bytes": sent or 0})
    return H


class Srv(ThreadingHTTPServer):
    daemon_threads = True
    def server_bind(self):   # HTTPServer.server_bind gọi getfqdn() = tra DNS ngược: chậm/treo khi không có mạng. Mock không được đụng DNS.
        socketserver.TCPServer.server_bind(self); self.server_name = "127.0.0.1"; self.server_port = self.server_address[1]


def serve(root, port, portfile):
    st = State()
    srv = Srv(("127.0.0.1", port), make_handler(root, st))
    info = {"port": srv.server_address[1], "pid": os.getpid(), "catalogue_url": "http://127.0.0.1:%d/release/gf-catalog.json.gz" % srv.server_address[1],
            "raw_base": "http://127.0.0.1:%d/raw" % srv.server_address[1],
            "gf_catalog_url": "http://127.0.0.1:%d/release/gf-catalog.json.gz" % srv.server_address[1], "gf_raw_base": "http://127.0.0.1:%d/raw" % srv.server_address[1], "control": "http://127.0.0.1:%d" % srv.server_address[1]}
    if portfile: open(portfile, "w").write(json.dumps(info))
    print("READY " + json.dumps(info), flush=True)
    try: srv.serve_forever()
    except KeyboardInterrupt: pass


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build"); b.add_argument("out"); b.add_argument("--suffix", default="FAGF"); b.add_argument("--gf-catalog-bin", help="bin gf-catalog của fontatlas-gfonts: sinh catalogue bằng nó (giữ bản tự sinh ở .py)")
    s = sub.add_parser("serve"); s.add_argument("root"); s.add_argument("--port", type=int, default=0); s.add_argument("--portfile")
    a = ap.parse_args()
    if a.cmd == "build": build(a.out, a.suffix, a.gf_catalog_bin)
    else: serve(a.root, a.port, a.portfile)
