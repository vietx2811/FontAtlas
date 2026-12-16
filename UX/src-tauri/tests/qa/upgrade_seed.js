// Chạy trong app DEBUG bản CŨ (update_e2e.sh, ca upgrade): tạo dữ liệu người dùng trước khi nâng cấp. Không bật font nào.
(async () => {
  const inv = (c, a) => window.__TAURI_INTERNALS__.invoke(c, a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const log = (step, ok, detail) => inv('set_setting', { key: 'ui.qa.u' + Date.now() + Math.random().toString(36).slice(2, 6), value: JSON.stringify({ step, ok, detail: detail ?? null }) });
  const q = { text: null, vi: null, license: [], variable: null, italic: null, sourceIds: [], favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 100 };
  try {
    let src = null; for (let i = 0; i < 150 && !src; i++) { try { src = await inv('add_source', { path: '__SEED_DIR__' }); } catch (e) { await sleep(400); } }
    let faces = []; for (let i = 0; i < 300 && !(faces.length >= __SEED_N__); i++) { await sleep(400); faces = (await inv('query_faces', { q })).items.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex })); }
    await log('seed-library-scanned', faces.length >= __SEED_N__, { faces: faces.length });
    const a = await inv('create_collection', { name: 'Khách A', color: null });
    const b = await inv('create_collection', { name: 'Dự án Tết – Đặc biệt', color: null });
    await inv('create_collection', { name: 'Set rỗng', color: null });
    await inv('add_to_collection', { id: a.id, faces: faces.slice(0, 3) });
    await inv('add_to_collection', { id: b.id, faces: faces.slice(2, 5) });
    const t1 = await inv('create_tag', { name: 'Chữ tiêu đề' });
    const t2 = await inv('create_tag', { name: 'Rating 4' });
    await inv('tag_faces', { tagId: t1.id, faces: faces.slice(0, 2) });
    await inv('tag_faces', { tagId: t2.id, faces: faces.slice(3, 4) });
    for (const face of faces.slice(1, 3)) await inv('set_favorite', { face, on: true });
    await log('seed-user-data', true);
  } catch (e) { await log('seed-user-data', false, String(e?.message ?? JSON.stringify(e))); }
  await log('done-seed', true);
})();
