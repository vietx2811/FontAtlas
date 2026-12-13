#!/usr/bin/env bash
# CI trên máy Mac của dự án, là cổng DUY NHẤT: hook pre-push đòi note xanh của script này cho dev/mvp, main.
# (.github/workflows/ci.yml chỉ còn chạy tay.)
#
#   bash tools/ci/local_ci.sh [ref] [--full] [--no-qa] [--qa-only] [--no-cache] [--print-keys] [--no-wait] [--priority]
#   bash tools/ci/local_ci.sh --status
#
# - ref mặc định là dev/mvp. Kiểm đúng commit đã commit (checkout sạch trong ~/.fontatlas-ci/worktree-shared),
#   không bao giờ kiểm cây đang sửa dở.
# - Chế độ light (MẶC ĐỊNH): npm ci + vite build, tsc, vitest, notices, qa-prep-test, install-test, dmg-test, update-test, tauri debug build, QA trên app native thật
#   (bản debug, dữ liệu tạm). KHÔNG chạy cargo test, bindings-drift, clippy (chỉ có ở --full).
# - --full: thêm cargo test --workspace (sinh lại bindings và bắt lệch) và clippy -D warnings. Bắt buộc cho main; dùng khi đổi mã Rust.
# - Rust build vào cache dùng chung CARGO_TARGET_DIR=$FONTATLAS_CARGO_TARGET (mặc định ~/.fontatlas-ci/cargo-target-shared).
#   Cấu hình riêng của máy (không commit): ~/.fontatlas-ci/env, được nạp nếu có và chưa đặt FONTATLAS_CI_HOME; đặt ở đó các ổ đĩa muốn dùng.
#   Bundle debug được chép về thư mục riêng của CI (UX/src-tauri/target của checkout CI là symlink tới đó; FONTATLAS_CI_BUNDLE_HOME để đổi)
#   và kiểm là đúng do checkout CI build, vì phiên khác có thể ghi đè bundle trong cache dùng chung.
# - Kết quả: ~/.fontatlas-ci/runs/<sha>/ (log từng bước + summary.json) và git note ở refs/notes/ci.
#   Hook pre-push (tools/ci/install_hook.sh) đọc note này để chặn push dev/mvp và main chưa xanh.
# - Hàng đợi FIFO (mặc định --wait): mỗi lần chạy lấy một vé ~/.fontatlas-ci/queue/<Q|P><thời gian>-<pid>-<ref>, chỉ chạy khi vé đứng đầu
#   và khoá rảnh. Vé của tiến trình đã chết tự bị dọn. --no-wait: gặp khoá bận thì thoát mã 3 (hành vi cũ). --status: in hàng đợi.
#   --qa-only: chỉ chạy lại native QA trên bundle debug ĐÃ build của đúng SHA (từ chối nếu bundle không khớp); cũng đi qua hàng đợi/khoá,
#   không ghi git note. Native QA (run.sh) từ chối chạy ngoài local_ci hoặc khi bundle không khớp SHA.
#   Cache kết quả PASS theo hash NỘI DUNG đầu vào (Rust: UX/src-tauri trừ tests/qa/ + UX/bindings + rustc; frontend: UX trừ src-tauri + node):
#   trùng hash với một lượt đã PASS thì bước đó in "SKIP (cache <sha>)", ghi vào git note. Native QA và vite-build luôn chạy. --no-cache ép
#   chạy đủ (dùng khi phát hành). --print-keys in các khoá hash rồi thoát.
#   --priority (chỉ Lead, cần FONTATLAS_CI_PRIORITY=1) xếp vé đứng trước mọi vé thường.
#   --cancel <pid|tên-vé>: dừng một vé đang chờ hoặc lượt đang chạy (chỉ nhận pid của vé/khoá local_ci; gửi SIGTERM, tiến trình tự dọn vé và
#   dừng các tiến trình con của nó). SIGTERM/SIGINT gửi thẳng vào local_ci cũng dừng ngay cả khi đang chờ hàng hoặc đang chạy một bước.
# - Không đụng thư viện thật: QA dùng FONTATLAS_DATA_DIR tạm, chỉ chạy bản debug.
set -uo pipefail

REF="dev/mvp"; MODE=light; QA=1; WAIT=1; PRIO=0; STATUS=0; QAONLY=0; CACHE=1; PRINTKEYS=0; CANCEL=""; EXPECT=""
for a in "$@"; do
  if [ "$EXPECT" = cancel ]; then CANCEL="$a"; EXPECT=""; continue; fi
  case "$a" in
    --cancel) EXPECT=cancel ;;
    --full) MODE=full ;;
    --light) MODE=light ;;
    --no-qa) QA=0 ;;
    --qa-only) QAONLY=1 ;;
    --no-cache) CACHE=0 ;;
    --print-keys) PRINTKEYS=1 ;;
    --wait) WAIT=1 ;;
    --no-wait) WAIT=0 ;;
    --priority) PRIO=1 ;;
    --status) STATUS=1 ;;
    -h|--help) sed -n '2,29p' "$0"; exit 0 ;;
    *) REF="$a" ;;
  esac
done

# Cấu hình riêng của máy (đường dẫn ổ đĩa…) nằm ngoài repo. Test đặt FONTATLAS_CI_HOME nên không bao giờ nạp nó.
if [ -z "${FONTATLAS_CI_HOME:-}" ] && [ -f "$HOME/.fontatlas-ci/env" ]; then . "$HOME/.fontatlas-ci/env"; fi
CI="${FONTATLAS_CI_HOME:-$HOME/.fontatlas-ci}"
LOCK="$CI/lock"; QUEUE="$CI/queue"
mkdir -p "$CI/runs" "$QUEUE"

