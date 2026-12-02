#!/usr/bin/env python3
"""Driver GUI QA Online Sources (07). Bản DEBUG, dữ liệu tạm, mock catalogue/file server loopback, FONTATLAS_NET_LOCALONLY=1, giữ khoá QA native.
  python3 run12.py --app "<…/Font Atlas.app/Contents/MacOS/app>" --q <thư mục chạy> --shots <thư mục ảnh> [--phases 1,2,3,4] [--trash-dir]
Pha 1: danh mục, tải+bật thật (scope Session), sha sai, huỷ, đường tự động (broker ensure), tắt nguồn, cập nhật v1→v2, tương phản giao diện.
Pha 2: đổi thư mục tải (không ghi được / move / không move). Pha 3: offline có cache, tắt/bật nguồn. Pha 4: không cache + offline (dữ liệu mới). Pha 5 (dữ liệu mới): ensure khi chưa có danh mục (làm mới lười), redirect sang host lạ bị chặn, đổi thư mục khi đang tải → busy.
Chỉ dừng tiến trình của CHÍNH MÌNH (PID), không bao giờ kill theo tên. Không đụng ~/Library/Fonts, thư mục cloud hay Thùng rác thật (chốt: so ~/.Trash trước/sau)."""
import argparse, glob, hashlib, json, os, shutil, sqlite3, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", "..", "..", ".."))
QA = os.path.join(REPO, "tools/online-sources-qa"); CT = os.path.join(REPO, "docs/team/eval/qa/beta5-selftest/ctlist.swift")
LOCK = "/tmp/fontatlas-native-qa.lock"
TRASH = os.path.expanduser("~/.Trash")


def sh(cmd, **kw): return subprocess.run(cmd, capture_output=True, text=True, **kw)


