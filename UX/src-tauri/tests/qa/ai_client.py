#!/usr/bin/env python3
"""Client thử cho "AI bật/tắt font" (MCP v2 M2): gửi một lệnh tới socket mcp.sock của app QA, giống `app --mcp` (ai_socket::send).
  python3 ai_client.py <thư mục dữ liệu> '<json>'      json: {"action":"activate|deactivate","app":"QA AI","files":["/abs/a.ttf",…],"scope":"session"}
In đúng một dòng JSON: {"ok":bool,"code":…,"outcome":…}. Chỉ nối vào socket của CHÍNH thư mục dữ liệu được đưa vào (đường dẫn tính y như app:
<dữ liệu>/mcp.sock nếu ≤100 byte, không thì /tmp/fontatlas-<uid>/<16 hex đầu của blake3(đường dẫn dữ liệu)>.sock); không bao giờ quét /tmp.
Hash font lấy từ library.db của thư mục dữ liệu đó (chỉ đọc). Không đụng thư viện/cấu hình AI thật."""
import json, os, socket, sqlite3, stat, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import b3

MAX_PATH = 100

def socket_path(data):
    p = os.path.join(data, "mcp.sock")
    if len(p.encode()) <= MAX_PATH: return p
    h = b3.blake3(data.encode()).hex()[:16]
    return "/tmp/fontatlas-%d/%s.sock" % (os.geteuid(), h)

def face_keys(data, files):
    c = sqlite3.connect("file:%s?mode=ro" % os.path.join(data, "library.db"), uri=True)
    out = []
    for f in files:
        rp = os.path.realpath(f)
        row = c.execute("SELECT f.hash FROM file_locations l JOIN files f USING(file_id) WHERE l.missing=0 AND l.path IN (?,?) LIMIT 1", (f, rp)).fetchone()
        if not row: raise KeyError(os.path.basename(f))
        out.append({"hashHex": bytes(row[0]).hex(), "faceIndex": 0})
    c.close()
    return out

def send(data, req, timeout=25):
    path = socket_path(data)
    try:
        m = os.lstat(path)
        if not stat.S_ISSOCK(m.st_mode) or m.st_uid != os.geteuid(): return {"ok": False, "code": "app_not_running"}
        s = socket.socket(socket.AF_UNIX); s.settimeout(timeout); s.connect(path)
    except OSError: return {"ok": False, "code": "app_not_running"}
    s.sendall((json.dumps({"op": "ai", "req": req}) + "\n").encode())
    buf = b""
    while not buf.endswith(b"\n"):
        d = s.recv(65536)
        if not d: break
        buf += d
    s.close()
    return json.loads(buf)

def main(argv):
    data, spec = os.path.abspath(argv[1]), json.loads(argv[2])
    try: faces = face_keys(data, spec.get("files", []))
    except KeyError as e: print(json.dumps({"ok": False, "code": "client_unknown_file", "file": str(e.args[0])})); return 0
    req = {"action": spec["action"], "app": spec.get("app", "QA AI"), "faces": faces}
    if spec.get("scope"): req["scope"] = spec["scope"]
    print(json.dumps(send(data, req)))
    return 0

if __name__ == "__main__": sys.exit(main(sys.argv))