alive() { [ -n "$1" ] && kill -0 "$1" 2>/dev/null; }
ticket_pid() { local b="${1##*/}"; b="${b#*-}"; echo "${b%%-*}"; }   # <Q|P><thời gian>-<pid>-<ref>
# Dọn vé của tiến trình đã chết và khoá mồ côi (pid trong khoá không còn sống).
reap() {
  local t
  for t in "$QUEUE"/*; do [ -e "$t" ] || continue; alive "$(ticket_pid "$t")" || rm -f "$t"; done
  if [ -d "$LOCK" ]; then
    local lp; lp="$(cat "$LOCK/pid" 2>/dev/null)"
    [ -n "$lp" ] && ! alive "$lp" && rm -rf "$LOCK"
  fi
}
queue_list() { ls -1 "$QUEUE" 2>/dev/null | LC_ALL=C sort; }

if [ -n "$CANCEL" ]; then
  reap
  pid=""
  if [[ "$CANCEL" =~ ^[0-9]+$ ]]; then pid="$CANCEL"
  else for t in "$QUEUE"/*; do [ -e "$t" ] || continue; case "${t##*/}" in *"$CANCEL"*) pid="$(ticket_pid "$t")"; break ;; esac; done
  fi
  [ -n "$pid" ] || { echo "không thấy vé nào khớp '$CANCEL' (xem: bash tools/ci/local_ci.sh --status)"; exit 2; }
  ok=0; for t in "$QUEUE"/*; do [ -e "$t" ] && [ "$(ticket_pid "$t")" = "$pid" ] && ok=1; done
  [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$pid" ] && ok=1
  [ $ok = 1 ] || { echo "pid $pid không phải vé hay khoá của local_ci: không gửi tín hiệu"; exit 2; }
  kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 20); do alive "$pid" || break; sleep 1; done
  if alive "$pid"; then echo "pid $pid vẫn còn sống sau 20 s"; exit 1; fi
  reap; echo "đã dừng pid $pid"; exit 0
fi

if [ $STATUS = 1 ]; then
  reap
  python3 - "$CI" "$QUEUE" "$LOCK" <<'PY'
import glob, json, os, statistics, sys, time
ci, queue, lock = sys.argv[1:]
fmt = lambda s: "%dh%02dm" % (s // 3600, s % 3600 // 60) if s >= 3600 else "%dm%02ds" % (s // 60, s % 60)
# Ước lượng: trung vị thời gian của các lượt đủ (có QA) gần đây nhất; chỉ là gợi ý, máy tải nặng có thể gấp đôi.
runs = sorted([f for f in glob.glob(ci + "/runs/*/summary.json") if "." not in os.path.basename(os.path.dirname(f))], key=os.path.getmtime, reverse=True)
secs = []
for f in runs[:12]:
    try:
        d = json.load(open(f))
        if d.get("qa") and d.get("seconds"): secs.append(d["seconds"])
    except Exception: pass
est = int(statistics.median(secs)) if secs else None
now = time.time(); wait = 0
if os.path.isdir(lock):
    pid = open(lock + "/pid").read().strip() if os.path.exists(lock + "/pid") else "?"
    info = open(lock + "/info").read().split() if os.path.exists(lock + "/info") else []
    if len(info) >= 3:
        el = int(now - int(info[0])); left = max(est - el, 0) if est else None
        print("đang chạy: pid %s · %s (%s) · đã %s%s" % (pid, info[1], info[2][:9], fmt(el), " · còn ~" + fmt(left) if left is not None else ""))
        wait = left or 0
    else: print("đang chạy: pid %s" % pid)
else: print("khoá rảnh")
names = sorted(os.listdir(queue))
for i, t in enumerate(names, 1):
    ns = int(t[1:21]); pid = t.split("-")[1]; ref = t.split("-", 2)[2]
    print("%2d. %s%s · %s · pid %s · chờ %s · ước lượng bắt đầu sau ~%s" % (i, ref, " [PRIORITY]" if t[0] == "P" else "", time.strftime("%H:%M", time.localtime(ns / 1e9)), pid, fmt(int(now - ns / 1e9)), fmt(int(wait)) if est or wait else "?"))
    if est: wait += est
if not names: print("hàng đợi trống")
if est: print("(ước lượng một lượt đủ ~%s, trung vị %d lượt gần nhất)" % (fmt(est), len(secs)))
PY
  exit 0
fi

REPO="$(git rev-parse --path-format=absolute --git-common-dir)" || exit 2
WT="$CI/worktree-shared"   # khác $CI/worktree của bản cũ: nhánh chưa có chế độ light chạy song song không đụng symlink target của nhau

# Ref được giải trong worktree của NGƯỜI GỌI (HEAD là HEAD của worktree này, không phải của checkout chính); ref rỗng là lỗi.
[ -n "$REF" ] || { echo "ref rỗng: truyền tên nhánh hoặc SHA (vd: bash tools/ci/local_ci.sh <sha>)"; exit 2; }
git -C "$PWD" rev-parse --git-dir >/dev/null 2>&1 || { echo "chạy local_ci.sh từ trong một worktree của repo (cwd: $PWD)"; exit 2; }
SHA="$(git -C "$PWD" rev-parse --verify "$REF^{commit}")" || { echo "không tìm thấy ref: $REF"; exit 2; }
echo "local CI: ref '$REF' → $SHA · worktree $(git -C "$PWD" rev-parse --show-toplevel) · nhánh $(git -C "$PWD" symbolic-ref --short -q HEAD || echo '(detached)')" >&2
TREE="$(git --git-dir="$REPO" rev-parse "$SHA^{tree}")"
SHORT="${SHA:0:9}"

