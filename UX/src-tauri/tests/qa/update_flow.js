// QA cập nhật đầu-cuối (update_e2e.sh): chạy trong app DEBUG thật. Sau khi cài, app tự mở lại và chạy lại chính tệp này với bản mới.
(async () => {
  const T = window.__TAURI_INTERNALS__;
  const inv = (c, a) => T.invoke(c, a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const MODE = '__MODE__', OLD = '__OLD__', NEW = '__NEW__';
  const log = async (step, ok, detail) => inv('set_setting', { key: 'ui.qa.u' + Date.now() + Math.random().toString(36).slice(2, 6), value: JSON.stringify({ step, ok, detail }) });
  const status = () => inv('update_status');
  const settle = async () => { let s; for (let i = 0; i < 600; i++) { s = await status(); if (!['checking', 'downloading', 'installing'].includes(s.phase)) return s; await sleep(200); } return s; };
  const attempt = async c => { try { await inv(c); return null; } catch (e) { return e && e.code ? e.code : String(e && e.message || e); } };
  try {
    let s = null; for (let i = 0; i < 150 && !s; i++) { try { s = await status(); } catch (e) { await sleep(200); } }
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
