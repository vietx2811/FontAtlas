// Chạy trong webview thật (bản debug, FONTATLAS_QA_SCRIPT). Đo từ sự kiện `input` cuối (ngừng gõ) tới khi lưới đã vẽ kết quả mới.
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
    const count = () => Number((document.querySelector('[data-testid=view-count]')?.textContent ?? '').replace(/\D/g, '')) || 0;
    const first = () => document.querySelector('[role=gridcell][data-face-id]')?.dataset.faceId ?? document.querySelector('.fa-fam-name b')?.textContent ?? '';
    const sig = () => count() + '|' + first();
    const total = count();
    const input = document.querySelector('.fa-search input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const type = v => { setter.call(input, v); input.dispatchEvent(new Event('input', { bubbles: true })); };
    input.focus();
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
    // Rộng / vừa / hẹp / trở về tất cả: hai truy vấn liền nhau luôn cho kết quả khác nhau.
    const queries = ['bebas', 'play', 'probe1', '', 'roboto', 'open sans', 'probe200', 'serif', '', 'source code', 'miltonian probe2', 'chonburi', 'libre', 'probe25', ''];
    const expect = [];
    for (const v of queries) { type(v); await sleep(1500); expect.push(sig()); }
    // Dấu thời gian IPC: tách phần chờ debounce, phần Rust và phần vẽ.
    const calls = []; let ipcWrapped = false;
    try { const raw = T.invoke.bind(T); T.invoke = (c, a, o) => { const t = performance.now(); return raw(c, a, o).then(r => { calls.push([c, t, performance.now()]); return r; }); }; ipcWrapped = T.invoke !== raw; } catch (e) {}
    let rafFallbacks = 0;
    const frame = () => new Promise(res => { let done = false; const end = () => { if (!done) { done = true; res(); } }; requestAnimationFrame(end); setTimeout(() => { if (!done) rafFallbacks++; end(); }, 200); });
    const samples = []; let discarded = 0;
    // Mẫu dính lúc cửa sổ bị che (rơi về hẹn giờ dự phòng) thì bỏ và đo bù, tới khi đủ 75 mẫu sạch.
    for (let round = 0; round < 14 && samples.length < 75; round++) {
      for (let k = 0; k < queries.length; k++) {
        await sleep(700);
        if (!await shown()) { try { await inv('plugin:event|emit', { event: 'qa-activate', payload: null }); } catch (e) {} await sleep(1500); }
        if (sig() === expect[k]) continue;
        const fallbacksBefore = rafFallbacks;
        calls.length = 0;
        const done = new Promise(res => {
          const mo = new MutationObserver(() => { if (sig() === expect[k]) { mo.disconnect(); res(performance.now()); } });
          mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
          setTimeout(() => { mo.disconnect(); res(null); }, 5000);
        });
        const t0 = performance.now();
        type(queries[k]);
        const dom = await done;
        await frame(); await frame();
        const t1 = performance.now();
        if (rafFallbacks !== fallbacksBefore || document.visibilityState !== 'visible') { discarded++; continue; }
        if (dom === null) { samples.push({ q: queries[k], timeout: true, got: sig(), want: expect[k] }); continue; }
        const q = calls.filter(c => !/^plugin:|set_setting|get_setting/.test(c[0]));
        samples.push({ q: queries[k], n: count(), total: t1 - t0, dom: dom - t0, ipcStart: q.length ? Math.min(...q.map(c => c[1])) - t0 : null, ipc: q.map(c => [c[0], Math.round(c[1] - t0), Math.round(c[2] - c[1])]) });
      }
    }
    const ok = samples.filter(s => !s.timeout);
    const pct = (key, p) => { const a = ok.map(s => s[key]).filter(v => v != null).sort((x, y) => x - y); return a.length ? Math.round(a[Math.min(a.length - 1, Math.ceil(p * a.length) - 1)]) : null; };
    await put('ui.perf.result', {
      faces: total, valid: ok.length >= 75, discarded, samples: ok.length, timeouts: samples.length - ok.length, rafFallbacks, visibility: document.visibilityState, ipcWrapped, width: innerWidth, height: innerHeight,
      painted: { p50: pct('total', .5), p95: pct('total', .95) }, dom: { p50: pct('dom', .5), p95: pct('dom', .95) }, ipcStart: { p50: pct('ipcStart', .5), p95: pct('ipcStart', .95) },
      worst: ok.slice().sort((a, b) => b.total - a.total).slice(0, 6).map(s => ({ q: s.q, n: s.n, ms: Math.round(s.total), dom: Math.round(s.dom), ipc: s.ipc })),
      timedOut: samples.filter(s => s.timeout).slice(0, 4),
    });
  } catch (e) { await put('ui.perf.result', { error: String(e && e.stack || e).slice(0, 600) }); }
})();