# Khoá cache theo nội dung: hash (đường dẫn + blob) của đúng phần đầu vào, không phụ thuộc commit.
tree_hash() { local ex="$1"; shift; git --git-dir="$REPO" ls-tree -r "$SHA" -- "$@" | { if [ -n "$ex" ]; then grep -Ev "$ex"; else cat; fi; } | shasum | cut -c1-16; }
# Đầu vào NGOÀI UX/src-tauri mà test Rust đọc: docs/team/eval (include_str!/đọc lúc chạy trong fontatlas-eval), UX/bindings (so với bindings sinh ra),
# UX/python-sidecar và UX/binaries (tests/config.rs khẳng định chúng không tồn tại). test_cache.sh có chốt cảnh báo khi xuất hiện đường dẫn ngoài mới.
# Phiên bản công cụ lấy trong UX/src-tauri (rust-toolchain.toml ghim bản rustc ở đó).
compute_keys() {
  local tc fe; tc="$(cd "${1:-$PWD}/UX/src-tauri" 2>/dev/null && { rustc -V; cargo -V; cargo clippy -V; } 2>&1 | shasum | cut -c1-8)"
  fe="$( { node -v; npm -v; } 2>&1 | shasum | cut -c1-8)"
  local tauri; tauri="$(cargo tauri -V 2>&1 | shasum | cut -c1-8)"
  RUST_KEY="$(tree_hash $'\tUX/src-tauri/tests/qa/|\tUX/src-tauri/resources/THIRD-PARTY-NOTICES.txt' UX/src-tauri UX/bindings UX/public/fonts docs/team/eval UX/python-sidecar UX/binaries)-$tc"
  # Frontend còn đọc 3 file trong src-tauri (fixture face_row.json, Cargo.toml, tauri.conf.json): đưa vào khoá frontend.
  FRONT_KEY="$(tree_hash $'\tUX/src-tauri/' UX)$(tree_hash '' UX/src-tauri/Cargo.toml UX/src-tauri/tauri.conf.json UX/src-tauri/crates/fontatlas-store/tests/fixtures/face_row.json)-$fe"
  # Test frontend đọc thẳng nhiều file trong src-tauri (main_flows.js, pairing.rs, suggest_pair.rs, fontatlas-store/src…): khoá vitest gồm cả src-tauri, khoá RIÊNG cho vitest, để sửa kịch bản QA chạy lại vitest mà KHÔNG build lại bundle (BUNDLE_KEY dùng FRONT_KEY).
  VITEST_KEY="$(printf %s "$FRONT_KEY$(tree_hash '' UX/src-tauri)" | shasum | cut -c1-16)"
  # THIRD-PARTY-NOTICES.txt chỉ là văn bản (cargo-test/clippy không đọc) nên không nằm trong RUST_KEY, nhưng nó được đóng vào .app → vào khoá bundle.
  BUNDLE_KEY="$(printf %s "$RUST_KEY$FRONT_KEY$tauri$(tree_hash '' UX/src-tauri/resources/THIRD-PARTY-NOTICES.txt)" | shasum | cut -c1-16)"
}
compute_keys "$(git rev-parse --show-toplevel 2>/dev/null)"
if [ $PRINTKEYS = 1 ]; then echo "rust=$RUST_KEY"; echo "front=$FRONT_KEY"; echo "vitest=$VITEST_KEY"; echo "bundle=$BUNDLE_KEY"; exit 0; fi

