"""In kết quả native QA từ các dòng JSON (stdin, theo thứ tự ghi). Thoát 1 nếu có bước đỏ hoặc không tới bước "done".

Môi trường: bước env-screen ghi kích thước cửa sổ. Cửa sổ thấp hơn 900 điểm hoặc màn hình không phải @2x thì in dòng "ENV: …"
(các ca kéo thả, chụp ảnh được viết cho 1400×920 @2x). Mặc định chỉ cảnh báo; FONTATLAS_QA_STRICT_ENV=1 thì tính là đỏ.
Bước hỏng mà detail có "windowEnv" (update_flow.js: cửa sổ bị che/mất focus nên không kiểm được giao diện) in "ENV", không tính là đỏ; nếu
ngoài ENV không còn lỗi nào thì thoát 3 (không kết luận, KHÔNG phải xanh).
Bản ghi env-retry (bước hỏng lúc cửa sổ mất focus/bị che/đổi cỡ, đã kích hoạt lại và thử một lần) được đếm riêng; kết quả đỏ/xanh vẫn là
của chính bước đó. FONTATLAS_QA_FRONT_LOG: file "giây<TAB>tên app đang trước" do run.sh ghi.
"""
import json
import os
import sys

MIN_HEIGHT, MIN_DPR = 900, 2


def front_app(at):
    path = os.environ.get("FONTATLAS_QA_FRONT_LOG")
    name = None
    if path and at and os.path.exists(path):
        for row in open(path, encoding="utf-8", errors="replace"):
            sec, _, app = row.rstrip("\n").partition("\t")
            if sec.isdigit() and int(sec) <= at:
                name = app
    return name


fail = 0
blocked = 0
seen = set()
env = None
retries = 0
for line in sys.stdin:
    d = json.loads(line)
    window_env = d["detail"].get("windowEnv") if isinstance(d.get("detail"), dict) else None
    if window_env and not d["ok"]:
        blocked += 1
        seen.add(d["step"])
        print("ENV ", "%4ss" % d.get("t", "?"), d["step"], "không kết luận (%s)" % ", ".join(window_env),
              json.dumps(d["detail"].get("value"), ensure_ascii=False)[:400])
        continue
    fail += not d["ok"]
    if d["step"] in ("env-focus", "env-retry", "env-activate") and d["ok"]:
        e = d.get("detail") or {}
        if d["step"] != "env-focus":
            retried = d["step"] == "env-retry"
            retries += retried
            app = front_app(e.get("at"))
            print("ENV: %s %s — %s%s" % ("thử lại" if retried else "kích hoạt lại cửa sổ trước", e.get("step"),
                                         ", ".join(e.get("reasons") or []), " (app trước: %s)" % app if app else ""))
        continue
    print("OK  " if d["ok"] else "FAIL", "%4ss" % d.get("t", "?"), d["step"],
          json.dumps(d.get("detail"), ensure_ascii=False)[:600] if (not d["ok"] or d["step"] in ("env-timing", "sidebar-context-menu-tooltips", "tooltip-before-esc")) else "")
    seen.add(d["step"])
    if d["step"] == "env-screen":
        e = d.get("detail") or {}
        if e.get("h", 0) < MIN_HEIGHT or e.get("dpr", 0) < MIN_DPR:
            env = e
            print("ENV: màn hình nhỏ — cửa sổ %s×%s @%sx (cần cao ≥ %d, @%dx)"
                  % (e.get("w"), e.get("h"), e.get("dpr"), MIN_HEIGHT, MIN_DPR))
print("ENV-retry: %d bước" % retries)
front = os.environ.get("FONTATLAS_QA_FRONT_LOG")
if front and os.path.exists(front):
    rows = open(front, encoding="utf-8", errors="replace").read().splitlines()
    locked = sum(r.endswith("\tloginwindow") for r in rows)
    if locked:
        print("ENV: màn hình khoá trong lượt QA (%d/%d lần ghi) — WebView không vẽ khung hình, bước cần toast/focus có thể đỏ" % (locked, len(rows)))
if not any(x == "done" or x.startswith("done-") for x in seen):  # done-<ca>: các pha của update_e2e.sh
    if blocked and not fail:
        print("ENV     ?s done (script dừng sớm vì cửa sổ bị che/mất focus)")
    else:
        print("FAIL    ?s done (script không chạy tới bước cuối — QA dừng sớm, app treo hoặc hết 15 phút)")
        fail += 1
if env is not None and fail:
    print("ENV: các bước đỏ ở trên có thể do màn hình; trả độ phân giải thường rồi chạy lại trước khi điều tra mã")
if env is not None and os.environ.get("FONTATLAS_QA_STRICT_ENV") == "1":
    print("FAIL    ?s env-screen (FONTATLAS_QA_STRICT_ENV=1)")
    fail += 1
sys.exit(1 if fail else 3 if blocked else 0)
