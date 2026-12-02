#!/usr/bin/env python3
"""Driver GUI QA Library (07). Bản DEBUG, dữ liệu tạm, FONTATLAS_DATA_DIR + FONTATLAS_LIBRARY_DIR trong thư mục chạy, giữ khoá QA native.
  python3 run_lb.py --app "<…/Font Atlas.app/Contents/MacOS/app>" --q <thư mục chạy> --shots <thư mục ảnh> [--phases 1,2,3,4,5]
Pha 1: Adobe không chép, sync/auto-sync, thả file, ghim khi yêu thích/bật, cùng PostScript giữ cả hai (LB-1a/g/h, 2, 3, 4, 8).
Pha 2→3: chép 40 file, driver GIẾT app (PID của mình) giữa chừng, pha 3 mở lại cùng dữ liệu: hàng đợi khôi phục, tạm dừng/tiếp tục (LB-1b/c/d).
Pha 4 (dùng dữ liệu pha 1): Move Library (LB-6). Pha 5: Library trên ảnh đĩa 64 MB gắn trong thư mục chạy (LB-7).
Chỉ dừng tiến trình của CHÍNH MÌNH (PID). Không đụng ~/Library/Fonts, thư mục cloud, Thùng rác thật (I5: so ~/.Trash đầu/cuối)."""
import argparse, tempfile, glob, hashlib, json, os, shutil, sqlite3, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", "..", "..", ".."))
LQ = os.path.join(REPO, "tools/library-qa"); CT = os.path.join(REPO, "docs/team/eval/qa/beta5-selftest/ctlist.swift")
sys.path.insert(0, LQ)
LOCK = "/tmp/fontatlas-native-qa.lock"


def sh(cmd, **kw): return subprocess.run(cmd, capture_output=True, text=True, **kw)


def files_under(d):
    return sorted(os.path.join(r, f) for r, _, fs in os.walk(d) for f in fs) if os.path.isdir(d) else []