# Một lần chạy một lúc: target/ và node_modules dùng chung. Hàng đợi FIFO giữ thứ tự giữa các lần chạy.
if [ $PRIO = 1 ] && [ "${FONTATLAS_CI_PRIORITY:-}" != 1 ]; then echo "--priority chỉ dành cho Lead (đặt FONTATLAS_CI_PRIORITY=1)"; exit 2; fi
TICKET=""
cleanup() { [ -n "${SAMPLER_PID:-}" ] && kill "$SAMPLER_PID" 2>/dev/null; [ -n "$TICKET" ] && rm -f "$TICKET"; if [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ]; then rm -rf "$LOCK"; fi; }
trap cleanup EXIT
# Dừng cây tiến trình con của chính script này (theo cha-con, không theo tên), rồi thoát. Bash chỉ chạy trap sau khi lệnh foreground xong,
# nên mọi chỗ chờ (hàng đợi, bước CI) chạy lệnh nền rồi `wait` để tín hiệu có hiệu lực ngay.
kill_tree() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$c"; done; kill "$1" 2>/dev/null; return 0; }
on_signal() { trap '' INT TERM; echo "nhận tín hiệu dừng: dọn vé/khoá và dừng các tiến trình con"; local c; for c in $(pgrep -P $$ 2>/dev/null); do kill_tree "$c"; done; exit 130; }
trap on_signal INT TERM
if [ $WAIT = 1 ]; then
  KIND=Q; [ $PRIO = 1 ] && KIND=P
  NOW="$(python3 -c 'import time; print("%020d" % time.time_ns())')"
  TICKET="$QUEUE/$KIND$NOW-$$-$(printf %s "$REF" | tr -c 'A-Za-z0-9._' '_')"
  : > "$TICKET"
  shown=""
  while :; do
    reap
    head="$(queue_list | head -n1)"
    if [ "$QUEUE/$head" = "$TICKET" ] && mkdir "$LOCK" 2>/dev/null; then break; fi
    pos="$(queue_list | grep -n -F -x "${TICKET##*/}" | cut -d: -f1)"
    [ "$pos" != "$shown" ] && { echo "chờ CI: vị trí ${pos:-?} trong hàng đợi (xem: bash tools/ci/local_ci.sh --status)"; shown="$pos"; }
    sleep 3 & wait $!
  done
  rm -f "$TICKET"; TICKET=""
else
  reap
  if ! mkdir "$LOCK" 2>/dev/null; then
    echo "CI đang chạy (khoá $LOCK, pid $(cat "$LOCK/pid" 2>/dev/null || echo ?)). Dùng --wait để xếp hàng."
    exit 3
  fi
fi
echo $$ > "$LOCK/pid"
echo "$(date +%s) $REF $SHA" > "$LOCK/info"
[ -n "${FONTATLAS_CI_TEST_HOLD:-}" ] && { echo "đã có khoá"; sleep "$FONTATLAS_CI_TEST_HOLD" & wait $!; exit 0; }   # chỉ cho tools/ci/test_queue.sh

# Worktree riêng, giữ lại giữa các lần chạy để target/ còn nóng.
if [ ! -e "$WT/.git" ]; then
  git --git-dir="$REPO" worktree add --detach "$WT" "$SHA" >/dev/null || exit 2
fi
cd "$WT" || exit 2
git checkout -q --detach -f "$SHA" || exit 2

# Cache biên dịch DÙNG CHUNG cho mọi worktree (mỗi target/ riêng nặng 40–150 GB, từng làm đầy ổ dữ liệu).
CARGO_SHARED="${FONTATLAS_CARGO_TARGET:-$CI/cargo-target-shared}"
export CARGO_TARGET_DIR="$CARGO_SHARED"
# UX/src-tauri/target của checkout CI là symlink tới thư mục riêng chỉ chứa bundle debug đã chép về (run.sh đọc bundle ở đó).
BUNDLE_HOME="${FONTATLAS_CI_BUNDLE_HOME:-$CI/bundle-home}"
mkdir -p "$CARGO_SHARED" "$BUNDLE_HOME/debug/bundle" || exit 2
if [ -e UX/src-tauri/target ] && [ ! -L UX/src-tauri/target ]; then echo "UX/src-tauri/target vẫn là thư mục thật; xoá nó để chuyển sang $BUNDLE_HOME"; exit 2; fi
ln -sfn "$BUNDLE_HOME" UX/src-tauri/target || exit 2   # chỉ đổi symlink, không đụng thư mục target cũ
touch "$CI/.metadata_never_index" "$CARGO_SHARED/.metadata_never_index" "$BUNDLE_HOME/.metadata_never_index"   # Spotlight không index (không đổi cấu hình hệ thống)
JOBS=$(( $(sysctl -n hw.ncpu 2>/dev/null || echo 8) * 2 / 3 )); [ $JOBS -ge 1 ] || JOBS=1
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-$JOBS}"   # chừa CPU cho máy/worker khác; ghi đè bằng CARGO_BUILD_JOBS
git clean -ffdxq -e UX/src-tauri/target -e UX/node_modules
# cargo so mtime của nguồn với artifact trong target: nguồn cũ hơn bản build của một nhánh khác (cùng target) thì bị coi là đã build và
# test chạy nhầm mã. Chạm lại mọi nguồn Rust SAU khi đã có khoá. -prune target và không theo symlink.
touch_sources() {
  find "$1/UX/src-tauri" -name target -prune -o -type f \( -name '*.rs' -o -name 'Cargo.toml' -o -name '*.json' \) -print0 | xargs -0 touch
}
touch_sources "$WT" || exit 2

compute_keys "$WT"   # công cụ đúng như trong checkout của SHA (rust-toolchain.toml)
export FONTATLAS_CI_RUN=1   # run.sh từ chối chạy khi không có biến này (tức là ngoài khoá CI)
STAMP="UX/src-tauri/target/debug/bundle/.built-sha"   # SHA của bundle debug đã build; run.sh so với HEAD của checkout
loadavg() { uptime | sed 's/.*load averages*: //'; }

if [ $QAONLY = 1 ]; then
  [ "$(cat "$WT/$STAMP" 2>/dev/null)" = "$SHA" ] || { echo "bundle debug không phải của $SHORT (stamp: $(cat "$WT/$STAMP" 2>/dev/null || echo không có)) → chạy đủ: bash tools/ci/local_ci.sh $REF"; exit 2; }
  OUT="$CI/runs/$SHA"; mkdir -p "$OUT"; LOG="$OUT/native-qa.rerun-$(date +%Y%m%d-%H%M%S).log"
  echo "native QA lại · $SHORT ($REF) · tải $(loadavg) · log: $LOG"
  caffeinate -dimsu bash UX/src-tauri/tests/qa/run.sh > "$LOG" 2>&1; rc=$?
  tail -n 40 "$LOG"; echo "──"; echo "tải khi xong: $(loadavg)"
  [ $rc = 0 ] && echo "PASS native-qa $SHORT (không ghi git note)" || echo "FAIL native-qa $SHORT"
  exit $rc
fi

OUT="$CI/runs/$SHA"
# Giữ log lượt trước: <sha> -> <sha>.1 (cũ nhất bị dồn sang .2, .3; quá .3 thì xoá).
if [ -d "$OUT" ]; then
  rm -rf "$OUT.3"; for i in 2 1; do [ -d "$OUT.$i" ] && mv "$OUT.$i" "$OUT.$((i+1))"; done
  mv "$OUT" "$OUT.1"
fi
mkdir -p "$OUT"
LOAD_START="$(loadavg)"
START=$(date +%s)

