// Chạy trong app DEBUG bản CŨ sau khi khôi phục bản sao lưu: app mở được và đọc được dữ liệu hay không.
(async () => {
  const inv = (c, a) => window.__TAURI_INTERNALS__.invoke(c, a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const log = (step, ok, detail) => inv('set_setting', { key: 'ui.qa.u' + Date.now() + Math.random().toString(36).slice(2, 6), value: JSON.stringify({ step, ok, detail: detail ?? null }) });
  const q = { text: null, vi: null, license: [], variable: null, italic: null, sourceIds: [], favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 1 };
  try {
    let cols = null, total = 0, err = null;
    for (let i = 0; i < 200 && !(cols && total >= __LIB_MIN__); i++) { try { cols = await inv('list_collections'); total = (await inv('query_faces', { q })).total; } catch (e) { err = e?.message ?? JSON.stringify(e); } await sleep(1500); }
    await log('rollback-reads-sets', !!cols && cols.length === 3, { sets: cols?.map(c => c.name + ':' + c.itemCount), err });
    // __LIB_MIN__ = 0: chỉ khôi phục user.db khi "quét lại khi mở" tắt. docs/guide/rollback-0.9.3.md: thư viện trống cho tới khi quét.
    if (__LIB_MIN__ === 0) { await sleep(20000); total = (await inv('query_faces', { q })).total; }
    await log('rollback-reads-library', __LIB_MIN__ === 0 ? total === 0 : total >= __LIB_MIN__, { total, err });
    let ui = false; for (let i = 0; i < 60 && !ui; i++) { ui = !!document.querySelector('.fa-lib, .fa-onb'); await sleep(500); }
    await log('rollback-ui-up', ui, { text: document.body.innerText.slice(0, 200) });
  } catch (e) { await log('rollback-error', false, String(e?.message ?? e).slice(0, 300)); }
  await log('done-rollback', true);
})();
