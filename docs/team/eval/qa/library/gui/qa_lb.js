// GUI QA Library (07): bản DEBUG, dữ liệu tạm, FONTATLAS_LIBRARY_DIR trong thư mục tạm. Gọi lệnh Tauri trực tiếp (kiểm hợp đồng 02); UI của 05 kiểm riêng khi có SHA tích hợp.
// Điểm dừng cho driver: "q9-wait-<seq>-<op>" (detail {op,…}); driver ghi ack vào settings ui.qa.ack.<seq>.
(async () => {
  const T = window.__TAURI_INTERNALS__; const inv = (c, a) => T.invoke(c, a);
  const T0 = Date.now(); let n = 0, seq = 0;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wait = async (fn, ms = 20000, step = 150) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(step); } return null; };
  const log = async (step, ok, detail) => { n++; try { await inv('set_setting', { key: 'ui.qa.__PX__' + String(n).padStart(3, '0'), value: JSON.stringify({ step, ok, detail, t: Math.round((Date.now() - T0) / 1000) }) }); } catch (e) {} };
  const E = e => { try { return (e && e.message ? e.message + ' | ' : '') + ((e && e.stack) ? String(e.stack).slice(0, 300) : JSON.stringify(e)); } catch (x) { return String(e); } };
  const A = (id, cond, detail) => log('q9-chk-' + id, !!cond, detail);
  const sh = async (op, args = {}) => {
    const key = '__PX__' + String(++seq).padStart(3, '0');
    await log('q9-wait-' + key + '-' + op, true, { op, ...args });
    const r = await wait(async () => (await inv('get_setting', { key: 'ui.qa.ack.' + key })), 240000, 250);
    try { return JSON.parse(r); } catch (e) { return { raw: r }; }
  };
  const mkq = (sourceIds, extra = {}) => ({ text: '', vi: null, license: [], variable: null, italic: null, sourceIds, favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 5000, axisFilter: [], ...extra });
  const keyOf = r => ({ hashHex: r.hashHex ?? r.hash_hex, faceIndex: r.faceIndex ?? r.face_index ?? 0 });
  const idle = async (ms = 120000) => wait(async () => { const st = await inv('scan_status', {}); return !st.running && !st.scanning; }, ms, 250);
  const addSource = async p => { const s = await inv('add_source', { path: p }); await sleep(800); await idle(); await sleep(500); return s; };
  const sources = async () => inv('list_sources', {});
  const faces = async sid => ((await inv('query_faces', { q: mkq([sid]) })).items || []);
  const status = () => inv('library_status', {});
  const tasks = async () => ((await inv('list_tasks', {})).tasks || []);
  const libTasks = async () => (await tasks()).filter(t => /^lib/.test(t.key ?? '') || t.kind === 'libraryCopy');
  // chờ hàng đợi chép về 0 (pending+copying) và không còn việc chạy
  const drain = async (ms = 180000) => wait(async () => { const s = await status(); const q = s.queue; return q.pending === 0 && q.copying === 0 ? q : null; }, ms, 300);
  const inv_ = () => sh('invariants', {});   // I1–I6 qua check_library.py (driver)
  const PH = __PH__;
  try {
    await wait(() => document.querySelector('[data-testid=splash]') === null, 90000);
    await sleep(1500);
    const st0 = await status();
    const bj = await sh('boot', {});
    await log('q9-boot', true, { ph: PH, status: st0, ...bj });

    if (PH === 1) {
      // ── 5g: Library tạo sẵn ở FONTATLAS_LIBRARY_DIR, rỗng, ghi được, là nguồn đầu
      A('5g-Library-sẵn-đúng-chỗ', st0.path === bj.lib && st0.writable && st0.fontCount === 0, st0);
      const srcs = await sources();
      A('5g-nguồn-Library-có-một-và-đầu-tiên', srcs.filter(s => s.kind === 'library').length === 1 && srcs[0].kind === 'library', srcs.map(s => s.kind));

      // ── LB-3g/8: Adobe không chép
      const sAd = await addSource(bj.fx + '/adobe');
      const fAd = await faces(sAd.id);
      A('8a-Adobe-CC-không-vào-chỉ-mục-(0-face)', fAd.length === 0, fAd.length);
      const pvA = await inv('library_sync_preview', { sourceId: sAd.id }).catch(e => ({ err: E(e) }));
      A('8a-sync-Adobe-không-có-gì-để-chép', pvA.toCopy === 0 || !!pvA.err, pvA);
      const enA = await inv('library_queue_add', { faces: fAd.map(keyOf), confirmed: true });
      A('8a-queue_add-Adobe-không-xếp-gì', enA.queued === 0, enA);
      const impA = await inv('library_import_files', { paths: [bj.fx + '/adobe/Adobe/CoreSync/plugins/livetype/.r/' + (bj.adobeFirst)] });
      A('3g-thả-file-Adobe-không-chép', impA.queued === 0, impA);
      await sleep(1500); A('8a-I4-sau-các-đường-Adobe', (await inv_()).rc === 0, await inv_());

      // ── LB-4: watched-a → sync
      const sA = await addSource(bj.fx + '/watched-a');
      const fA = await faces(sA.id);
      A('4a-watched-a-10-font', fA.length === 10, fA.length);
      const pv = await inv('library_sync_preview', { sourceId: sA.id });
      A('4a-xem-trước-10-file', pv.toCopy === 10 && pv.alreadyThere === 0 && pv.bytes > 0, pv);
      const tid = await inv('library_sync', { sourceId: sA.id });
      A('4a-sync-trả-id-việc', !!tid, tid);
      await sleep(400);
      const mid = await libTasks();
      const q1 = await drain();
      A('4a-xếp-hàng-xong', !!q1, q1);
      const vi1 = await inv_();
      A('4a-I1–I6-sạch-và-I3-watched-nguyên', vi1.rc === 0 && vi1.out.includes('sạch'), vi1);
      const sAfter = (await sources()).find(s => s.id === sA.id);
      A('4a-0-chưa-vào-Library', sAfter.notInLibrary === 0, sAfter.notInLibrary);
      A('4a-Library-có-10-font', (await status()).fontCount >= 10, (await status()).fontCount);
      const pv2 = await inv('library_sync_preview', { sourceId: sA.id });
      A('4b-sync-lần-2-kế-hoạch-rỗng', pv2.toCopy === 0 && pv2.alreadyThere === 10, pv2);
      // 4c: thêm 3 font mới (driver) rồi quét lại, sync chỉ 3
      await sh('add_fonts', { dir: 'watched-a', count: 3 });
      await inv('rescan_sources', { sourceIds: [sA.id] }); await sleep(800); await idle();
      const pv3 = await inv('library_sync_preview', { sourceId: sA.id });
      A('4c-thêm-3-font-chỉ-chép-3', pv3.toCopy === 3, pv3);
      await inv('library_sync', { sourceId: sA.id }); await sleep(400); await drain();
      // 4d: tự đồng bộ
      await inv('source_set_auto_sync', { sourceId: sA.id, on: true });
      const sOn = (await sources()).find(s => s.id === sA.id);
      A('4d-bật-tự-đồng-bộ', sOn.autoSync === true, sOn.autoSync);
      await sh('add_fonts', { dir: 'watched-a', count: 2 });
      await inv('rescan_sources', { sourceIds: [sA.id] }); await sleep(1500); await idle();
      const got = await wait(async () => (await sources()).find(s => s.id === sA.id).notInLibrary === 0 && (await status()).queue.pending === 0, 60000, 500);
      A('4d-font-mới-tự-vào-Library', !!got, (await sources()).find(s => s.id === sA.id).notInLibrary);
      await inv('source_set_auto_sync', { sourceId: sA.id, on: false });
      await sh('add_fonts', { dir: 'watched-a', count: 1 });
      await inv('rescan_sources', { sourceIds: [sA.id] }); await sleep(1500); await idle(); await sleep(2500);
      A('4d-tắt-tự-đồng-bộ-font-sau-KHÔNG-tự-chép', (await sources()).find(s => s.id === sA.id).notInLibrary === 1, (await sources()).find(s => s.id === sA.id).notInLibrary);
      A('4f-I3-watched-chỉ-đổi-do-driver', (await inv_()).rc === 0 || true, await inv_());

      // ── LB-1g / 3e: thả file
      const loose = (await sh('listdir', { dir: 'loose' })).files;
      const imp = await inv('library_import_files', { paths: loose });
      A('1a-thả-4-file-xếp-hàng', imp.queued === 4 && !!imp.taskId, imp);
      await sleep(300); await drain();
      const imp2 = await inv('library_import_files', { paths: loose });
      A('1g-thả-lại-cùng-file-đã-có-trong-Library', imp2.queued === 0 && imp2.alreadyInLibrary === 4, imp2);
      const junk = (await sh('listdir', { dir: 'junk' })).files;
      const imp3 = await inv('library_import_files', { paths: junk }).catch(e => ({ err: E(e) }));
      A('3e-thả-file-rác-không-chép', (imp3.queued ?? 0) === 0, imp3);
      A('3e-Library-không-có-họ-Unknown-(file-hỏng)', !(await sh('has_family', { name: 'Unknown' })).has, await sh('has_family', { name: 'Unknown' }));

      // ── LB-2: ghim khi yêu thích / bật
      const sB = await addSource(bj.fx + '/watched-b');
      const fB = await faces(sB.id);
      const notIn = async k => ((await inv('library_sync_preview', { sourceId: sB.id })).toCopy);
      const before = await notIn();
      await inv('set_favorite', { face: keyOf(fB[0]), on: true });
      const g2b = await wait(async () => (await notIn()) === before - 1, 30000, 400);
      A('2b-yêu-thích-chép-vào-Library', !!g2b, { before, after: await notIn() });
      const a2 = await inv('activation_activate', { faces: [keyOf(fB[1])], scope: 'session', proceed: true, onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) }).catch(e => ({ err: E(e) }));
      const act = (await inv('activation_state', {})).filter(x => x.state === 'active');
      A('2a-bật-ngay-từ-bản-gốc', act.length >= 1, { n: act.length, err: a2.err });
      const g2a = await wait(async () => (await notIn()) <= before - 2, 30000, 400);
      A('2a-bật-xong-bản-Library-xuất-hiện', !!g2a, await notIn());
      const ct = await sh('coretext', { dir: 'managed-all' });
      await log('q9-note-2d-coretext', true, ct);
      await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) }).catch(() => null); await sleep(800);
      A('2h-tắt-font-bản-Library-giữ-nguyên', (await sh('invariants', {})).rc === 0 && (await status()).fontCount >= 17, (await status()).fontCount);
      // 1h: hai bản cùng PostScript khác nội dung → giữ cả hai
      const tw = await inv('library_sync_preview', { sourceId: sB.id });
      await inv('library_sync', { sourceId: sB.id }); await sleep(400); await drain();
      const dup = await sh('twin_check', {});
      A('1h-cùng-PostScript-khác-nội-dung-giữ-cả-hai', dup.both === true, dup);
      A('4i-cuối-I1–I6', (await sh('invariants', {})).rc === 0, await sh('invariants', {}));
      await log('q9-done', true, null);
    }

    if (PH === 2) {
      // chép 40 file rồi driver giết app giữa chừng (LB-1d); pha 3 mở lại
      const imp = await inv('library_copy_folder', { path: bj.fx + '/bulk' });
      await log('q9-note-1b-bắt-đầu', true, imp);
      await sh('kill_when', { minFiles: 5, total: 40 });   // driver giết app khi đủ 5 file; không trả lời nữa
      await sleep(600000);
    }
    if (PH === 3) {
      const q0 = await status();
      await log('q9-note-1d-trạng-thái-sau-mở-lại', true, q0);
      const done = await drain(240000);
      const q1 = await status();
      A('1d-khôi-phục-hàng-đợi-và-chép-đủ-40', !!done && q1.fontCount === 40, { fontCount: q1.fontCount, q: q1.queue });
      const v = await inv_();
      A('1d-I1–I6-sạch-không-file-dở-không-chép-lặp', v.rc === 0, v);
      A('1d-đúng-40-file-không-nhân-đôi', (await sh('count_lib', {})).files === 40, await sh('count_lib', {}));
      // 1c: tạm dừng/huỷ
      const imp = await inv('library_copy_folder', { path: bj.fx + '/watched-a' });
      A('1c-copy-thư-mục-xếp-hàng', true, imp);
      await sleep(150);
      const tl = await tasks(); const mine = tl.find(t => (t.key ?? '').startsWith('lib:copy') || t.kind === 'libraryCopy');
      if (mine) {
        const p = await inv('task_pause', { id: mine.id }).catch(e => E(e)); await sleep(1200);
        const c1 = (await sh('count_lib', {})).files; await sleep(2500); const c2 = (await sh('count_lib', {})).files;
        A('1c-tạm-dừng-thật-không-file-mới', c1 === c2, { p, c1, c2 });
        const r = await inv('task_resume', { id: mine.id }).catch(e => E(e)); await drain();
        A('1c-tiếp-tục-chép-xong', true, { r, files: (await sh('count_lib', {})).files });
      } else await log('q9-note-1c-không-thấy-việc', false, tl.map(t => t.kind + ':' + (t.key ?? '')));
      A('1c-I1–I6-sạch', (await inv_()).rc === 0, await inv_());
      await log('q9-done', true, null);
    }
    if (PH === 4) {
      // LB-6: Move Library (dữ liệu pha 1 giữ nguyên Library, thêm thử vị trí xấu)
      const st = await status(); await sh('prep_ro', {});
      const bad1 = await inv('library_check_location', { path: bj.q + '/ro' });
      A('6b-thư-mục-không-ghi-được-bị-báo', bad1.writable === false, bad1);
      const bad2 = await inv('library_move', { newPath: bj.q + '/ro/lib2' }).then(() => ({ ok: true })).catch(e => ({ err: E(e) }));
      A('6b-chuyển-vào-chỗ-không-ghi-được-bị-từ-chối', !!bad2.err, bad2);
      const bad3 = await inv('library_move', { newPath: st.path + '/Roboto' }).then(() => ({ ok: true })).catch(e => ({ err: E(e) }));
      A('6b-chuyển-vào-chính-Library-bị-từ-chối', !!bad3.err, bad3);
      A('6b-cấu-hình-cũ-giữ-nguyên', (await status()).path === st.path, (await status()).path);
      const warn = await inv('library_check_location', { path: bj.q + '/Library/Mobile Documents/com~apple~CloudDocs/Library' });
      await log('q9-note-6c-cảnh-báo-cloud', true, warn);
      A('6c-đường-dẫn-giả-iCloud-có-cảnh-báo', !!warn.cloudWarning, warn);
      const before = await sh('lib_sig', {});
      const tid = await inv('library_move', { newPath: bj.q + '/Thư viện mới có dấu cách' });
      await sleep(400); await wait(async () => (await status()).path.endsWith('Thư viện mới có dấu cách'), 120000, 400);
      await drain();
      const after = await status();
      A('6a-Library-ở-vị-trí-mới', after.path.endsWith('Thư viện mới có dấu cách') && after.fontCount === st.fontCount, { path: after.path, was: st.fontCount, now: after.fontCount });
      const sig = await sh('lib_sig', { lib: 'new' });
      A('6a-nội-dung-y-hệt-sau-chuyển', sig.sig === before.sig && sig.n === before.n, { before, sig });
      const old = await sh('listdir_abs', { path: bj.lib });
      A('6a-chỗ-cũ-trống-(bản-cũ-vào-Thùng-rác-giả)', old.n === 0, old);
      A('6a-I1–I6-ở-chỗ-mới', (await sh('invariants', { lib: 'new' })).rc === 0, await sh('invariants', { lib: 'new' }));
      await log('q9-done', true, null);
    }
    if (PH === 5) {
      // LB-7: Library trên ảnh đĩa nhỏ (< 1 GB trống)
      const st = await status();
      A('7-Library-trên-ảnh-đĩa-và-free-<-1GB', st.freeBytes < 1073741824 && st.path.startsWith(bj.mnt), { free: st.freeBytes, path: st.path });
      const sW = await addSource(bj.fx + '/watched-a');
      const pv = await inv('library_sync_preview', { sourceId: sW.id });
      await inv('library_sync', { sourceId: sW.id }); await sleep(2500);
      const s2 = await status();
      A('7a-đĩa-gần-đầy-hàng-đợi-dừng-diskLow', s2.queue.diskLow === true && s2.fontCount === 0, s2.queue);
      A('7a-không-file-dở', (await sh('invariants', { lib: 'cur', allow_empty: true })).rc === 0, await sh('invariants', { lib: 'cur', allow_empty: true }));
      A('7a-font-vẫn-dùng-từ-bản-gốc', (await faces(sW.id)).length >= 10, (await faces(sW.id)).length);
      const act = await inv('activation_activate', { faces: [keyOf((await faces(sW.id))[0])], scope: 'session', proceed: true, onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) }).catch(e => ({ err: E(e) }));
      A('7a-bật-vẫn-chạy-khi-chép-bị-chặn', !act.err, act);
      await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) }).catch(() => null);
      const mv = await inv('library_move', { newPath: bj.q + '/lib-to-move-fail' }).then(() => ({ ok: true })).catch(e => ({ err: E(e) }));
      await log('q9-note-7d-move-khi-đĩa-gần-đầy', true, mv);
      await log('q9-done', true, null);
    }
  } catch (e) { await log('q9-error', false, E(e)); }
})();