# Sampler (chỉ đọc, không kill/renice ai): mỗi 30 s ghi tải máy, 3 tiến trình ngốn CPU nhất (pid:tên@thư mục) và dòng
# Compiling/Running mới nhất vào $OUT/sampler.tsv. Dừng bằng chính PID của nó khi lượt kết thúc.
sampler() {
  while :; do
    local top="" p cwd cur
    while read -r p pc cm; do
      # cwd chỉ cho tiến trình dev (cargo/rustc/rustdoc/node/app); app khác (Illustrator, Preview…) chỉ tên + %CPU để không lộ thư mục tài liệu.
      case "${cm##*/}" in cargo|rustc|rustdoc|node|app) cwd="@$(lsof -a -d cwd -p "$p" -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)";; *) cwd="";; esac
      top="$top${top:+ | }$p:${cm##*/}($pc%)$cwd"
    done < <(ps -axo pid=,pcpu=,comm= -r | head -3)
    # Tiến trình build luôn được ghi (kể cả khi không vào top 3): cargo/rustc/rustdoc/ld/cc/node với %CPU và trạng thái (R chạy, U chờ I/O, S ngủ).
    dev="$(ps -axo pid=,pcpu=,state=,comm= | awk '{n=$4; sub(".*/","",n); if (n ~ /^(cargo|rustc|rustdoc|ld|cc|node)$/) printf "%s:%s(%s%%,%s) ", $1, n, $2, substr($3,1,1)}')"
    cur="$(cat "$OUT"/*.log 2>/dev/null | grep -E 'Compiling|Running|Doc-tests' | tail -1 | cut -c1-90)"
    printf '%s\t%s\t%s\t%s\t%s\n' "$(date +%s)" "$(loadavg | awk '{print $1}' | tr -d ,)" "$top" "$cur" "$dev" >> "$OUT/sampler.tsv"
    sleep "${FONTATLAS_CI_SAMPLE_SECS:-30}"
  done
}
sampler & SAMPLER_PID=$!
STEPS=(); FAILED=(); CACHED=()
mkdir -p "$CI/cache"
echo "local CI ($MODE) · $SHORT ($REF) · log: $OUT"

# step <tên> <thư mục> <lệnh...>: ghi log, in một dòng kết quả, không dừng cả lượt khi một bước đỏ.
step() {
  local name="$1" dir="$2"; shift 2
  local t0=$(date +%s) rc
  ( cd "$WT/$dir" && "$@" ) > "$OUT/$name.log" 2>&1 & wait $!; rc=$?
  local dt=$(( $(date +%s) - t0 ))
  if [ $rc -eq 0 ]; then printf 'OK   %5ss  %s\n' "$dt" "$name"; STEPS+=("$name:ok:$dt")
  else printf 'FAIL %5ss  %s  (tail %s)\n' "$dt" "$name" "$OUT/$name.log"; tail -n 15 "$OUT/$name.log" | sed 's/^/     │ /'; STEPS+=("$name:fail:$dt"); FAILED+=("$name"); fi
  return $rc
}
# cstep <tên> <khoá> <thư mục> <lệnh...>: như step, nhưng nếu một lượt trước đã PASS với cùng khoá nội dung thì bỏ qua.
cstep() {
  local name="$1" key="$2"; shift 2
  local f="$CI/cache/$name-$key" from
  if [ $CACHE = 1 ] && [ -s "$f" ]; then
    from="$(cut -c1-9 "$f")"
    printf 'SKIP        %s  (cache %s)\n' "$name" "$from"; STEPS+=("$name:ok:0"); CACHED+=("$name=$from"); return 0
  fi
  step "$name" "$@" && git --git-dir="$REPO" rev-parse "$SHA" > "$f"
}
skip() { printf 'SKIP        %s  (%s)\n' "$1" "$2"; STEPS+=("$1:skip:0"); }

npm_install() {
  local h; h="$(shasum package-lock.json | cut -c1-40)"
  if [ -f node_modules/.ci-lock-hash ] && [ "$(cat node_modules/.ci-lock-hash)" = "$h" ]; then echo "node_modules khớp package-lock, bỏ qua npm ci"; return 0; fi
  npm ci && echo "$h" > node_modules/.ci-lock-hash
}

step npm-ci UX npm_install && FRONT=1 || FRONT=0
if [ $FRONT = 1 ]; then
  step vite-build UX npx vite build || FRONT=0   # luôn chạy: tạo UX/dist cho cargo và bản build debug (2 s)
  cstep tsc "$FRONT_KEY" UX npx tsc --noEmit
  cstep vitest "$VITEST_KEY" UX npm test
else
  skip vite-build "npm ci đỏ"; skip tsc "npm ci đỏ"; skip vitest "npm ci đỏ"
fi

# THIRD-PARTY-NOTICES phải khớp Cargo.lock/node_modules (vài giây, không tải gì). Đỏ ⇒ dừng sớm các bước Rust/QA (hàng giờ) để lỗi hiện ngay lúc merge, không đợi ngày phát hành.
NOTICES=0
if [ $FRONT = 1 ]; then step notices . bash tools/release/third_party_notices.sh --check && NOTICES=1; else skip notices "npm ci đỏ"; fi
# Phần chuẩn bị của run.sh dưới set -euo pipefail (vài giây, không mở app): bắt lỗi chết im lặng trước khi QA native tốn hàng giờ. Không chặn các bước khác.
step qa-prep-test . bash -c "bash tools/ci/test_qa_prep.sh && bash tools/ci/test_qa_env.sh && bash tools/ci/test_update_env.sh"
# Client QA "AI bật/tắt font" (socket giả, không mở app).
step ai-client-test . bash tools/ci/test_ai_client.sh
step ai-mcp-test . bash tools/ci/test_ai_mcp.sh
# Bản debug/QA dùng identifier .dev (vài giây, không build): mọi lệnh build/dev có --config, chốt chặn bundle còn nguyên.
step dev-identifier-test . bash tools/ci/test_dev_identifier.sh
step local-paths . bash -c "bash tools/ci/test_local_paths.sh && bash tools/ci/check_local_paths.sh HEAD"
# Mock catalogue/file server của QA Online Sources + bộ kiểm (vài giây, chỉ loopback, không mạng thật).
step online-mock-test . bash -c "bash tools/ci/test_online_sources_mock.sh && bash tools/ci/test_gf_catalog_check.sh && bash tools/ci/test_gf_prepare.sh && bash tools/ci/test_gf_publish.sh"
# Script cài trong DMG: thay bản cũ an toàn, không lẫn phiên bản (vài giây, app giả trong thư mục tạm).
step install-test . bash tools/release/test_install.sh
step dmg-test . bash tools/release/test_make_dmg.sh
# Ẩn đường dẫn máy build + gói bản cập nhật (khoá thử dùng một lần trong thư mục tạm).
step update-test . bash -c "bash tools/release/test_remap_paths.sh && bash tools/release/test_make_update.sh && bash tools/release/test_check_published.sh && bash tools/release/test_updater_pubkey.sh"

