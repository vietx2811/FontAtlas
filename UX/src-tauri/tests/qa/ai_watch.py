#!/usr/bin/env python3
"""Cầu nối cho QA "AI bật/tắt font": trang QA không mở được socket Unix, nên ghi yêu cầu vào settings (`ui.qareq.ai.<id>` = JSON của ai_client.py);
tiến trình này (chạy nền từ run.sh) đọc user.db CHỈ ĐỌC, gọi ai_client.py cho từng yêu cầu mới, rồi ghi kết quả vào `ui.qaack.ai.<id>`.
  python3 ai_watch.py <thư mục dữ liệu QA> <thư mục QA> <pid app> [<đường dẫn app cho --mcp>]
Chỉ nhận file nằm dưới thư mục QA (fixture), chỉ gửi tới socket của thư mục dữ liệu QA. Dừng khi app thoát."""
import json, os, sqlite3, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
data, qa, pid = sys.argv[1], os.path.realpath(sys.argv[2]), int(sys.argv[3])
app = sys.argv[4] if len(sys.argv) > 4 else None   # bản debug đang QA: `app --mcp` cho các bước gửi đường dẫn/file (ai_mcp.py)
done = set()
def alive():
    try: os.kill(pid, 0); return True
    except OSError: return False
def rows():
    try:
        c = sqlite3.connect("file:%s?mode=ro" % os.path.join(data, "user.db"), uri=True, timeout=2)
        r = c.execute("select key, value from settings where key like 'ui.qareq.ai.%'").fetchall(); c.close(); return r
    except sqlite3.Error: return []
def ack(key, val):
    for _ in range(40):
        try:
            c = sqlite3.connect(os.path.join(data, "user.db"), timeout=5)
            c.execute("insert or replace into settings(key,value) values(?,?)", (key, json.dumps(val))); c.commit(); c.close(); return
        except sqlite3.Error: time.sleep(0.25)
def handle(key, val):
    try:
        spec = json.loads(val)
        if "mcp" in spec:
            if not app: raise ValueError("thiếu đường dẫn app")
            if "file" in spec and not os.path.realpath(spec["file"]).startswith(qa + os.sep): raise ValueError("file ngoài thư mục QA")
            p = subprocess.run([sys.executable, "-I", os.path.join(HERE, "ai_mcp.py"), app, data, val], capture_output=True, text=True, timeout=120)
            res = json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {"ok": False, "code": "client_failed", "err": p.stderr[-200:]}
            ack("ui.qaack.ai." + key.rsplit(".", 1)[1], res); return
        if spec.get("action") not in ("activate", "deactivate"): raise ValueError("action")
        if not all(os.path.realpath(f).startswith(qa + os.sep) for f in spec.get("files", [])): raise ValueError("file ngoài thư mục QA")
        p = subprocess.run([sys.executable, "-I", os.path.join(HERE, "ai_client.py"), data, val], capture_output=True, text=True, timeout=60)
        res = json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {"ok": False, "code": "client_failed", "err": p.stderr[-200:]}
    except Exception as e: res = {"ok": False, "code": "client_exception", "err": str(e)[:200]}
    ack("ui.qaack.ai." + key.rsplit(".", 1)[1], res)
while alive():
    for k, v in rows():
        if k not in done: done.add(k); handle(k, v)
    time.sleep(0.4)
