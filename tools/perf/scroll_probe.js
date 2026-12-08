// Chạy trong webview thật (bản debug, FONTATLAS_QA_SCRIPT). Đo khoảng cách khung hình khi cuộn lưới, xen kẽ CÓ và KHÔNG có kiểu kính
// trong cùng một phiên: tải máy dao động ảnh hưởng đều cả hai nhánh.
(async () => {
  const T = window.__TAURI_INTERNALS__;
  const inv = (c, a) => T.invoke(c, a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wait = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = fn(); if (v) return v; } catch (e) {} await sleep(100); } return null; };
  const put = (key, v) => inv('set_setting', { key, value: JSON.stringify(v).slice(0, 60000) });
  const stage = s => put('ui.perf.stage', s);
  try {
    await wait(() => window.__faLocale); window.__faLocale?.('vi');
    if (document.querySelector('[data-testid=splash]')) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await wait(() => document.querySelector('.fa-onb, .fa-lib'), 90000);
    const names = ['Bỏ qua hướng dẫn', 'Để sau', 'Đã hiểu', 'Không dùng', 'Bỏ qua', 'Tiếp tục', 'Bắt đầu', 'Vào thư viện'];
    for (let i = 0; i < 60 && document.querySelector('.fa-onb'); i++) {
      const b = names.map(n => [...document.querySelectorAll('button')].find(x => x.textContent.trim() === n && !x.disabled)).find(Boolean);
      b?.click(); await sleep(500);
    }
    await stage('onboarding xong');
    const sources = await inv('list_sources', {});
    if (!sources.some(s => s.path.endsWith('/fonts'))) await inv('add_source', { path: '__PROBE_DIR__/fonts' });
    // Chờ quét + mọi việc nền dừng hẳn (10 s liên tiếp), nếu không số đo gồm cả việc phân tích.
    let quiet = 0;
    for (let i = 0; i < 1700 && quiet < 10; i++) {
      const scan = await inv('scan_status', {}); const { tasks } = await inv('list_tasks', {});
      const busy = scan.running || scan.queued.length > 0 || tasks.some(t => !/done|failed|cancel|paused/i.test(JSON.stringify(t.state)));
      quiet = busy ? 0 : quiet + 1;
      if (i % 20 === 0) await stage({ chờ: i, tasks: tasks.map(t => [t.kind, t.done, t.total, t.state]) });
      await sleep(1000);
    }
    document.querySelector('[data-nav-id=all]')?.click(); await sleep(1500);
    // Cửa sổ bị che thì không có khung hình: số đo vô hiệu. Xin đưa cửa sổ lên (chỉ bản debug), vẫn che thì dừng.
    const framesIn300 = () => new Promise(res => { let n = 0, on = true; const f = () => { n++; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(() => { on = false; res(n); }, 300); });
    const shown = async () => document.visibilityState === 'visible' && await framesIn300() > 3;
    let ready = false;
    for (let i = 0; i < 90 && !ready; i++) {
      ready = await shown(); if (ready) break;
      if (i % 15 === 0) { try { await inv('plugin:event|emit', { event: 'qa-activate', payload: null }); } catch (e) {} }
      await stage({ chờ: 'cửa sổ bị che', lần: i }); await sleep(2000);
    }
    if (!ready) throw new Error('cửa sổ bị che (không vẽ khung hình) — không đo');
    const cell = await wait(() => document.querySelector('[role=gridcell][data-face-id]'));
    let box = cell?.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (!box) throw new Error('không tìm thấy vùng cuộn của lưới');
    // Luật dùng token kính (nút + .fa-glass có backdrop-filter): "tắt" bằng cách đổi selector rồi trả lại.
    const rules = [];
    const walk = list => { for (const r of list) { if (r.selectorText && r.style && r.cssText.includes('var(--glass-')) rules.push([r, r.selectorText]); if (r.cssRules?.length) walk(r.cssRules); } };
    for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch (e) {} }
    const glass = on => { for (const [r, sel] of rules) r.selectorText = on ? sel : '.__fa_off'; };
    const probeBtn = document.querySelector('.fa-iconbtn');
    const look = () => probeBtn ? getComputedStyle(probeBtn).boxShadow : '';
    const shadowOn = look(); glass(false); const shadowOff = look(); glass(true);
    let rafFallbacks = 0;
    const frame = () => new Promise(res => { let done = false; const end = t => { if (!done) { done = true; res(t); } }; requestAnimationFrame(end); setTimeout(() => { if (!done) { rafFallbacks++; end(performance.now()); } }, 200); });
    const run = async () => {
      box.scrollTop = 0; await sleep(800);
      const gaps = []; let dir = 1; let prev = await frame();
      for (let i = 0; i < 360; i++) {
        if (box.scrollTop + box.clientHeight >= box.scrollHeight - 1) dir = -1; else if (box.scrollTop <= 0) dir = 1;
        box.scrollTop += 48 * dir;
        const now = await frame(); gaps.push(now - prev); prev = now;
      }
      return gaps;
    };
    await run(); // làm nóng: font và ảnh thẻ nạp xong
    const all = { sau: [], truoc: [] };
    for (let i = 0; i < 8; i++) { const on = i % 4 === 0 || i % 4 === 3; glass(on); await stage({ cuộn: i, kính: on }); all[on ? 'sau' : 'truoc'].push(...await run()); }
    glass(true);
    const sum = g => { const a = g.slice().sort((x, y) => x - y); const at = p => +a[Math.min(a.length - 1, Math.ceil(p * a.length) - 1)].toFixed(1); return { frames: a.length, fps: +(1000 * a.length / a.reduce((x, y) => x + y, 0)).toFixed(1), p50: at(.5), p95: at(.95), p99: at(.99), over20ms: a.filter(v => v > 20).length }; };
    await put('ui.perf.result', { faces: Number((document.querySelector('[data-testid=view-count]')?.textContent ?? '').replace(/\D/g, '')) || 0, valid: rafFallbacks === 0 && document.visibilityState === 'visible', rules: rules.length, shadowOn, shadowOff, rafFallbacks, visibility: document.visibilityState, width: innerWidth, height: innerHeight, scrollHeight: box.scrollHeight, truoc: sum(all.truoc), sau: sum(all.sau) });
  } catch (e) { await put('ui.perf.result', { error: String(e && e.stack || e).slice(0, 600) }); }
})();
