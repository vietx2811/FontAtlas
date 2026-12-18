// QA cập nhật đầu-cuối (update_e2e.sh): chạy trong app DEBUG thật. Sau khi cài, app tự mở lại và chạy lại chính tệp này với bản mới.
(async () => {
  const T = window.__TAURI_INTERNALS__;
  const inv = (c, a) => T.invoke(c, a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const MODE = '__MODE__', OLD = '__OLD__', NEW = '__NEW__';
  // Ca qua giao diện (ui/skip*): cửa sổ bị che thì WebView không vẽ khung hình (toast không dựng). Bước đỏ lúc đó (hoặc mất focus) và bước
  // "không có toast" xanh lúc bị che đều KHÔNG kết luận được: ghi windowEnv để report.py in ENV thay vì FAIL/OK. Lỗi thật vẫn đỏ.
  const NO_TOAST_STEPS = ['no-toast-after-update', 'skipped-version-no-toast-after-restart'];
  const judge = (mode, step, ok, detail, hidden, focused) => (/^(ui|skip)/.test(mode) && (ok ? hidden && NO_TOAST_STEPS.includes(step) : hidden || !focused)) ? { ok: false, detail: { windowEnv: [hidden ? 'cửa sổ bị che' : 'mất focus'], value: detail ?? null } } : { ok, detail };
  const log = async (step, ok, detail) => { const j = judge(MODE, step, ok, detail, document.visibilityState === 'hidden', document.hasFocus()); return inv('set_setting', { key: 'ui.qa.u' + Date.now() + Math.random().toString(36).slice(2, 6), value: JSON.stringify({ step, ok: j.ok, detail: j.detail }) }); };
  const status = () => inv('update_status');
  // FONTATLAS_QA_ACTIVATE=1 (chỉ khi chủ máy cho phép): nhờ app debug tự đưa cửa sổ lên trước (sự kiện qa-activate) để WebView vẽ khung hình.
  const front = async () => { if ('__ACTIVATE__' === '1') { try { await inv('plugin:event|emit', { event: 'qa-activate', payload: null }); } catch (e) {} await sleep(800); } };
  const settle = async () => { let s; for (let i = 0; i < 600; i++) { s = await status(); if (!['checking', 'downloading', 'installing'].includes(s.phase)) return s; await sleep(200); } return s; };

  // ===== Luồng QUA GIAO DIỆN (0.9.2): toast → Xem → lớp phủ ghi chú → Cài đặt / Bỏ qua. Chạy với dữ liệu tạm, feed 127.0.0.1, khoá ký thử. =====
  // MODE: ui = onboarding → toast → Xem → ghi chú vi/en → Cài đặt (sao lưu→tải→cài→mở lại, ghi %, rồi sau mở lại không còn toast);
  //       skip1 = toast → Xem → Bỏ qua (toast/overlay tắt, khoá ui.update.skipped = bản đó); skip2 = mở lại cùng dữ liệu: KHÔNG toast cho bản đó;
  //       skip3 = mở lại với feed bản mới hơn (__NEWER__): toast hiện lại.
  const NEWER = '__NEWER__';
  const doneStep = 'done-' + MODE;
  const wait = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = fn(); if (v) return v; } catch (e) {} await sleep(150); } return null; };
  const toastFor = v => [...document.querySelectorAll('[data-sonner-toast]')].find(e => e.textContent.includes('Font Atlas') && e.textContent.includes(v));
  const anyUpdateToast = () => [...document.querySelectorAll('[data-sonner-toast]')].find(e => /Font Atlas \d+\.\d+\.\d+/.test(e.textContent));
  const splashUp = () => !!document.querySelector('[data-testid=splash]');
  const onbUp = () => !!document.querySelector('.fa-onb');
  const finishOnboarding = async () => {
    const order = ['Đã hiểu', 'Không dùng', 'Bỏ qua', 'Tiếp tục', 'Bắt đầu', 'Vào thư viện'];
    for (let i = 0; i < 90; i++) {
      if (document.querySelector('.fa-lib') && !onbUp() && !document.querySelector('[role=dialog]')) return true;
      const sk = document.querySelector('.fa-onb [data-skip]'); if (sk && !sk.disabled) { sk.click(); await sleep(900); continue; } // "Bỏ qua hướng dẫn": thoát onboarding thẳng
      for (const tx of order) { const b = [...document.querySelectorAll('.fa-onb button, [role=dialog] button')].find(x => x.textContent.trim() === tx && !x.disabled); if (b) { b.click(); break; } }
      await sleep(700);
    }
    return false;
  };
  const uiFlow = async () => {
    await front();
    window.__faLocale && await wait(() => window.__faLocale, 20000); window.__faLocale?.('vi'); await sleep(300);
    const V = MODE === 'skip3' ? NEWER : NEW;
    const first = MODE === 'ui' || MODE === 'skip1';
    const st0 = await (async () => { for (let i = 0; i < 150; i++) { try { return await status(); } catch (e) { await sleep(200); } } return null; })();
    // Đang cài bản mới (sau khi mở lại): không còn gì để báo.
    if (st0 && st0.currentVersion === NEW && MODE === 'ui') {
      await wait(() => document.querySelector('.fa-lib'), 60000); await front(); await sleep(6000);
      await log('relaunched-new-version', true, st0);
      await log('no-toast-after-update', !anyUpdateToast(), { toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.slice(0, 80)) });
      await log(doneStep, true); return;
    }
    await log('start-old-version', st0 && st0.currentVersion === OLD, st0);
    let traceOn = true, lastTr = '';
    (async () => { while (traceOn) { const st = (() => { try { return window.__faNotices?.getState().notices.map(n => n.key + ':' + String(n.text).slice(0, 30)).join('|'); } catch (e) { return 'n/a'; } })(); const k = JSON.stringify([splashUp(), onbUp(), !!document.querySelector('.fa-lib'), [...document.querySelectorAll('[data-sonner-toast]')].length, st]); if (k !== lastTr) { lastTr = k; await log('trace', true, { splash: splashUp(), onb: onbUp(), lib: !!document.querySelector('.fa-lib'), toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.slice(0, 40)), store: st }); } await sleep(300); } })();
    if (first) {
      // Bản mới đã báo cho backend nhưng splash/onboarding còn hiện: CHƯA được có toast.
      
      let avail = null; for (let i = 0; i < 100 && !(avail && avail.phase === 'available'); i++) { avail = await status(); await sleep(200); }
      const blocked = splashUp() || onbUp();
      await log('toast-waits-splash-and-onboarding', avail.phase === 'available' && (!blocked || !anyUpdateToast()), { phase: avail.phase, version: avail.version, splash: splashUp(), onboarding: onbUp(), toastWhileBlocked: !!anyUpdateToast() });
      const ok = await finishOnboarding();
      await log('onboarding-finished', ok, { lib: !!document.querySelector('.fa-lib') });
    } else { await wait(() => document.querySelector('.fa-lib'), 60000); }
    await wait(() => !splashUp(), 25000);
    if (MODE === 'skip2') {
      // Cùng dữ liệu, cùng feed: backend vẫn thấy bản đó, nhưng giao diện phải im lặng (đã Bỏ qua).
      let s2 = null; for (let i = 0; i < 100 && !(s2 && s2.phase === 'available'); i++) { s2 = await status(); await sleep(200); }
      await front(); await sleep(8000);
      const skipped = await inv('get_setting', { key: 'ui.update.skipped' });
      await log('skipped-version-no-toast-after-restart', s2.phase === 'available' && s2.version === NEW && skipped === NEW && !anyUpdateToast(), { s2, skipped, toasts: [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent.slice(0, 80)) });
      await log(doneStep, true); return;
    }
    await front();
    const toast = await wait(() => toastFor(V), 40000);
    await log(MODE === 'skip3' ? 'newer-version-toast-returns' : 'update-toast-after-splash', !!toast && !splashUp() && !onbUp(), { toast: toast ? toast.textContent.slice(0, 80) : null, splash: splashUp(), onboarding: onbUp(), visibility: document.visibilityState, focused: document.hasFocus(), skipped: await inv('get_setting', { key: 'ui.update.skipped' }) });
    if (!toast) { await log(doneStep, false); return; }
    if (MODE === 'skip3') { await log(doneStep, true); return; }
    const view = [...toast.querySelectorAll('button')].find(b => b.textContent.trim() === 'Xem');
    view?.click();
    const notesEl = await wait(() => document.querySelector('[data-testid=update-notes]'), 8000);
    const dlg = () => document.querySelector('[role=dialog]');
    const vi = notesEl?.textContent ?? '';
    await log('overlay-notes-vi', !!notesEl && vi.includes('QA-VI-MARK') && !vi.includes('QA-EN-MARK') && (dlg()?.textContent ?? '').includes(V), { notes: vi.slice(0, 160), title: dlg()?.querySelector('h1,h2,h3,[class*=title]')?.textContent ?? null });
    window.__faLocale?.('en'); await sleep(600);
    const en = document.querySelector('[data-testid=update-notes]')?.textContent ?? '';
    await log('overlay-notes-en', en.includes('QA-EN-MARK') && !en.includes('QA-VI-MARK'), { notes: en.slice(0, 160) });
    window.__faLocale?.('vi'); await sleep(400);
    if (MODE === 'skip1') {
      document.querySelector('[data-testid=update-skip]')?.click();
      await wait(() => !document.querySelector('[data-testid=update-notes]') && !toastFor(V), 8000);
      const sk = await inv('get_setting', { key: 'ui.update.skipped' });
      await log('skip-closes-overlay-and-toast-saves-version', !document.querySelector('[data-testid=update-notes]') && !toastFor(V) && sk === NEW, { skipped: sk });
      await log(doneStep, true); return;
    }
    // ui: Cài đặt chạy luồng thật (sao lưu → tải → cài → mở lại). Ghi mọi thay đổi pha / chữ tiến độ / % TRƯỚC khi app mở lại.
    let last = '', stop = false; const seen = new Set(), pcts = new Set(), texts = new Set();
    const poller = (async () => { while (!stop) { try { const x = await status(); seen.add(x.phase); if (x.totalBytes) pcts.add(Math.round(x.downloadedBytes * 100 / x.totalBytes)); const tx = document.querySelector('.fa-upd-progress')?.textContent ?? ''; if (tx) texts.add(tx.slice(0, 70)); const key = x.phase + '|' + tx; if (key !== last) { last = key; await log('install-progress', true, { phase: x.phase, pct: x.totalBytes ? Math.round(x.downloadedBytes * 100 / x.totalBytes) : null, text: tx.slice(0, 70) }); } } catch (e) {} await sleep(25); } })();
    document.querySelector('[data-testid=update-install]')?.click();
    await log('install-clicked', true, null);
    await sleep(40000); stop = true; await poller;
    await log('install-restarts-app', false, { seen: [...seen], pcts: [...pcts], texts: [...texts], s: await status() }); await log(doneStep, false);
  };
  const attempt = async c => { try { await inv(c); return null; } catch (e) { return e && e.code ? e.code : String(e && e.message || e); } };
  try {
    let s = null; for (let i = 0; i < 150 && !s; i++) { try { s = await status(); } catch (e) { await sleep(200); } }
    // update_status chạy được trước khi kho mở xong, còn set_setting (log) thì chưa: chờ đọc được settings rồi mới làm bước đầu.
    for (let i = 0; i < 150; i++) { try { await inv('get_setting', { key: 'ui.qa.ready' }); break; } catch (e) { await sleep(200); } }
    if (['ui', 'skip1', 'skip2', 'skip3'].includes(MODE)) { await uiFlow(); return; }
    if (s.currentVersion === NEW) { await log('relaunched-new-version', MODE === 'good', s); await log('done', true); return; }
    await log('start-old-version', s.currentVersion === OLD && s.phase !== 'disabled', s);
    s = await settle(); // lần kiểm tự động lúc mở app có thể đang chạy
    const checkErr = await attempt('update_check'); s = await settle();
    await log('update-available', !checkErr && s.phase === 'available' && s.version === NEW, { checkErr, s });
    const downloadErr = await attempt('update_download'); s = await settle();
    if (MODE === 'badsig') {
      await log('bad-signature-rejected', downloadErr === 'update_signature' && s.phase !== 'ready', { downloadErr, s });
      const installErr = await attempt('update_install'); s = await settle();
      await log('bad-signature-not-installable', installErr === 'update_none' && s.currentVersion === OLD, { installErr, s });
      await log('done', true); return;
    }
    await log('downloaded-and-verified', !downloadErr && s.phase === 'ready' && s.downloadedBytes > 0, { downloadErr, s });
    if (MODE === 'busy') {
      // Nhập một thư mục nhiều tệp (tác vụ "task.import") rồi thử cài ngay khi nó đang chạy.
      const col = await inv('create_collection', { name: 'QA bận', color: null });
      const importing = inv('import_paths_into', { paths: ['__MANY__'], target: { kind: 'collection', id: col.id }, onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
      let importErr = null; importing.catch(e => { importErr = e && e.message || String(e); });
      const running = async () => (await inv('list_tasks')).tasks.some(t => t.titleKey === 'task.import');
      let seen = false; for (let i = 0; i < 100 && !(seen = await running()); i++) await sleep(50);
      const installErr = seen ? await attempt('update_install') : null;
      const stillRunning = await running(); s = await status();
      await log('busy-import-blocks-install', seen && installErr === 'update_busy' && s.phase === 'ready' && s.currentVersion === OLD, { seen, stillRunning, installErr, importErr, s });
      await inv('import_paths_cancel'); try { await importing; } catch (e) {}
      await log('done', true); return;
    }
    await log('install-requested', true, null);
    const installErr = await attempt('update_install'); // thành công thì app mở lại trước khi tới dòng dưới
    await sleep(15000);
    await log('install-restarts-app', false, { installErr, s: await status() }); await log('done', false);
  } catch (e) { await log('update-flow-error', false, String(e && e.stack || e && e.message || JSON.stringify(e)).slice(0, 600)); await log('done', false); }
})();
