// Chạy trong app DEBUG bản CŨ (ca upgrade): tạo dữ liệu người dùng trước khi nâng cấp.
// Cả hai bản build của ca này dùng FakeEngine: "bật font" chỉ ghi vào user.db, không đăng ký gì vào hệ thống.
(async () => {
  const T = window.__TAURI_INTERNALS__;
  const inv = (c, a) => T.invoke(c, a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const log = (step, ok, detail) => inv('set_setting', { key: 'ui.qa.u' + Date.now() + Math.random().toString(36).slice(2, 6), value: JSON.stringify({ step, ok, detail: detail ?? null }) });
  const channel = () => '__CHANNEL__:' + T.transformCallback(() => {});
  const q = { text: null, vi: null, license: [], variable: null, italic: null, sourceIds: [], favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 100 };
  const step = async (name, fn) => { try { const d = await fn(); await log(name, true, d); } catch (e) { await log(name, false, String(e?.message ?? JSON.stringify(e)).slice(0, 300)); } };
  const key = r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex });
  let faces = [], a, b;
  await step('seed-library-scanned', async () => {
    let added = false; for (let i = 0; i < 150 && !added; i++) { try { await inv('add_source', { path: '__SEED_DIR__' }); added = true; } catch (e) { if (i === 149) throw e; await sleep(400); } }
    let total = 0; for (let i = 0; i < 3000 && !(total >= __SEED_N__ && !(await inv('scan_status')).running); i++) { await sleep(1000); total = (await inv('query_faces', { q: { ...q, limit: 1 } })).total; }
    if (total < __SEED_N__) throw new Error('chỉ quét được ' + total);
    // face của 6 font mẫu (không thuộc đám hàng loạt)
    faces = (await inv('query_faces', { q: { ...q, limit: 500 } })).items.filter(r => !r.family.startsWith('QA Bulk')).map(key);
    if (faces.length < 6) faces = (await inv('query_faces', { q })).items.slice(0, 6).map(key);
    return { total, picked: faces.length };
  });
  await step('seed-sets-tags-favorites', async () => {
    a = await inv('create_collection', { name: 'Khách A', color: null });
    b = await inv('create_collection', { name: 'Dự án Tết – Đặc biệt', color: null });
    await inv('create_collection', { name: 'Set rỗng', color: null });
    await inv('add_to_collection', { id: a.id, faces: faces.slice(0, 3) });
    await inv('add_to_collection', { id: b.id, faces: faces.slice(2, 5) });
    const t1 = await inv('create_tag', { name: 'Chữ tiêu đề' });
    const t2 = await inv('create_tag', { name: 'Rating 4' });
    await inv('tag_faces', { tagId: t1.id, faces: faces.slice(0, 2) });
    await inv('tag_faces', { tagId: t2.id, faces: faces.slice(3, 4) });
    for (const face of faces.slice(1, 3)) await inv('set_favorite', { face, on: true });
  });
  await step('seed-pairing', async () => {
    const c = await inv('create_case', { name: 'Pairing QA – Tết', brief: null, settings: null });
    const combo = await inv('create_combo', { caseId: c.id, name: 'Phương án 1', fromCombo: null });
    await inv('set_combo_slot', { comboId: combo.id, role: 'heading', face: faces[0], note: 'tiêu đề', style: null });
    await inv('set_combo_slot', { comboId: combo.id, role: 'body', face: faces[1], note: null, style: null });
    await inv('create_combo', { caseId: c.id, name: 'Phương án 2', fromCombo: combo.id });
  });
  await step('seed-settings', async () => {
    await inv('set_settings', { patch: { embedEnabled: null, licenseNoticeAck: true, uiLang: 'vi', sampleText: 'Chữ mẫu QA – Ắằ Đđ', projectViDefault: false, keepActiveOnExit: true, rescanOnLaunch: false, cloudPreviewDownload: false, cloudWatch: false, cloudAutoDownload: false, aiMcpRead: null, aiMcpCases: null, aiMcpOpenOnly: null, aiMcpActivate: null, aiMcpPaths: null, aiMcpPreviews: null, aiMcpFiles: null, onlineSourcesEnabled: false, updateCheckOnLaunch: null } });
    await inv('set_setting', { key: 'ui.qaseed.layout', value: JSON.stringify({ sidebar: 312, view: 'grid' }) });
  });
  await step('seed-activations-fake', async () => {
    await inv('activation_activate_collection', { collectionId: a.id, scope: null, proceed: true, onProgress: channel() });
    await inv('activation_activate', { faces: faces.slice(4, 6), scope: null, proceed: true, onProgress: channel() });
    const st = await inv('activation_state');
    return JSON.stringify(st).slice(0, 200);
  });
  await log('done-seed', true);
})();