class Run:
    def __init__(self, a):
        self.a = a; self.q = os.path.abspath(a.q); os.makedirs(self.q, exist_ok=True); os.makedirs(a.shots, exist_ok=True)
        self.mock_dir = os.path.join(self.q, "mock"); self.mock = None; self.app = None; self.data = None; self.px = "a"; self.boot = {}
        self.trash_mark = None; self.results = []

    # ---- khoá QA native ----
    def lock(self):
        for _ in range(900):
            try: os.mkdir(LOCK); open(LOCK + "/pid", "w").write(str(os.getpid())); return
            except FileExistsError:
                try:
                    p = int(open(LOCK + "/pid").read().strip()); os.kill(p, 0)
                except (ValueError, FileNotFoundError, ProcessLookupError, PermissionError):
                    shutil.rmtree(LOCK, ignore_errors=True)
                time.sleep(3)
        sys.exit("không lấy được khoá QA")

    def unlock(self):
        try:
            if open(LOCK + "/pid").read().strip() == str(os.getpid()): shutil.rmtree(LOCK, ignore_errors=True)
        except OSError: pass

    # ---- mock ----
    def start_mock(self):
        sh([sys.executable, os.path.join(QA, "gf_mock.py"), "build", self.mock_dir])
        pf = os.path.join(self.q, "mock.json")
        self.mock = subprocess.Popen([sys.executable, os.path.join(QA, "gf_mock.py"), "serve", self.mock_dir, "--portfile", pf], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            if os.path.exists(pf) and os.path.getsize(pf): break
            time.sleep(0.1)
        self.info = json.load(open(pf))

    def mock_req(self, path, body=None):
        r = urllib.request.Request(self.info["control"] + path, data=json.dumps(body).encode() if body is not None else (b"" if path.startswith("/__reset") else None), method="POST" if (body is not None or path.startswith("/__reset")) else "GET")
        with urllib.request.urlopen(r, timeout=10) as f: return json.loads(f.read() or b"{}")

    # ---- DB ----
    def db(self, ro=True):
        c = sqlite3.connect("file:%s?mode=%s" % (os.path.join(self.data, "user.db"), "ro" if ro else "rw"), uri=True, timeout=5); return c

    def rows(self):
        try:
            c = self.db(); r = c.execute("select key,value from settings where key like ? order by key", ("ui.qa.%s%%" % self.px,)).fetchall(); c.close(); return r
        except sqlite3.Error: return []

    def ack(self, key, val):
        for _ in range(20):
            try:
                c = self.db(False); c.execute("insert or replace into settings(key,value) values(?,?)", ("ui.qa.ack." + key, json.dumps(val))); c.commit(); c.close(); return
            except sqlite3.Error: time.sleep(0.3)

    def managed(self):
        try:
            c = self.db(); r = c.execute("select value from settings where key='gf_managed_dir'").fetchone(); c.close()
            if r and r[0]: return r[0]
        except sqlite3.Error: pass
        return self.boot.get("managed")

    # ---- ops ----
    def op(self, d):
        o = d["op"]
        if o == "mock":
            if d.get("reset"): self.mock_req("/__reset", {})
            return self.mock_req("/__ctl", d["ctl"]) if d.get("ctl") else self.mock_req("/__state")
        if o == "mocklog":
            lg = self.mock_req("/__log" + ("?clear=1" if d.get("clear") else "")); return {"paths": [x["path"] for x in lg], "n": len(lg), "status": [x["status"] for x in lg]}
        if o == "managed":
            args = [sys.executable, os.path.join(QA, "check_managed.py"), self.managed(), os.path.join(self.mock_dir, "catalogue.%s.json.gz" % d.get("cat", "v1"))]
            if d.get("expect") is not None: args += ["--expect", ",".join(d["expect"])]
            if d.get("loose"):
                n = sum(1 for r, _, fs in os.walk(self.managed() or "/nonexistent") for f in fs if f.endswith((".part", ".tmp", ".download", ".partial")))
                return {"partial": n}
            p = sh(args); return {"rc": p.returncode, "out": p.stdout.strip()[:400]}
        if o == "coretext":
            base = self.managed() if d.get("dir") == "managed" else d["dir"]
            p = sh(["swift", CT, base]); lines = [l for l in p.stdout.splitlines() if l.strip()]; return {"count": len(lines), "paths": [os.path.relpath(l, base) for l in lines][:12]}
        if o == "ensure":
            bj = json.load(open(os.path.join(self.data, "broker.json")))
            body = {"v": 1, "app": "Adobe InDesign 2027", "doc": d.get("doc") or "poster.indd", "fonts": [{"ps": "", "family": d["family"], "style": "Regular", "miss": d.get("miss", True)}]}
            r = urllib.request.Request("http://127.0.0.1:%s/v1/ensure" % bj["port"], data=json.dumps(body).encode(), headers={"Authorization": "Bearer " + bj["token"], "Content-Type": "application/json"}, method="POST")
            try:
                with urllib.request.urlopen(r, timeout=20) as f: raw = json.loads(f.read())
            except Exception as e: return {"status": "error", "err": str(e)}
            return {"status": (raw.get("results") or [{}])[0].get("status"), "raw": raw}
        if o == "fsinfo":
            base = self.managed() if d.get("dir") == "managed" else (os.path.join(self.data, "trash-sim") if d.get("dir") == "trash" else d["dir"]); files = []
            if not os.path.isdir(base): return {"managed": base, "qdir": self.q, "files": [], "sig": "", "inodes": ""}
            for r, _, fs in os.walk(base):
                for f in fs:
                    p = os.path.join(r, f)
                    if f.startswith(".fa-write-test"): continue
                    st = os.stat(p); files.append({"rel": os.path.relpath(p, base), "size": st.st_size, "ino": st.st_ino, "sha": hashlib.sha256(open(p, "rb").read()).hexdigest()})
            files.sort(key=lambda x: x["rel"])
            return {"managed": base, "qdir": self.q, "files": [{"rel": x["rel"], "size": x["size"]} for x in files], "sig": hashlib.sha1("".join(x["rel"] + x["sha"] for x in files).encode()).hexdigest(),
                    "inodes": hashlib.sha1("".join(x["rel"] + str(x["ino"]) for x in files).encode()).hexdigest()}
        if o == "conns":
            p = sh(["lsof", "-nP", "-a", "-p", str(self.app.pid), "-i"]); rem = []
            for l in p.stdout.splitlines():
                for tok in l.split():
                    if "->" in tok: rem.append(tok.split("->")[1])
            return {"remotes": sorted(set(rem))}
        if o == "prep_dirs":
            ro, af = os.path.join(self.q, "ro"), os.path.join(self.q, "afile")
            if d.get("cleanup"):
                if os.path.isdir(ro): os.chmod(ro, 0o755)
                return {"ok": True}
            os.makedirs(ro, exist_ok=True); os.chmod(ro, 0o555); open(af, "w").write("x"); return {"ok": True}
        if o == "trash":
            names = sorted(os.listdir(TRASH)) if os.path.isdir(TRASH) else []
            if d.get("mark") == "begin":
                self.trash_mark = set(names) if self.trash_mark is None else self.trash_mark; return {"count": len(names)}
            if d.get("mark") == "envsupport": return {"override": bool(self.a.trash_dir)}
            new = sorted(set(names) - (self.trash_mark or set())); return {"count": len(names), "new": len(new), "names": new[:10]}
        if o == "shot":
            return self.window_shot(d.get("name", "win"))
        return {"error": "op lạ " + o}

    def window_shot(self, name):
        swift = os.path.join(self.q, "winid.swift")
        open(swift, "w").write('import CoreGraphics\nimport Foundation\nlet pid = Int32(CommandLine.arguments[1])!\nif let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] { for w in l where (w[kCGWindowOwnerPID as String] as? Int32) == pid && (w[kCGWindowLayer as String] as? Int) == 0 { print(w[kCGWindowNumber as String] as! Int); break } }\n')
        wid = sh(["swift", swift, str(self.app.pid)]).stdout.strip()
        out = os.path.join(self.a.shots, name + ".png")
        if not wid: return {"ok": False, "why": "không thấy cửa sổ"}
        p = sh(["screencapture", "-x", "-o", "-l" + wid, out]); return {"ok": p.returncode == 0 and os.path.exists(out), "path": out, "err": p.stderr.strip()[:120]}

    # ---- chạy một pha ----
    def phase(self, ph):
        self.px = "abcde"[ph - 1]; self.data = os.path.join(self.q, "data%d" % ph if ph in (4, 5) else "data1"); os.makedirs(self.data, exist_ok=True)
        if ph in (3, 4, 5): self.mock_req("/__reset", {}); self.mock_req("/__ctl", {"offline": True})   # pha 5: khởi động offline, không cache; script đưa mock online trước khi gọi ensure
        if ph in (1, 2): self.mock_req("/__reset", {})
        js = open(os.path.join(HERE, "qa12.js")).read().replace("__PX__", self.px).replace("__PH__", str(ph))
        script = os.path.join(self.q, "qa12-p%d.js" % ph); open(script, "w").write(js)
        if sh(["node", "--check", script]).returncode: sys.exit("lỗi cú pháp qa12.js")
        env = dict(os.environ, FONTATLAS_DATA_DIR=self.data, FONTATLAS_QA_SCRIPT=script, FONTATLAS_GF_CATALOG_URL=self.info["gf_catalog_url"], FONTATLAS_GF_RAW_BASE=self.info["gf_raw_base"],
                   FONTATLAS_GF_CATALOG_TTL_SECS="3" if ph in (3, 4) else "86400", FONTATLAS_NET_LOCALONLY="1")
        if self.a.trash_dir: env["FONTATLAS_TRASH_DIR"] = os.path.join(self.q, "trash"); os.makedirs(env["FONTATLAS_TRASH_DIR"], exist_ok=True)
        log = open(os.path.join(self.q, "app-p%d.log" % ph), "w")
        self.app = subprocess.Popen([self.a.app], env=env, stdout=log, stderr=subprocess.STDOUT)
        done, t0, seen = set(), time.time(), set(); status = "timeout"
        while time.time() - t0 < 900:
            time.sleep(1)
            if self.app.poll() is not None: status = "app thoát (mã %s)" % self.app.returncode; break
            rows = self.rows(); recs = []
            for k, v in rows:
                try: recs.append((k, json.loads(v)))
                except ValueError: pass
            for k, r in recs:
                st = r.get("step", "")
                if k.startswith("ui.qa.ack."): continue
                if st == "q9-boot": self.boot = r.get("detail") or {}
                if st.startswith("q9-wait-") and k not in done:
                    done.add(k); key = st.split("-")[2]; d = r.get("detail") or {}
                    if "op" not in d: continue
                    try: res = self.op(d)
                    except Exception as e: res = {"error": "%s: %s" % (type(e).__name__, e)}
                    self.ack(key, res)
            if any(r.get("step") in ("q9-done", "q9-error") for _, r in recs): status = "xong"; break
        # chốt cuối pha: không kết nối ngoài loopback
        nr = sh(["bash", os.path.join(QA, "check_no_remote.sh"), str(self.app.pid)]) if self.app.poll() is None else None
        recs = [(k, json.loads(v)) for k, v in self.rows() if not k.startswith("ui.qa.ack.")]
        self.results.append({"phase": ph, "status": status, "no_remote": (nr.returncode, nr.stdout.strip()) if nr else None, "recs": recs})
        # snapshot -> png
        for t in glob.glob(os.path.join(self.data, "snap-*.tiff")):
            b = os.path.basename(t)[5:-5]; sh(["sips", "-s", "format", "png", t, "--out", os.path.join(self.a.shots, b + ".png")])
        if self.app.poll() is None:
            self.app.terminate()
            try: self.app.wait(timeout=15)
            except subprocess.TimeoutExpired: self.app.kill()

    def report(self):
        ok = bad = 0; lines = []
        for r in self.results:
            lines.append("== pha %d: %s%s" % (r["phase"], r["status"], "" if not r["no_remote"] else " · không-ra-ngoài-loopback: %s" % ("PASS" if r["no_remote"][0] == 0 else "FAIL " + r["no_remote"][1])))
            if r["no_remote"] and r["no_remote"][0] != 0: bad += 1
            for _, rec in r["recs"]:
                st = rec.get("step", "")
                if st.startswith("q9-chk-"):
                    p = rec.get("ok"); ok += bool(p); bad += (not p)
                    lines.append("  %s %s  %s" % ("PASS" if p else "FAIL", st[7:], "" if p else json.dumps(rec.get("detail"), ensure_ascii=False)[:420]))
                elif st.startswith(("q9-note", "q9-skip", "q9-ui", "q9-error")):
                    lines.append("  %s %s %s" % ("NOTE" if st != "q9-error" else "ERROR", st, json.dumps(rec.get("detail"), ensure_ascii=False)[:600]))
                    if st == "q9-error": bad += 1
            if r["status"] != "xong": bad += 1
        lines.append("== tổng: %d PASS, %d FAIL/lỗi" % (ok, bad))
        out = "\n".join(lines); open(os.path.join(self.q, "report.txt"), "w").write(out); print(out); return bad


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--app", required=True); ap.add_argument("--q", required=True); ap.add_argument("--shots", required=True)
    ap.add_argument("--phases", default="1,2,3,4,5"); ap.add_argument("--trash-dir", action="store_true", help="app hỗ trợ FONTATLAS_TRASH_DIR: chạy cả ca cập nhật/gỡ")
    a = ap.parse_args(); r = Run(a); r.lock()
    try:
        r.start_mock(); sweep = os.path.join(REPO, "UX/src-tauri/tests/qa/unregister_qa_fonts.swift")
        sh(["swift", sweep, r.q])
        for ph in [int(x) for x in a.phases.split(",")]: r.phase(ph)
        sh(["swift", sweep, r.q])
        return 1 if r.report() else 0
    finally:
        if r.app and r.app.poll() is None: r.app.terminate()
        if r.mock: r.mock.terminate()
        r.unlock()


if __name__ == "__main__": sys.exit(main())
