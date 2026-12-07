#!/usr/bin/env python3
"""Client thử cho "AI nhận đường dẫn/file font" (MCP v2 feat/mcp-share): chạy `app --mcp` (server MCP qua stdio) của CHÍNH bản debug đang QA, với
FONTATLAS_DATA_DIR = thư mục dữ liệu QA, rồi gọi get_font_path / get_font_file như một AI app thật (JSON-RPC theo dòng).
  python3 ai_mcp.py <app> <dữ liệu QA> '<json>'
  json: {"mcp":"get_font_path|get_font_file","app":"QA AI","file":"/abs/fixture.ttf","adobe":false}
        {"mcp":"age_share_log","seconds":7200}     (lùi giờ của dòng ai_share_log CŨ NHẤT: để thử "xoá nhật ký giữ dòng < 1 giờ")
  adobe=true: tạm gắn dòng vị trí của file đó vào một nguồn Adobe Fonts GIẢ (user.db của dữ liệu QA), gọi, rồi trả lại nguồn cũ (finally).
In đúng một dòng JSON: {"ok":bool,"code":…,"path":…,"bytes":n,"fileOk":bool,"licenseClass":…}. Chỉ dữ liệu QA tạm; không chạm thư viện/cấu hình AI thật."""
import base64, json, os, sqlite3, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

def face_ref(data, f):
    c = sqlite3.connect("file:%s?mode=ro" % os.path.join(data, "library.db"), uri=True)
    rp = os.path.realpath(f)
    row = c.execute("SELECT f.hash FROM file_locations l JOIN files f USING(file_id) WHERE l.missing=0 AND l.path IN (?,?) LIMIT 1", (f, rp)).fetchone()
    c.close()
    if not row: raise KeyError(os.path.basename(f))
    return "f_%s_0" % bytes(row[0]).hex()

def rpc(app, data, client, tool, ref):
    env = dict(os.environ, FONTATLAS_DATA_DIR=data)
    p = subprocess.Popen([app, "--mcp"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, text=True)
    def send(o): p.stdin.write(json.dumps(o) + "\n"); p.stdin.flush()
    def recv(want):
        end = time.time() + 40
        while time.time() < end:
            line = p.stdout.readline()
            if not line: return None
            try: m = json.loads(line)
            except ValueError: continue
            if m.get("id") == want: return m
        return None
    try:
        send({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": client, "version": "1"}}})
        if recv(1) is None: return {"ok": False, "code": "mcp_no_init"}
        send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        send({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": tool, "arguments": {"ref": ref}}})
        m = recv(2)
        return m if m is not None else {"ok": False, "code": "mcp_no_reply"}
    finally:
        try: p.stdin.close()
        except OSError: pass
        try: p.wait(timeout=5)
        except subprocess.TimeoutExpired: p.kill()

def digest(m, file):
    if "ok" in m and "jsonrpc" not in m: return m
    if "error" in m:
        d = m["error"].get("data") or {}
        return {"ok": False, "code": d.get("code") or m["error"].get("message", "rpc_error")}
    r = m.get("result") or {}
    sc = r.get("structuredContent") or {}
    if r.get("isError"): return {"ok": False, "code": sc.get("code", "tool_error")}
    out = {"ok": True, "path": sc.get("path"), "bytes": sc.get("bytes"), "licenseClass": sc.get("licenseClass")}
    blob = next((c.get("resource", {}).get("blob") for c in r.get("content", []) if c.get("type") == "resource"), None)
    if blob is not None:
        got = base64.b64decode(blob)
        out["fileOk"] = got == open(file, "rb").read() and len(got) == sc.get("bytes")
    return out

def with_adobe(data, file, fn):
    u = sqlite3.connect(os.path.join(data, "user.db"), timeout=10)
    cur = u.execute("INSERT INTO sources(kind,name,path,enabled,created_at) VALUES('adobe_fonts','QA Adobe Fonts (giả)',NULL,0,?)", (int(time.time()),))
    sid = cur.lastrowid; u.commit()
    lib = os.path.join(data, "library.db"); rp = os.path.realpath(file)
    l = sqlite3.connect(lib, timeout=10)
    old = l.execute("SELECT location_id, source_id FROM file_locations WHERE path IN (?,?)", (file, rp)).fetchall()
    try:
        l.execute("UPDATE file_locations SET source_id=? WHERE path IN (?,?)", (sid, file, rp)); l.commit()
        return fn()
    finally:
        for loc, s in old: l.execute("UPDATE file_locations SET source_id=? WHERE location_id=?", (s, loc))
        l.commit(); l.close()
        u.execute("DELETE FROM sources WHERE source_id=?", (sid,)); u.commit(); u.close()

def main(argv):
    app, data, spec = argv[1], os.path.abspath(argv[2]), json.loads(argv[3])
    if spec["mcp"] == "age_share_log":
        u = sqlite3.connect(os.path.join(data, "user.db"), timeout=10)
        n = u.execute("UPDATE ai_share_log SET ts = ts - ? WHERE id = (SELECT MIN(id) FROM ai_share_log)", (int(spec.get("seconds", 7200)),)).rowcount
        u.commit(); u.close(); print(json.dumps({"ok": True, "aged": n})); return 0
    if spec["mcp"] not in ("get_font_path", "get_font_file"): print(json.dumps({"ok": False, "code": "client_bad_tool"})); return 0
    file = spec["file"]
    try: ref = face_ref(data, file)
    except KeyError as e: print(json.dumps({"ok": False, "code": "client_unknown_file", "file": str(e.args[0])})); return 0
    call = lambda: digest(rpc(app, data, spec.get("app", "QA AI"), spec["mcp"], ref), file)
    print(json.dumps(with_adobe(data, file, call) if spec.get("adobe") else call()))
    return 0

if __name__ == "__main__": sys.exit(main(sys.argv))