# Doc-tests: cargo test --workspace chạy rustdoc cho TỪNG crate dù có 0 ví dụ (~9 phút/crate khi máy tải, ~2 giờ cho 13 crate).
# Chỉ chạy lib/bin/tests; riêng crate nào CÓ khối ``` trong doc comment thì vẫn chạy `cargo test --doc` cho crate đó.
doc_crates() {
  local root="${1:-$WT/UX/src-tauri}" f d
  # Có thể thừa (chạy --doc cho crate không cần) nhưng không sót: ``` trong ///, //!, /** */, /*! */, #[doc = "..."], #![doc = include_str!(...)].
  # Khối /// hay //! chỉ tính khi hàng mở rào ``` là Rust chạy được (không info, hoặc rust/no_run/should_panic/compile_fail/edition…): ```text, ```ignore, ```toml… rustdoc không biên dịch.
  grep -rlE '^[[:space:]]*(///|//!)[[:space:]]*```|#!?\[doc[[:space:]]*=|/\*[*!]' --include='*.rs' "$root" 2>/dev/null | grep -v '/target/' | while IFS= read -r f; do
    if grep -qE '#!?\[doc[[:space:]]*=|/\*[*!]' "$f"; then grep -qE '```|include_str!' "$f" || continue
    else awk '/^[[:space:]]*(\/\/\/|\/\/!)[[:space:]]*```/ { l=$0; sub(/^[[:space:]]*(\/\/\/|\/\/!)[[:space:]]*```/,"",l); gsub(/[[:space:]]/,"",l)
        if (inf) { inf=0; next } inf=1; if (l=="" || l ~ /^(rust|no_run|should_panic|compile_fail|edition|ignore-)/) { run=1 } } END { exit !run }' "$f" || continue; fi
    d="$(dirname "$f")"; while [ "$d" != "/" ] && [ ! -f "$d/Cargo.toml" ]; do d="$(dirname "$d")"; done
    [ -f "$d/src/lib.rs" ] || grep -q '^\[lib\]' "$d/Cargo.toml" || continue   # crate chỉ có bin: không có doc-test
    awk '/^\[package\]/{p=1;next} /^\[/{p=0} p && /^name[[:space:]]*=/{gsub(/^name[[:space:]]*=[[:space:]]*"|"[[:space:]]*$/,""); print; exit}' "$d/Cargo.toml"
  done | sort -u
}
# macOS (XProtect/syspolicyd) xét mỗi binary MỚI BUILD ở lần chạy đầu: 4–15 s/binary, tải cao 60–100 s; ~190 binary test làm
# cargo test chậm gấp nhiều lần dù bản thân test chỉ vài phút. Chạy `--list` (không chạy test nào) cho các binary song song trước,
# để việc xét diễn ra chồng nhau (đo: 4,1 → 1,7 s/binary); cargo test sau đó khởi động ngay. Chỉ làm nóng: lỗi ở đây không làm đỏ lượt.
# Binary treo quá FONTATLAS_PREWARM_TIMEOUT giây (mặc định 120) bị giết (SIGALRM), ghi cảnh báo, bỏ qua. macOS không có `timeout` nên dùng perl alarm.
warm_bins() {   # stdin: mỗi dòng một đường dẫn binary
  tr '\n' '\0' | xargs -0 -n 1 -P "${FONTATLAS_PREWARM_JOBS:-8}" sh -c '
    perl -e "alarm shift; exec @ARGV; exit 127" "$1" "$2" --list >/dev/null 2>&1
    [ $? -ne 142 ] || echo "prewarm: CẢNH BÁO — $(basename "$2") quá $1 s, bỏ qua làm nóng binary này"
  ' prewarm "${FONTATLAS_PREWARM_TIMEOUT:-120}"
}
prewarm_test_bins() {
  [ "$(uname)" = Darwin ] || return 0
  local t0=$SECONDS t1 list
  echo "prewarm: build các binary test (tiến độ cargo bên dưới)…"
  # stderr của cargo (tiến độ, lỗi) đi thẳng vào log bước; stdout là JSON để lấy đường dẫn binary.
  list="$(env UPDATE_BINDINGS=1 cargo test --workspace --locked --lib --bins --tests --no-run --message-format=json-render-diagnostics \
    | python3 -c 'import json,sys
for l in sys.stdin:
    try: m=json.loads(l)
    except ValueError: continue
    if m.get("reason")=="compiler-artifact" and m.get("executable") and m.get("profile",{}).get("test"): print(m["executable"])')" || return 0
  [ -n "$list" ] || return 0
  t1=$SECONDS
  echo "prewarm: build xong sau $((t1 - t0)) s; làm nóng $(printf '%s\n' "$list" | wc -l | tr -d ' ') binary…"
  printf '%s\n' "$list" | warm_bins
  echo "prewarm: làm nóng xong sau $((SECONDS - t1)) s"
}
rust_tests() {
  prewarm_test_bins || true
  env UPDATE_BINDINGS=1 cargo test --workspace --locked --lib --bins --tests 2>&1 | python3 "$WT/tools/ci/ts_filter.py" || return 1
  # Kiểm lệch bindings NGAY trong đơn vị cache của cargo-test: bindings chỉ được sinh lại ở bước này, nên "PASS" của cargo-test chỉ được cache khi bindings cũng khớp.
  git -C "$WT" diff --exit-code -- UX/bindings || { echo "bindings-drift: UX/bindings lệch so với bản sinh ra"; return 1; }
  local c; for c in $(doc_crates); do echo "doc-tests (có ví dụ trong doc comment): $c"; cargo test --doc --locked -p "$c" || return 1; done
}

