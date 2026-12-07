#!/usr/bin/env bash
# Thử client QA "AI bật/tắt font" (UX/src-tauri/tests/qa/ai_client.py + ai_watch.py) với một socket giả: đúng dòng JSON gửi đi, đúng hash BLAKE3 từ library.db,
# đúng đường socket (ngắn: <dữ liệu>/mcp.sock; dài: /tmp/fontatlas-<uid>/<16 hex blake3 đường dẫn>.sock), từ chối file ngoài thư mục QA. Không mở app.
#   bash tools/ci/test_ai_client.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
Q="$PWD/UX/src-tauri/tests/qa"
exec python3 -I - "$Q" <<'PY'
import json, os, shutil, socket, sqlite3, subprocess, sys, tempfile, threading, time
Q = sys.argv[1]; sys.path.insert(0, Q)
import b3, ai_client
fail = 0
def check(name, got, want):
    global fail
    ok = got == want; fail += not ok
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else ": muốn %r, được %r" % (want, got)))
T = tempfile.mkdtemp(prefix="fa-aicl.")
try:
    data = os.path.join(T, "d"); os.makedirs(data)
    font = os.path.join(T, "qa", "A", "x.ttf"); os.makedirs(os.path.dirname(font)); open(font, "wb").write(b"fake-font-bytes")
    h = b3.blake3(b"fake-font-bytes")
    c = sqlite3.connect(os.path.join(data, "library.db"))
    c.execute("create table files(file_id integer primary key, hash blob)"); c.execute("create table file_locations(file_id integer, path text, missing integer)")
    c.execute("insert into files values(1, ?)", (h,)); c.execute("insert into file_locations values(1, ?, 0)", (os.path.realpath(font),)); c.commit(); c.close()
    check("đường socket ngắn", ai_client.socket_path(data), os.path.join(data, "mcp.sock"))
    long = os.path.join(T, "x" * 90, "d"); os.makedirs(long)
    lp = ai_client.socket_path(long)
    check("đường socket dài → dự phòng /tmp/fontatlas-<uid>/<16 hex>.sock", (os.path.dirname(lp) == "/tmp/fontatlas-%d" % os.getuid(), len(os.path.basename(lp)), lp.endswith(".sock")), (True, 21, True))
    check("khoá face lấy từ library.db", ai_client.face_keys(data, [font]), [{"hashHex": h.hex(), "faceIndex": 0}])
    # socket giả: ghi lại dòng nhận được, trả kết quả.
    sp = os.path.join(data, "mcp.sock"); seen = []
    srv = socket.socket(socket.AF_UNIX); srv.bind(sp); srv.listen(2)
    def serve():
        for _ in range(1):
            cn, _ = srv.accept(); line = b""
            while not line.endswith(b"\n"): line += cn.recv(4096)
            seen.append(json.loads(line)); cn.sendall(json.dumps({"ok": True, "outcome": {"logId": 1, "done": [{"hashHex": h.hex(), "faceIndex": 0}], "undoUntil": 1}}).encode() + b"\n"); cn.close()
    th = threading.Thread(target=serve); th.start()
    p = subprocess.run([sys.executable, "-I", os.path.join(Q, "ai_client.py"), data, json.dumps({"action": "activate", "app": "QA AI", "files": [font], "scope": "session"})], capture_output=True, text=True)
    th.join(5)
    check("client in kết quả của app", json.loads(p.stdout)["ok"], True)
    check("dòng gửi đi đúng khuôn của ai_socket", seen[0], {"op": "ai", "req": {"action": "activate", "app": "QA AI", "faces": [{"hashHex": h.hex(), "faceIndex": 0}], "scope": "session"}})
    p = subprocess.run([sys.executable, "-I", os.path.join(Q, "ai_client.py"), data, json.dumps({"action": "activate", "files": [font + ".nope"]})], capture_output=True, text=True)
    check("file lạ → client_unknown_file", json.loads(p.stdout.strip().splitlines()[-1])["code"], "client_unknown_file")
    os.unlink(sp)
    p = subprocess.run([sys.executable, "-I", os.path.join(Q, "ai_client.py"), data, json.dumps({"action": "activate", "files": [font]})], capture_output=True, text=True)
    check("không có socket → app_not_running", json.loads(p.stdout.strip().splitlines()[-1])["code"], "app_not_running")
    # ai_watch: từ chối file ngoài thư mục QA, ghi ack
    u = sqlite3.connect(os.path.join(data, "user.db")); u.execute("create table settings(key text primary key, value text)")
    u.execute("insert into settings values('ui.qareq.ai.1', ?)", (json.dumps({"action": "activate", "files": ["/etc/hosts"]}),)); u.commit(); u.close()
    w = subprocess.Popen([sys.executable, "-I", os.path.join(Q, "ai_watch.py"), data, os.path.join(T, "qa"), str(os.getpid())])
    ack = None
    for _ in range(40):
        time.sleep(0.25); c = sqlite3.connect(os.path.join(data, "user.db")); r = c.execute("select value from settings where key='ui.qaack.ai.1'").fetchone(); c.close()
        if r: ack = json.loads(r[0]); break
    w.kill(); w.wait()
    check("ai_watch từ chối file ngoài thư mục QA", ack and ack["code"], "client_exception")
finally:
    shutil.rmtree(T, ignore_errors=True)
sys.exit(1 if fail else 0)
PY