class Run:
    def __init__(self, a):
        self.a = a; self.q = os.path.abspath(a.q); os.makedirs(self.q, exist_ok=True); os.makedirs(a.shots, exist_ok=True)
        self.fx = os.path.join(self.q, "fx"); self.px = "a"; self.data = None; self.lib = None; self.app = None; self.results = []
        self.mnt = None; self.d5 = None; self.killed = False; self.extra = 0; self.dir_for = {1: "data1", 2: "data2", 3: "data2", 4: "data1", 5: "data5", 6: "data6", 7: "data6", 8: "data8", 9: "data8", 10: "data10", 11: "data11", 12: "data12", 13: "data13", 14: "data13", 15: "data15", 16: "data16", 17: "data17"}; self.disks = []; self.mock = None

    def lock(self):
        for _ in range(900):
            try: os.mkdir(LOCK); open(LOCK + "/pid", "w").write(str(os.getpid())); return
            except FileExistsError:
                try: os.kill(int(open(LOCK + "/pid").read().strip()), 0)
                except (ValueError, FileNotFoundError, ProcessLookupError, PermissionError): shutil.rmtree(LOCK, ignore_errors=True)
                time.sleep(3)
        sys.exit("không lấy được khoá QA")

    def unlock(self):
        try:
            if open(LOCK + "/pid").read().strip() == str(os.getpid()): shutil.rmtree(LOCK, ignore_errors=True)
        except OSError: pass

    def db(self, ro=True, name="user.db"):
        return sqlite3.connect("file:%s?mode=%s" % (os.path.join(self.data, name), "ro" if ro else "rw"), uri=True, timeout=5)

    def rows(self):
        try:
            c = self.db(); r = c.execute("select key,value from settings where key like ? order by key", ("ui.qa.%s%%" % self.px,)).fetchall(); c.close(); return r
        except sqlite3.Error: return []

    def ack(self, key, val):
        for _ in range(20):
            try:
                c = self.db(False); c.execute("insert or replace into settings(key,value) values(?,?)", ("ui.qa.ack." + key, json.dumps(val))); c.commit(); c.close(); return
            except sqlite3.Error: time.sleep(0.3)

    def lib_path(self, which="cur"):
        if which == "new": return os.path.join(self.q, "Thư viện mới có dấu cách")
        return self.lib

    def invariants(self, d):
        import fixtures
        lib = d["path"] if d.get("lib") == "abs" else self.lib_path(d.get("lib", "cur")); db = os.path.join(self.data, "library.db")
        a = [sys.executable, os.path.join(LQ, "check_library.py"), "--library", lib, "--db", db, "--real-trash-snap", os.path.join(self.q, "trash.json"), "--adobe-marker", os.path.join(self.fx, "adobe")]
        if os.path.exists(os.path.join(self.q, "snap-watched-a.json")): a += ["--watched", os.path.join(self.fx, "watched-a"), "--snap", os.path.join(self.q, "snap-watched-a.json")]
        if d.get("allow_empty"): a += ["--allow-missing-db-rows"]
        p = sh(a); return {"rc": p.returncode, "out": p.stdout.strip()[:600]}

    def resnap(self):
        import fixtures
        fixtures.main(["snap", os.path.join(self.fx, "watched-a"), os.path.join(self.q, "snap-watched-a.json")])

    def op(self, d):
        import fixtures
        o = d["op"]
        if o == "boot":
            man = json.load(open(os.path.join(self.fx, "manifest.json")))
            first = sorted(os.listdir(os.path.join(self.fx, "adobe/Adobe/CoreSync/plugins/livetype/.r")))[0]
            return {"lib": os.path.realpath(self.lib) if os.path.exists(self.lib) else self.lib, "home": os.path.join(self.q, "home"), "fx": self.fx, "q": self.q, "mnt": self.mnt, "adobeFirst": first}
        if o == "invariants": return self.invariants(d)
        if o == "add_fonts":
            self.extra += 1; n = d["count"]; made = []
            for i in range(n):
                base = fixtures.BASE[(self.extra * 7 + i) % len(fixtures.BASE)]
                made.append(fixtures.make_font(os.path.join(self.fx, d["dir"]), base, "FALBX%02d%d" % (self.extra, i)))
            return {"made": [os.path.basename(m) for m in made]}   # watched-a đổi có chủ ý: ảnh chụp I3 chụp lại sau mỗi lần thêm
        if o == "mock":
            if d.get("reset"): self.mock_req("/__reset", {})
            return self.mock_req("/__ctl", d["ctl"]) if d.get("ctl") else self.mock_req("/__state")
        if o == "make_twin":
            tmp = os.path.join(self.q, "twin"); os.makedirs(tmp, exist_ok=True)
            p = fixtures.make_font(tmp, d["family"], "FAGF", name="local-" + d["family"])   # cùng họ với bản Google, tên file khác
            with open(p, "ab") as f: f.write(b"\0\0\0\0")   # khác byte → khác hash (không bị khử trùng)
            return {"path": p, "name": os.path.basename(p), "sha": hashlib.sha256(open(p, "rb").read()).hexdigest()}
        if o == "file_sigs":
            base = os.path.join(self.lib_path(), d["fam"]); fonts = []
            for f in sorted(os.listdir(base)) if os.path.isdir(base) else []:
                fp = os.path.join(base, f)
                if f.lower().endswith((".ttf", ".otf")): fonts.append({"name": f, "sha": hashlib.sha256(open(fp, "rb").read()).hexdigest(), "mtime": os.stat(fp).st_mtime_ns})
            return {"fonts": fonts, "hasProv": os.path.exists(os.path.join(base, "provenance.json"))}
        if o == "kill_when_dir":
            t0 = time.time(); n = 0
            while time.time() - t0 < 120:
                n = len(files_under(d["dir"]))
                if n >= d["minFiles"]: break
                time.sleep(0.02)
            self.killed = True; self.app.kill(); self.app.wait(timeout=10); return {"killedAt": n}
        if o == "two_places":
            fa = {os.path.relpath(f, d["a"]) for f in files_under(d["a"]) if not os.path.basename(f).startswith(".")}; fb = {os.path.relpath(f, d["b"]) for f in files_under(d["b"]) if not os.path.basename(f).startswith(".")}
            part = [f for f in files_under(d["a"]) + files_under(d["b"]) if f.endswith((".partial", ".tmp"))]
            cur = d["a"] if self.cur_lib_is(d["a"]) else d["b"]
            return {"a": len(fa), "b": len(fb), "overlap": len(fa & fb), "partials": len(part), "inCurrent": len(fa) if cur == d["a"] else len(fb)}
        if o == "attach_disk":
            work = tempfile.mkdtemp(prefix="falb-disk-"); r = sh(["bash", os.path.join(LQ, "disk_image.sh"), "attach", work, str(d["mb"])]); mnt = r.stdout.strip()
            if not mnt: return {"error": "không gắn được ảnh đĩa", "err": r.stderr[-200:]}
            self.disks.append(work); st = os.statvfs(mnt); return {"mnt": os.path.realpath(mnt), "work": work, "freeMB": st.f_bavail * st.f_frsize // (1 << 20)}
        if o == "detach_disk":
            sh(["bash", os.path.join(LQ, "disk_image.sh"), "detach", d["work"]]); return {"ok": True}
        if o == "flag":
            c = self.db(); r = c.execute("select value from settings where key=?", (d["key"],)).fetchone(); c.close(); return {"set": bool(r)}
        if o == "save": json.dump(d["value"], open(os.path.join(self.q, "kv-" + d["key"]), "w")); return {"ok": True}
        if o == "load": return {"value": json.load(open(os.path.join(self.q, "kv-" + d["key"])))}
        if o == "backup_content":
            p = os.path.join(self.data, "Backups"); fl = files_under(p)
            return {"hasDb": any(f.endswith(".db") or "user" in os.path.basename(f) for f in fl), "fontFiles": sum(1 for f in fl if f.lower().endswith((".ttf", ".otf", ".ttc", ".woff", ".woff2"))), "n": len(fl)}
        if o == "inodes":
            fl = files_under(d["dir"]); return {"n": len(fl), "sig": hashlib.sha1("".join(sorted(str(os.stat(f).st_ino) for f in fl)).encode()).hexdigest()}
        if o == "realpath": return {"path": os.path.realpath(d["path"])}
        if o == "tiers":
            base = d["dir"]; md = 0
            for f in files_under(base):
                if f.lower().endswith((".ttf", ".otf")): md = max(md, len(os.path.relpath(f, base).split(os.sep)) - 1)
            return {"maxDepth": md}
        if o == "shot": return self.window_shot(d.get("name", "win"))
        if o == "wait_file":
            f = os.path.join(self.q, d["name"]); t0 = time.time()
            while time.time() - t0 < 2400 and not os.path.exists(f): time.sleep(2)
            return {"released": os.path.exists(f)}
        if o == "has_family": return {"has": os.path.isdir(os.path.join(self.lib_path(), d["name"]))}
        if o == "prep_ro":
            ro = os.path.join(self.q, "ro"); os.makedirs(ro, exist_ok=True); os.chmod(ro, 0o555); return {"ok": True}
        if o == "listdir": return {"files": files_under(os.path.join(self.fx, d["dir"]))}
        if o == "listdir_abs": fl = files_under(d["path"]); return {"n": len(fl), "files": [os.path.relpath(f, d["path"]) for f in fl][:8]}
        if o == "count_lib": return {"files": len([f for f in files_under(self.lib_path()) if not f.endswith(("provenance.json",)) and not os.path.basename(f).startswith(".")])}
        if o == "lib_sig":
            fl = [f for f in files_under(self.lib_path(d.get("lib", "cur"))) if not os.path.basename(f).startswith(".")]
            return {"n": len(fl), "sig": hashlib.sha1("".join(sorted(hashlib.sha256(open(f, "rb").read()).hexdigest() for f in fl)).encode()).hexdigest()}
        if o == "twin_check":
            man = json.load(open(os.path.join(self.fx, "manifest.json"))); s = man["sha256"]
            twin = [x for x in man["watched-b"] if x.startswith("watched-b/twin-")][0]; a0 = man["watched-a"][0]
            have = {hashlib.sha256(open(f, "rb").read()).hexdigest() for f in files_under(self.lib_path())}
            return {"both": s[a0] in have and s[twin] in have, "a0": s[a0] in have, "twin": s[twin] in have}
        if o == "coretext":
            p = sh(["swift", CT, os.path.realpath(d["dir"]) if d.get("dir") else self.lib_path()]); lines = [l for l in p.stdout.splitlines() if l.strip()]; return {"count": len(lines)}
        if o == "kill_when":
            t0 = time.time()
            while time.time() - t0 < 120:
                n = len([f for f in files_under(self.lib_path()) if not os.path.basename(f).startswith(".")])
                if n >= d["minFiles"]: break
                time.sleep(0.05)
            self.killed = True; self.app.kill(); self.app.wait(timeout=10); return {"killedAt": n}
        return {"error": "op lạ " + o}

    def phase(self, ph):
        import fixtures
        self.px = "abcdefghijklmnopq"[ph - 1]; self.data = os.path.join(self.q, self.dir_for[ph]); os.makedirs(self.data, exist_ok=True); self.killed = False
        self.lib = os.path.join(self.q, {1: "lib1", 4: "lib1", 2: "lib2", 3: "lib2", 5: "lib5", 6: "lib6", 7: "lib6", 8: "lib8", 9: "lib8", 10: "lib10", 11: "lib11", 12: "lib12", 13: "lib13", 14: "lib13", 15: "lib15", 16: "lib16", 17: "lib17"}[ph])
        if ph == 4: self.lib = os.path.join(self.q, "lib1")
        if ph == 5:
            work = self.d5 = tempfile.mkdtemp(prefix="falb-d5-")   # hdiutil không gắn được ảnh có mount point trên ổ ngoài (Permission denied): dùng thư mục tạm hệ thống
            self.mnt = sh(["bash", os.path.join(LQ, "disk_image.sh"), "attach", work, "64"]).stdout.strip()
            if not self.mnt: sys.exit("không gắn được ảnh đĩa")
            self.lib = os.path.join(self.mnt, "lib")
        js = open(os.path.join(HERE, "qa_lb.js")).read().replace("__PX__", self.px).replace("__PH__", str(ph))
        script = os.path.join(self.q, "qa_lb-p%d.js" % ph); open(script, "w").write(js)
        if sh(["node", "--check", script]).returncode: sys.exit("lỗi cú pháp qa_lb.js")
        if not os.path.exists(os.path.join(self.q, "snap-watched-a.json")) or ph == 1: self.resnap()
        home = os.path.join(self.q, "home"); os.makedirs(home, exist_ok=True)
        env = dict(os.environ, FONTATLAS_DATA_DIR=self.data, FONTATLAS_LIBRARY_DIR=self.lib, FONTATLAS_QA_SCRIPT=script, FONTATLAS_NET_LOCALONLY="1")
        if ph in (4, 12): env["HOME"] = home   # F4: cảnh báo cloud kiểu cũ dựa vào $HOME; HOME giả trong thư mục chạy, không chạm nhà thật
        if ph == 15:
            self.start_mock(); env.update(FONTATLAS_GF_CATALOG_URL=self.info["gf_catalog_url"], FONTATLAS_GF_RAW_BASE=self.info["gf_raw_base"], FONTATLAS_GF_CATALOG_TTL_SECS="86400")
        log = open(os.path.join(self.q, "app-p%d.log" % ph), "w")
        self.app = subprocess.Popen([self.a.app], env=env, stdout=log, stderr=subprocess.STDOUT)
        done, t0, status = set(), time.time(), "timeout"
        while time.time() - t0 < (3000 if ph == 17 else 1200):
            time.sleep(0.5)
            if self.killed: status = "đã giết theo kế hoạch"; break
            if self.app.poll() is not None: status = "app thoát (mã %s)" % self.app.returncode; break
            recs = []
            for k, v in self.rows():
                try: recs.append((k, json.loads(v)))
                except ValueError: pass
            for k, r in recs:
                st = r.get("step", "")
                if k.startswith("ui.qa.ack.") or st == "" : continue
                if st.startswith("q9-wait-") and k not in done:
                    done.add(k); key = st.split("-")[2]; dd = r.get("detail") or {}
                    if "op" not in dd: continue
                    try: res = self.op(dd)
                    except Exception as e: res = {"error": "%s: %s" % (type(e).__name__, e)}
                    if self.killed: break
                    if dd["op"] == "add_fonts": self.resnap()
                    self.ack(key, res)
            if any(r.get("step") in ("q9-done", "q9-error") for _, r in recs): status = "xong"; break
        recs = [(k, json.loads(v)) for k, v in self.rows() if not k.startswith("ui.qa.ack.")]
        nr = sh(["bash", os.path.join(REPO, "tools/online-sources-qa/check_no_remote.sh"), str(self.app.pid)]) if self.app.poll() is None else None
        self.results.append({"phase": ph, "status": status, "no_remote": (nr.returncode, nr.stdout.strip()) if nr else None, "recs": recs})
        if self.app.poll() is None:
            self.app.terminate()
            try: self.app.wait(timeout=20)
            except subprocess.TimeoutExpired: self.app.kill()
        if ph == 5: sh(["bash", os.path.join(LQ, "disk_image.sh"), "detach", self.d5])
        if ph == 6: self.seed_loose()

    def window_shot(self, name):
        swift = os.path.join(self.q, "winid.swift")
        open(swift, "w").write('import CoreGraphics\nimport Foundation\nlet pid = Int32(CommandLine.arguments[1])!\nif let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] { for w in l where (w[kCGWindowOwnerPID as String] as? Int32) == pid && (w[kCGWindowLayer as String] as? Int) == 0 { print(w[kCGWindowNumber as String] as! Int); break } }\n')
        wid = sh(["swift", swift, str(self.app.pid)]).stdout.strip(); out = os.path.join(self.a.shots, name + ".png")
        if not wid: return {"ok": False, "why": "không thấy cửa sổ"}
        p = sh(["screencapture", "-x", "-o", "-l" + wid, out]); return {"ok": p.returncode == 0 and os.path.exists(out), "path": out}

    def cur_lib_is(self, p):
        try:
            c = self.db(); r = c.execute("select value from settings where key='library_root'").fetchone(); c.close()
            return os.path.realpath(r[0] if r and r[0] else self.lib) == os.path.realpath(p)
        except sqlite3.Error: return True

    def start_mock(self):
        QA = os.path.join(REPO, "tools/online-sources-qa"); self.mock_dir = os.path.join(self.q, "mock")
        if not os.path.isdir(self.mock_dir): sh([sys.executable, os.path.join(QA, "gf_mock.py"), "build", self.mock_dir])
        pf = os.path.join(self.q, "mock.json")
        if os.path.exists(pf): os.remove(pf)
        self.mock = subprocess.Popen([sys.executable, os.path.join(QA, "gf_mock.py"), "serve", self.mock_dir, "--portfile", pf], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            if os.path.exists(pf) and os.path.getsize(pf): break
            time.sleep(0.1)
        self.info = json.load(open(pf))

    def mock_req(self, path, body=None):
        import urllib.request
        r = urllib.request.Request(self.info["control"] + path, data=json.dumps(body).encode() if body is not None else (b"" if path.startswith("/__reset") else None), method="POST" if (body is not None or path.startswith("/__reset")) else "GET")
        with urllib.request.urlopen(r, timeout=10) as f: return json.loads(f.read() or b"{}")

    def seed_loose(self):
        """Dữ liệu trước-migration: nguồn thư mục fx/loose đổi sang kind='loose', xoá cờ đã-migrate (app đã tắt)."""
        c = self.db(False); c.execute("update sources set kind='loose' where path like ?", ("%/fx/loose",)); c.execute("delete from settings where key='library_loose_migrated'"); c.commit()
        self.loose_rows = c.execute("select count(*) from sources where kind='loose'").fetchone()[0]; c.close()

    def report(self):
        ok = bad = 0; lines = []
        for r in self.results:
            exp_kill = r["phase"] == 2
            lines.append("== pha %d: %s%s" % (r["phase"], r["status"], "" if not r["no_remote"] else " · không-ra-ngoài-loopback: %s" % ("PASS" if r["no_remote"][0] == 0 else "FAIL " + r["no_remote"][1])))
            if r["no_remote"] and r["no_remote"][0] != 0: bad += 1
            for _, rec in r["recs"]:
                st = rec.get("step", "")
                if st.startswith("q9-chk-"):
                    p = rec.get("ok"); ok += bool(p); bad += (not p)
                    lines.append("  %s %s  %s" % ("PASS" if p else "FAIL", st[7:], "" if p else json.dumps(rec.get("detail"), ensure_ascii=False)[:420]))
                elif st.startswith(("q9-note", "q9-error")):
                    lines.append("  %s %s %s" % ("NOTE" if st != "q9-error" else "ERROR", st, json.dumps(rec.get("detail"), ensure_ascii=False)[:500]))
                    if st == "q9-error": bad += 1
            if r["status"] != "xong" and not (exp_kill and r["status"].startswith("đã giết")): bad += 1
        # I5 cuối lượt
        p = sh([sys.executable, os.path.join(LQ, "check_library.py"), "--library", self.q, "--real-trash-snap", os.path.join(self.q, "trash.json"), "--allow-missing-db-rows"])
        t = [l for l in p.stdout.splitlines() if l.startswith("I5")]; lines.append("== I5 Thùng rác thật không đổi: %s" % ("PASS" if not t else "FAIL " + "; ".join(t))); bad += bool(t)
        lines.append("== tổng: %d PASS, %d FAIL/lỗi" % (ok, bad))
        out = "\n".join(lines); open(os.path.join(self.q, "report.txt"), "w").write(out); print(out); return bad


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--app", required=True); ap.add_argument("--q", required=True); ap.add_argument("--shots", required=True)
    ap.add_argument("--phases", default="1,2,3,4,5"); a = ap.parse_args(); r = Run(a); r.lock()
    try:
        import fixtures
        if not os.path.exists(os.path.join(r.fx, "manifest.json")): fixtures.make_all(r.fx, 40)
        sh([sys.executable, os.path.join(LQ, "check_library.py"), "--snap-real-trash", os.path.join(r.q, "trash.json")])
        for ph in [int(x) for x in a.phases.split(",")]: r.phase(ph)
        return 1 if r.report() else 0
    finally:
        if r.app and r.app.poll() is None: r.app.terminate()
        if r.mock: r.mock.terminate()
        for w in r.disks: sh(["bash", os.path.join(LQ, "disk_image.sh"), "detach", w])
        getattr(r, "d5", None) and sh(["bash", os.path.join(LQ, "disk_image.sh"), "detach", r.d5])
        r.unlock()


if __name__ == "__main__": sys.exit(main())