# Chép bundle vừa build từ cache dùng chung về thư mục riêng của CI; đỏ nếu nó đổi trong lúc chép hoặc không do checkout này build.
fetch_bundle() {
  local src="$CARGO_TARGET_DIR/debug/bundle/macos/Font Atlas.app" dst="$WT/UX/src-tauri/target/debug/bundle/macos" before
  before="$(stat -f '%m:%z:%i' "$src/Contents/MacOS/app")" || { echo "không thấy bundle ở $src"; return 1; }
  rm -rf "${dst:?}/Font Atlas.app"; mkdir -p "$dst" && cp -Rp "$src" "$dst/" || return 1
  [ "$(stat -f '%m:%z:%i' "$src/Contents/MacOS/app")" = "$before" ] || { echo "bundle trong cache dùng chung đổi khi đang chép"; return 1; }
  # Binary debug chứa đường dẫn mã nguồn đã build nó.
  LC_ALL=C grep -a -q -F "$WT/UX/src-tauri" "$dst/Font Atlas.app/Contents/MacOS/app" || { echo "bundle không do checkout CI build (phiên khác ghi đè trong cache dùng chung)"; return 1; }
}

# clippy trước cargo-test: lỗi lint hiện sau vài phút thay vì sau cả lượt test; đỏ thì dừng các bước Rust/QA còn lại.
rust_steps() {
  if ! cstep clippy "$RUST_KEY" UX/src-tauri cargo clippy --workspace --all-targets --locked -- -D warnings; then
    skip cargo-test "clippy đỏ"; skip bindings-drift "clippy đỏ"; return 1
  fi
  cstep cargo-test "$RUST_KEY" UX/src-tauri rust_tests
  # drift chỉ được SKIP khi cargo-test cũng được lấy từ cache (cùng một đơn vị, xem rust_tests); nếu cargo-test chạy thật thì drift chạy thật.
  if [ "${#CACHED[@]}" -gt 0 ] && printf '%s\n' "${CACHED[@]}" | grep -q '^cargo-test='; then
    printf 'SKIP        %s  (cache, cùng đơn vị với cargo-test)\n' bindings-drift; STEPS+=("bindings-drift:ok:0"); CACHED+=("bindings-drift=unit")
  else
    step bindings-drift . git diff --exit-code -- UX/bindings
  fi
  return 0
}

CLIPPY_OK=1
if [ $MODE = light ]; then
  for s in cargo-test bindings-drift clippy; do skip "$s" "light: chỉ chạy ở --full"; done
elif [ $FRONT = 1 ] && [ $NOTICES = 1 ]; then
  rust_steps || CLIPPY_OK=0
else
  R="thiếu UX/dist"; [ $FRONT = 1 ] && R="notices đỏ (chạy: bash tools/release/third_party_notices.sh rồi commit)"
  skip cargo-test "$R"; skip bindings-drift "$R"; skip clippy "$R"
fi

if [ $QA = 0 ]; then
  skip native-qa "--no-qa"
elif [ $FRONT = 0 ]; then
  skip native-qa "frontend đỏ"
elif [ $NOTICES = 0 ]; then
  skip native-qa "notices đỏ"
elif [ $CLIPPY_OK = 0 ]; then
  skip native-qa "clippy đỏ"
else
  BKEY="${STAMP%.built-sha}.built-key"   # khoá nội dung của bundle (Rust + frontend, không tính tests/qa)
  APPBIN="$WT/UX/src-tauri/target/debug/bundle/macos/Font Atlas.app/Contents/MacOS/app"
  build_debug() {
    local try
    for try in 1 2; do
      # identifier riêng cho bản debug/QA (không chung WebKit/Logs với bản cài); viết thẳng JSON để ref cũ chưa có tauri.dev.conf.json vẫn build được
      cargo tauri build --debug --bundles app --config '{"identifier":"com.vietx.fontatlas.dev"}' || return 1
      if fetch_bundle; then echo "$BUNDLE_KEY" > "$WT/$BKEY" && echo "$SHA" > "$WT/$STAMP"; return; fi
      echo "thử build lại (lần $try hỏng ở bước chép bundle)"
    done
    return 1
  }
  BUILD_OK=0
  if [ $CACHE = 1 ] && [ -x "$APPBIN" ] && [ "$(cat "$WT/$BKEY" 2>/dev/null)" = "$BUNDLE_KEY" ]; then
    # Cùng nội dung đầu vào ⇒ bundle y hệt: chỉ cập nhật stamp sang SHA này để run.sh chấp nhận.
    echo "$SHA" > "$WT/$STAMP"; printf 'SKIP        tauri-debug-build  (bundle cùng nội dung, key %s)\n' "$BUNDLE_KEY"
    STEPS+=("tauri-debug-build:ok:0"); CACHED+=("tauri-debug-build=bundle"); BUILD_OK=1
  else
    rm -f "$WT/$STAMP" "$WT/$BKEY"   # build hỏng/bị ngắt thì không để lại stamp của bundle cũ
    step tauri-debug-build UX build_debug && BUILD_OK=1
  fi
  if [ $BUILD_OK = 1 ]; then
    # caffeinate: màn hình ngủ thì WebKit treo trang và QA chạy hết giờ.
    echo "tải máy: $(loadavg)"
    step native-qa . caffeinate -dimsu bash UX/src-tauri/tests/qa/run.sh
    grep '^ENV:' "$OUT/native-qa.log" || true   # cảnh báo môi trường hiện cả khi QA xanh
  else
    skip native-qa "build debug đỏ"
  fi
