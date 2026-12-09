#!/bin/bash
# Kiểm phần nhận biết MÔI TRƯỜNG trong main_flows.js: cửa sổ bình thường không được bị gán "bị che"/"mất focus"
# (nếu bị gán nhầm, bước hỏng nào cũng được thử lại và cửa sổ thử bị kéo lên trước vô cớ). Chạy bằng node, không mở app.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
command -v node >/dev/null || { echo "SKIP test_qa_env (không có node)"; exit 0; }
node - "$ROOT/UX/src-tauri/tests/qa/main_flows.js" <<'JS'
const src = require('fs').readFileSync(process.argv[2], 'utf8').split('\n');
const line = name => { const l = src.find(s => s.trim().startsWith(`const ${name} = `)); if (!l) throw new Error(`không thấy ${name}`); return l; };
const body = ['frames', 'winState', 'envReasons'].map(line).join('\n');
const make = new Function('document', 'window', 'inv', 'rawRaf', `let blurs = 0, resizes = 0, rafFallbacks = 0;\n${body}\nreturn { winState, envReasons };`);
const run = async ({ visibility = 'visible', focused = true, draws = true }) => {
  const q = make({ visibilityState: visibility }, { innerWidth: 1400, innerHeight: 900 }, async () => focused, f => { if (draws) setTimeout(f, 16); });
  return q.envReasons(await q.winState());
};
let fail = 0;
const check = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail = 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` — nhận ${JSON.stringify(got)}`}`); };
(async () => {
  check('cửa sổ bình thường: không có lý do môi trường', await run({}), []);
  check('cửa sổ ẩn: bị che', await run({ visibility: 'hidden' }), ['cửa sổ bị che (không vẽ khung hình)']);
  check('không vẽ khung hình: bị che', await run({ draws: false }), ['cửa sổ bị che (không vẽ khung hình)']);
  check('không có focus: mất focus', await run({ focused: false }), ['mất focus']);
  process.exit(fail);
})();
JS
