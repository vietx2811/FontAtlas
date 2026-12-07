#!/usr/bin/env bash
# Thử client QA "AI nhận đường dẫn/file" (UX/src-tauri/tests/qa/ai_mcp.py) với một server MCP giả (script thay cho `app --mcp`): đúng ref f_<blake3>_0 từ library.db,
# đúng dòng JSON-RPC, đọc lỗi (isError / JSON-RPC error), kiểm byte file nhận được, nguồn Adobe giả gắn rồi TRẢ LẠI (kể cả khi lỗi), age_share_log. Không mở app.
#   bash tools/ci/test_ai_mcp.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
Q="$PWD/UX/src-tauri/tests/qa"
exec python3 -I - "$Q" <<'PY'
import base64, json, os, shutil, sqlite3, subprocess, sys, tempfile
Q = sys.argv[1]; sys.path.insert(0, Q)
import b3
fail = 0
def check(name, got, want):
    global fail
    ok = got == want; fail += not ok
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else ": muốn %r, được %r" % (want, got)))
T = tempfile.mkdtemp(prefix="fa-aimcp.")
try:
    data = os.path.join(T, "d"); os.makedirs(data)
    font = os.path.join(T, "qa", "A", "x.ttf"); os.makedirs(os.path.dirname(font)); body = b"fake-font-bytes"; open(font, "wb").write(body)
    h = b3.blake3(body)
    c = sqlite3.connect(os.path.join(data, "library.db"))
    c.execute("create table files(file_id integer primary key, hash blob)"); c.execute("create table file_locations(location_id integer primary key, file_id integer, source_id integer, path text, missing integer)")
    c.execute("insert into files values(1, ?)", (h,)); c.execute("insert into file_locations values(1, 1, 7, ?, 0)", (os.path.realpath(font),)); c.commit(); c.close()
    u = sqlite3.connect(os.path.join(data, "user.db"))
    u.execute("create table sources(source_id integer primary key, kind text, name text, path text, enabled integer, created_at integer)")
    u.execute("create table ai_share_log(id integer primary key, ts integer, app text, kind text, bytes integer, license_class text)")
    u.execute("insert into ai_share_log values(1, 1000000, 'a', 'path', 0, null)"); u.execute("insert into ai_share_log values(2, 1000500, 'a', 'file', 5, null)"); u.commit(); u.close()
    log = os.path.join(T, "rpc.log")
    # Server giả: đọc từng dòng JSON-RPC, ghi lại; chế độ theo biến FAKE_MODE; khi Adobe (source_id != 7) trả adobe_managed như app thật.
    fake = os.path.join(T, "fake_app.py")
    open(fake, "w").write('''#!/usr/bin/env python3
import base64, json, os, sqlite3, sys
mode = os.environ.get("FAKE_MODE", "ok"); data = os.environ["FONTATLAS_DATA_DIR"]
for line in sys.stdin:
    m = json.loads(line); open(%r, "a").write(line)
    if m.get("method") == "initialize": print(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": {"protocolVersion": "2025-06-18", "capabilities": {}, "serverInfo": {"name": "f", "version": "1"}}}), flush=True)
    elif m.get("method") == "tools/call":
        sid = sqlite3.connect(os.path.join(data, "library.db")).execute("select source_id from file_locations").fetchone()[0]
        name, ref = m["params"]["name"], m["params"]["arguments"]["ref"]
        if sid != 7: r = {"isError": True, "structuredContent": {"code": "adobe_managed"}, "content": []}
        elif mode == "rpcerr": print(json.dumps({"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32602, "message": "x", "data": {"code": "unknown_ref"}}}), flush=True); continue
        elif mode == "off": r = {"isError": True, "structuredContent": {"code": "font_path_disabled"}, "content": []}
        elif name == "get_font_path": r = {"structuredContent": {"ref": ref, "path": "/p/x.ttf", "licenseClass": "open"}, "content": []}
        else:
            body = open(os.environ["FAKE_FILE"], "rb").read() if mode != "badbytes" else b"other"
            r = {"structuredContent": {"ref": ref, "bytes": len(body), "licenseClass": "open"}, "content": [{"type": "resource", "resource": {"uri": "u", "blob": base64.b64encode(body).decode()}}]}
        print(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": r}), flush=True)
''' % log)
    os.chmod(fake, 0o755)
    def run(spec, mode="ok"):
        env = dict(os.environ, FAKE_MODE=mode, FAKE_FILE=font)
        p = subprocess.run([sys.executable, "-I", os.path.join(Q, "ai_mcp.py"), fake, data, json.dumps(spec)], capture_output=True, text=True, env=env, timeout=60)
        return json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {"stderr": p.stderr[-300:]}
    ref = "f_%s_0" % h.hex()
    r = run({"mcp": "get_font_path", "app": "QA AI", "file": font})
    check("đường dẫn trả về", (r.get("ok"), r.get("path"), r.get("licenseClass")), (True, "/p/x.ttf", "open"))
    calls = [json.loads(l) for l in open(log)]
    check("initialize mang tên client", [c for c in calls if c.get("method") == "initialize"][0]["params"]["clientInfo"]["name"], "QA AI")
    tc = [c for c in calls if c.get("method") == "tools/call"][0]["params"]
    check("tools/call đúng ref từ library.db", (tc["name"], tc["arguments"]), ("get_font_path", {"ref": ref}))
    r = run({"mcp": "get_font_file", "file": font})
    check("file nhận được đúng byte", (r.get("ok"), r.get("fileOk"), r.get("bytes")), (True, True, len(body)))
    check("file sai byte bị phát hiện", run({"mcp": "get_font_file", "file": font}, "badbytes").get("fileOk"), False)
    check("tool báo lỗi (isError)", run({"mcp": "get_font_path", "file": font}, "off"), {"ok": False, "code": "font_path_disabled"})
    check("lỗi JSON-RPC lấy mã trong data", run({"mcp": "get_font_path", "file": font}, "rpcerr"), {"ok": False, "code": "unknown_ref"})
    check("file lạ báo từ client", run({"mcp": "get_font_path", "file": os.path.join(T, "qa", "A", "none.ttf")}).get("code"), "client_unknown_file")
    r = run({"mcp": "get_font_path", "file": font, "adobe": True})
    check("nguồn Adobe giả → adobe_managed", r, {"ok": False, "code": "adobe_managed"})
    src = sqlite3.connect(os.path.join(data, "user.db")).execute("select count(*) from sources").fetchone()[0]
    sid = sqlite3.connect(os.path.join(data, "library.db")).execute("select source_id from file_locations").fetchone()[0]
    check("nguồn giả được dọn, source_id trả lại", (src, sid), (0, 7))
    r = run({"mcp": "age_share_log", "seconds": 7200})
    ts = [x[0] for x in sqlite3.connect(os.path.join(data, "user.db")).execute("select ts from ai_share_log order by id")]
    check("age_share_log chỉ lùi dòng cũ nhất", (r.get("aged"), ts), (1, [1000000 - 7200, 1000500]))
finally:
    shutil.rmtree(T, ignore_errors=True)
sys.exit(1 if fail else 0)
PY