fi

TOTAL=$(( $(date +%s) - START ))
if [ ${#FAILED[@]} -eq 0 ]; then RESULT=pass; else RESULT=fail; fi
STEP_STR="$(IFS=' '; echo "${STEPS[*]}")"
CACHE_STR="${CACHED[*]:-}"
DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

LOAD_END="$(loadavg)"
kill "$SAMPLER_PID" 2>/dev/null; wait "$SAMPLER_PID" 2>/dev/null; SAMPLER_PID=""
SAMPLER_STR="$(python3 - "$OUT/sampler.tsv" 2>/dev/null <<'PY2'
import sys, collections
try: rows = [l.rstrip("\n").split("\t") for l in open(sys.argv[1])]
except OSError: rows = []
loads = [float(r[1]) for r in rows if len(r) > 1 and r[1].replace(".", "", 1).isdigit()]
tops = collections.Counter(r[2].split(" | ")[0].split(":", 1)[1].split("(")[0] for r in rows if len(r) > 2 and ":" in r[2])
if loads: print("samples=%d max_load=%.1f avg_load=%.1f top=%s" % (len(loads), max(loads), sum(loads) / len(loads), tops.most_common(1)[0][0] if tops else "?"))
PY2
)"
export SAMPLER_STR LOAD_START LOAD_END CACHE_STR MODE
python3 - "$OUT/summary.json" "$SHA" "$TREE" "$REF" "$RESULT" "$TOTAL" "$DATE" "$QA" $STEP_STR <<'PY'
import json, os, sys
out, sha, tree, ref, result, total, date, qa, *steps = sys.argv[1:]
json.dump({"sha": sha, "tree": tree, "ref": ref, "mode": os.environ.get("MODE"), "result": result, "seconds": int(total), "date": date,
           "qa": qa == "1", "load_start": os.environ.get("LOAD_START"), "load_end": os.environ.get("LOAD_END"), "cached": os.environ.get("CACHE_STR", "").split(), "sampler": os.environ.get("SAMPLER_STR", ""), "steps": [dict(zip(("name", "status", "seconds"), s.split(":"))) for s in steps]},
          open(out, "w"), indent=2)
PY

# note_action <dòng đầu note cũ> <mode mới> <qa mới> <result mới> <tree> → "keep" (giữ dòng đầu cũ, ghi thêm dòng phụ) hoặc "replace".
# Giữ PASS cũ của cùng cây khi lượt mới đỏ hoặc yếu hơn (có QA > không QA; full > light). Note cũ không ghi mode là của lượt đủ (full).
# Ngoại lệ: lượt --full đỏ thay PASS của lượt light (light không chạy cargo test/clippy).
note_action() {
  local old="$1" mode="$2" qa="$3" result="$4" tree="$5" om=full oq=0
  [ "${old#pass tree=$tree }" != "$old" ] || { echo replace; return; }
  [[ "$old" == *mode=light* ]] && om=light
  [[ "$old" == *qa=1* ]] && oq=1
  if [ "$result" = fail ]; then
    if [ "$mode" = full ] && [ $om = light ]; then echo replace; else echo keep; fi
    return
  fi
  local orank=$(( oq * 10 + 1 )) nrank=$(( qa * 10 + 1 ))
  [ $om = full ] && orank=$(( orank + 1 )); [ "$mode" = full ] && nrank=$(( nrank + 1 ))
  if [ $orank -gt $nrank ]; then echo keep; else echo replace; fi
}

# Dòng đầu note là thứ hook pre-push đọc: "<pass|fail> tree=<tree> qa=<0|1> mode=<light|full>".
NOTE_BODY="$DATE $(hostname -s) ${TOTAL}s
$STEP_STR
cache: ${CACHE_STR:-none}"
OLD_NOTE="$(git --git-dir="$REPO" notes --ref=ci show "$SHA" 2>/dev/null | head -1)"
if [ "$(note_action "$OLD_NOTE" "$MODE" "$QA" "$RESULT" "$TREE")" = keep ]; then
  # Hook pre-push đọc dòng đầu: giữ nó, ghi lượt này thành dòng phụ; log ở runs/$SHA.
  git --git-dir="$REPO" notes --ref=ci append -m "rerun-$RESULT: $DATE ${TOTAL}s mode=$MODE qa=$QA ${FAILED[*]:-} — giữ PASS cũ, log: runs/$SHA" "$SHA" >/dev/null
  echo "(giữ note PASS cũ của cây này; lượt này ghi ở dòng phụ + runs/$SHA)"
else
  git --git-dir="$REPO" notes --ref=ci add -f -m "$RESULT tree=$TREE qa=$QA mode=$MODE
$NOTE_BODY" "$SHA" >/dev/null
fi

echo "──"
if [ $RESULT = pass ]; then echo "PASS $SHORT trong ${TOTAL}s"; else echo "FAIL $SHORT trong ${TOTAL}s: ${FAILED[*]}"; fi
[ $RESULT = pass ]
