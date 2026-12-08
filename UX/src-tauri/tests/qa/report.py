"""In kết quả native QA từ các dòng JSON (stdin, theo thứ tự ghi). Thoát 1 nếu có bước đỏ hoặc không tới bước "done".

Môi trường: bước env-screen ghi kích thước cửa sổ. Cửa sổ thấp hơn 900 điểm hoặc màn hình không phải @2x thì in dòng "ENV: …"
(các ca kéo thả, chụp ảnh được viết cho 1400×920 @2x). Mặc định chỉ cảnh báo; FONTATLAS_QA_STRICT_ENV=1 thì tính là đỏ.
"""
import json
import os
import sys

MIN_HEIGHT, MIN_DPR = 900, 2

fail = 0
seen = set()
env = None
for line in sys.stdin:
    d = json.loads(line)
    fail += not d["ok"]
    print("OK  " if d["ok"] else "FAIL", "%4ss" % d.get("t", "?"), d["step"],
          "" if d["ok"] else json.dumps(d.get("detail"), ensure_ascii=False)[:600])
    seen.add(d["step"])
    if d["step"] == "env-screen":
        e = d.get("detail") or {}
        if e.get("h", 0) < MIN_HEIGHT or e.get("dpr", 0) < MIN_DPR:
            env = e
            print("ENV: màn hình nhỏ — cửa sổ %s×%s @%sx (cần cao ≥ %d, @%dx)"
                  % (e.get("w"), e.get("h"), e.get("dpr"), MIN_HEIGHT, MIN_DPR))
if "done" not in seen:
    print("FAIL    ?s done (script không chạy tới bước cuối — QA dừng sớm, app treo hoặc hết 15 phút)")
    fail += 1
if env is not None and fail:
    print("ENV: các bước đỏ ở trên có thể do màn hình; trả độ phân giải thường rồi chạy lại trước khi điều tra mã")
if env is not None and os.environ.get("FONTATLAS_QA_STRICT_ENV") == "1":
    print("FAIL    ?s env-screen (FONTATLAS_QA_STRICT_ENV=1)")
    fail += 1
sys.exit(1 if fail else 0)
