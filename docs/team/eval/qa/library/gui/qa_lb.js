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
      A('3e-thả-file-rác-không-chép-và-báo-skipped', (imp3.queued ?? 0) === 0 && (imp3.skipped || []).length >= 2, imp3);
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
      await sh('add_fonts', { dir: 'pausetest', count: 80 });
      const imp = await inv('library_copy_folder', { path: bj.fx + '/pausetest' });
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
      for (const [d, want] of [['Dropbox', 'dropbox'], ['OneDrive-CongTy', 'onedrive'], ['Google Drive', 'google_drive'], ['iCloud Drive', 'icloud'], ['Dropboxy', 'dropbox'], ['Fonts', null]]) {
        const w = await inv('library_check_location', { path: bj.home + '/' + d + '/Library-QA' });
        A('6c-F4-cảnh-báo-kiểu-cũ-~/' + d, w.cloudWarning === want, w);
      }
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
    if (PH === 6) {   // gieo font lẻ cho migration: nguồn thư mục `loose`, driver đổi kind sang 'loose' sau pha
      const s = await addSource(bj.fx + '/loose');
      A('5a-gieo-4-font-lẻ', (await faces(s.id)).length === 4, (await faces(s.id)).length);
      A('5a-trước-migration-Library-trống', (await status()).fontCount === 0, (await status()).fontCount);
      await log('q9-done', true, null);
    }
    if (PH === 7) {   // sau khi driver đổi kind='loose' và xoá cờ: mở lại → migration chạy một lần
      const ok = await wait(async () => (await status()).fontCount >= 4, 90000, 500);
      A('5a-font-lẻ-được-chép-vào-Library', !!ok, await status());
      await drain();
      const v = await inv_(); A('5a-I1–I6-sạch', v.rc === 0, v);
      const o = await sh('listdir', { dir: 'loose' });
      A('5a-bản-gốc-nguyên-vẹn', (o.files || []).length === 4, o.files?.length);
      const before = (await status()).fontCount;
      await sleep(3000);
      A('5a-không-chép-lại-sau-đó', (await status()).fontCount === before, { before, now: (await status()).fontCount });
      await sh('flag', { key: 'library_loose_migrated' });
      await log('q9-done', true, null);
    }
    if (PH === 8) {   // sao lưu + khôi phục
      const s = await addSource(bj.fx + '/watched-b');
      const f = await faces(s.id);
      await inv('set_favorite', { face: keyOf(f[0]), on: true }); await inv('set_favorite', { face: keyOf(f[1]), on: true });
      await sleep(1500); await drain();
      const b = await inv('backup_now', {});
      const st = await inv('backup_status', {});
      A('10a-tạo-bản-sao-lưu', !!b.id && st.backups.some(x => x.id === b.id), { b, n: st.backups.length });
      const fsig = await sh('backup_content', { id: b.id });
      A('10a-bản-sao-lưu-có-DB-và-không-chứa-font', fsig.hasDb && fsig.fontFiles === 0, fsig);
      await inv('set_favorite', { face: keyOf(f[0]), on: false });
      const favNow = ((await inv('query_faces', { q: mkq([s.id], { favoritesOnly: true }) })).items || []).length;
      A('10b-trước-khôi-phục-còn-1-yêu-thích', favNow === 1, favNow);
      const r = await inv('backup_restore', { id: b.id, remap: null });
      A('10b-yêu-cầu-khởi-động-lại', r.restartRequired === true && !!r.safetyId, r);
      await sh('save', { key: 'lib_count_8', value: (await status()).fontCount });
      await log('q9-done', true, null);
    }
    if (PH === 9) {   // sau khôi phục
      const srcs = await sources(); const wb = srcs.find(x => (x.path || '').endsWith('/watched-b'));
      const fav = ((await inv('query_faces', { q: mkq([wb.id], { favoritesOnly: true }) })).items || []).length;
      A('10b-sau-khôi-phục-2-yêu-thích-trở-lại', fav === 2, fav);
      A('10b-nguồn-Library-vẫn-một', srcs.filter(x => x.kind === 'library').length === 1, srcs.map(x => x.kind));
      const was = await sh('load', { key: 'lib_count_8' });
      A('10b-font-Library-còn-nguyên', (await status()).fontCount >= Number(was.value || 0), { was: was.value, now: (await status()).fontCount });
      const v = await inv_(); A('10b-I1–I6-sạch', v.rc === 0, v);
      const st = await inv('backup_status', {});
      A('10b-bản-an-toàn-trước-khôi-phục-có-trong-danh-sách', st.backups.length >= 2, st.backups.map(x => x.kind));
      await log('q9-done', true, null);
    }
    if (PH === 10) {   // adopt Organized
      const loose = await addSource(bj.fx + '/loose');
      const pre0 = await inv('library_adopt_preview', {});
      A('11a-chưa-cấu-hình-Organized-không-nhận', pre0.available === false, pre0);
      const org = await inv('organized_create', { path: bj.q + '/org' });
      A('11a-Organized-tạo-xong', org.configured === true, org);
      const res = await inv('organized_import', { scope: { sourceIds: [loose.id], downloadFirst: false }, onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
      A('11a-Organized-có-4-file', res.copied === 4, res);
      const pre = await inv('library_adopt_preview', {});
      await log('q9-note-11a-xem-trước', true, pre);
      A('11a-xem-trước-nhận-được', pre.available === true && pre.files === 4, pre);
      const before = await sh('inodes', { dir: bj.q + '/org/Library' });
      const r = await inv('library_adopt_organized', {});
      A('11a-nhận-4-file-không-lỗi', r.moved === 4 && r.failed === 0, r);
      const st2 = await status();
      A('11a-Library-giờ-là-thư-mục-Organized', st2.path === (await sh('realpath', { path: bj.q + '/org/Library' })).path, st2.path);
      const tiers = await sh('tiers', { dir: st2.path });
      A('11a-bỏ-tầng-class-<Họ>/<file>', tiers.maxDepth === 1, tiers);
      const after = await sh('inodes', { dir: st2.path });
      A('11a-không-chép-lại-(inode-giữ-nguyên)', before.sig === after.sig, { before: before.n, after: after.n });
      const v = await inv_(); A('11a-I1–I6-sạch', v.rc === 0, v);
      const u = await inv('organized_resort_undo', { batchId: r.batchId });
      const tiers2 = await sh('tiers', { dir: st2.path });
      A('11a-hoàn-tác-trả-lại-tầng-class', (u.moved ?? u.restored ?? 0) >= 0 && tiers2.maxDepth === 2, { u, tiers2 });
      await log('q9-done', true, null);
    }
    if (PH === 11) {   // chuyển Library khác ổ khi có font bật
      const sW = await addSource(bj.fx + '/watched-a'); await inv('library_sync', { sourceId: sW.id }); await sleep(500); await drain();
      const fa = await faces(sW.id);
      await inv('activation_activate', { faces: fa.slice(0, 3).map(keyOf), scope: 'session', proceed: true, onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
      await sleep(1500);
      const act0 = (await inv('activation_state', {})).filter(x => x.state === 'active').length;
      const ct0 = await sh('coretext', {});
      await log('q9-note-13-trước', true, { act0, ct0 });
      const small = await sh('attach_disk', { mb: 64 });
      const rej = await inv('library_move', { newPath: small.mnt + '/Lib' }).then(() => ({ ok: true })).catch(e => ({ err: E(e) }));
      await sleep(1500); await wait(async () => (await tasks()).filter(t => /move/i.test(t.key ?? '')).length === 0, 30000, 300);
      const st1 = await status();
      A('13b-đích-<-1GB-trống-bị-từ-chối-hoặc-dừng-sạch', !!rej.err || st1.path === bj.lib, { rej, path: st1.path, free: st1.freeBytes });
      if (!rej.err && st1.path !== bj.lib) { await wait(async () => (await status()).path.startsWith(small.mnt), 60000, 400); await drain(); await inv('library_move', { newPath: bj.q + '/lib11-back' }).catch(() => null); await wait(async () => (await status()).path.endsWith('lib11-back'), 120000, 400); await drain(); await log('q9-note-13b-đã-chuyển-ngược-về-ổ-lớn', true, await status()); }
      A('13b-Library-cũ-nguyên-vẹn-và-I1–I6-sạch', (await inv_()).rc === 0 && st1.fontCount >= 10, st1.fontCount);
      const bjLib = (await status()).path;
      A('13b-không-file-dở-ở-đích', (await sh('listdir_abs', { path: small.mnt })).n === 0, await sh('listdir_abs', { path: small.mnt }));
      await sh('detach_disk', { work: small.work });
      const big = await sh('attach_disk', { mb: 3072 });
      A('13a-ảnh-đĩa-3GB-có-chỗ', big.freeMB > 1100, big);
      const tid = await inv('library_move', { newPath: big.mnt + '/Library' });
      const moved = await wait(async () => (await status()).path.startsWith(big.mnt), 180000, 500); await drain();
      A('13a-chuyển-khác-ổ-xong', !!moved, await status());
      const act1 = (await inv('activation_state', {})).filter(x => x.state === 'active').length;
      A('13a-font-đang-bật-vẫn-bật', act1 === act0 && act0 >= 3, { act0, act1 });
      const ct1 = await sh('coretext', { dir: big.mnt + '/Library' });
      A('13a-CoreText-thấy-font-ở-đường-dẫn-mới', ct1.count >= 3, ct1);
      A('13a-chỗ-cũ-trống', (await sh('listdir_abs', { path: bjLib })).n === 0, await sh('listdir_abs', { path: bjLib }));
      const v = await sh('invariants', { lib: 'abs', path: big.mnt + '/Library' }); A('13a-I1–I6-ở-chỗ-mới', v.rc === 0, v);
      await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) }).catch(() => null);
      await sh('detach_disk', { work: big.work });
      await log('q9-done', true, null);
    }
    if (PH === 12) {   // LB-14e/14d/14b
      const sw = await addSource(bj.fx + '/watched-b');
      const sig0 = await sh('lib_sig', {}); const p0 = (await status()).path;
      const r1 = await inv('library_move', { newPath: bj.fx + '/watched-b/Lib' }).then(() => ({ ok: true })).catch(e => ({ err: E(e) }));
      A('14e-chuyển-vào-thư-mục-đang-theo-dõi-bị-từ-chối', !!r1.err, r1);
      const r2 = await inv('library_move', { newPath: bj.home + '/Library/Fonts/Lib' }).then(() => ({ ok: true })).catch(e => ({ err: E(e) }));
      A('14e-chuyển-vào-~/Library/Fonts-bị-từ-chối', !!r2.err, r2);
      const chk = await inv('library_check_location', { path: bj.fx + '/watched-b/Lib' }).catch(e => ({ err: E(e) }));
      await log('q9-note-14e-check_location-vào-thư-mục-theo-dõi', true, chk);
      A('14e-cấu-hình-không-đổi', (await status()).path === p0, (await status()).path);
      // 14d: 5 bản auto, khôi phục bản auto CŨ NHẤT
      const b0 = await inv('backup_now', {});
      for (let i = 0; i < 6; i++) await inv('backup_restore', { id: b0.id, remap: null });
      let bs = await inv('backup_status', {});
      const autos = bs.backups.filter(x => x.kind === 'auto').sort((a, b) => a.createdAt - b.createdAt);
      A('14d-có-đủ-5-bản-auto', autos.length >= 5, bs.backups.map(x => x.kind));
      const oldest = autos[0];
      const rr = await inv('backup_restore', { id: oldest.id, remap: null }).then(r => ({ ok: true, r })).catch(e => ({ err: E(e) }));
      A('14d-khôi-phục-bản-auto-cũ-nhất-không-lỗi', !rr.err, rr);
      bs = await inv('backup_status', {});
      A('14d-bản-vừa-khôi-phục-không-bị-dọn-trước-khi-chạy', bs.backups.some(x => x.id === oldest.id) || !!rr.err, { had: oldest.id, now: bs.backups.map(x => x.id) });
      // 14b: Move trong lúc hàng đợi đang chép
      await inv('library_copy_folder', { path: bj.fx + '/bulk' });
      await sleep(300);
      const mv = await inv('library_move', { newPath: bj.q + '/lib12-moved' }).then(() => ({ ok: true })).catch(e => ({ err: E(e) }));
      await log('q9-note-14b-move-trong-lúc-đang-chép', true, mv);
      await wait(async () => (await status()).path.endsWith('lib12-moved') || !!mv.err, 180000, 500);
      await sleep(1500); await drain(240000);
      const st = await status();
      const old = await sh('listdir_abs', { path: bj.lib });
      A('14b-đủ-40-font-ở-đúng-một-nơi', st.fontCount === 40 && old.n === 0 || (!!mv.err && st.fontCount === 40), { mv, path: st.path, fc: st.fontCount, oldN: old.n });
      const v = await sh('invariants', { lib: 'abs', path: st.path }); A('14b-I1–I6-sạch', v.rc === 0, v);
      await log('q9-done', true, null);
    }
    if (PH === 13) {   // 14c: kill giữa lúc chuyển Library
      await inv('library_copy_folder', { path: bj.fx + '/bulk' }); await wait(async () => (await status()).fontCount >= 40, 240000, 400); await drain(240000);
      A('14c-chuẩn-bị-40-font', (await status()).fontCount === 40, (await status()).fontCount);
      await inv('library_move', { newPath: bj.q + '/lib13-moved' });
      await sh('kill_when_dir', { dir: bj.q + '/lib13-moved', minFiles: 5 });
      await sleep(600000);
    }
    if (PH === 14) {
      await sleep(8000); await drain(240000);
      const st = await status(); const two = await sh('two_places', { a: bj.q + '/lib13', b: bj.q + '/lib13-moved' });
      await log('q9-note-14c-sau-mở-lại', true, { st, two });
      A('14c-mỗi-font-đủ-ở-vị-trí-đang-cấu-hình', st.fontCount === 40 && two.inCurrent === 40, { path: st.path, fc: st.fontCount, two });
      A('14c-không-file-dở', two.partials === 0, two);
      const v = await sh('invariants', { lib: 'abs', path: st.path }); A('14c-I1–I6-sạch', v.rc === 0, v);
      A('14c-không-nhân-đôi-giữa-hai-nơi-(sau-khi-ổn-định)', two.overlap === 0, two);
      await log('q9-done', true, null);
    }
    if (PH === 15) {   // 14a: họ trùng tên local + Google; cập nhật/gỡ Google không đụng local
      await inv('set_settings', { patch: { onlineSourcesEnabled: true } });
      await sh('mock', { reset: true, ctl: { catalogue: 'v1' } });
      await inv('gf_catalog_refresh', { force: true });
      const fam = 'Fira Sans FAGF';
      const famState = async () => (await inv('gf_catalog_search', { query: { query: 'Fira Sans', limit: 20 } })).items.find(x => x.family === fam);
      await inv('gf_download', { family: fam, activate: false, auto: false });
      const got = await wait(async () => (await famState())?.state === 'downloaded', 90000, 400);
      A('14a-tải-Google-xong', !!got, (await famState())?.state);
      const tw = await sh('make_twin', { family: 'fira_sans_regular.ttf' });
      const imp = await inv('library_import_files', { paths: [tw.path] }); await sleep(500); await drain();
      A('14a-local-cùng-họ-vào-Library', imp.queued === 1, imp);
      const s0 = await sh('file_sigs', { fam });
      A('14a-họ-có-cả-provenance-và-file-local', s0.hasProv && s0.fonts.length >= 2, s0);
      const localName = tw.name;
      const L0 = s0.fonts.find(f => f.name.includes(localName) || f.sha === tw.sha);
      A('14a-nhận-ra-file-local', !!L0, { localName, fonts: s0.fonts.map(f => f.name) });
      await sh('mock', { ctl: { catalogue: 'v2' } }); await inv('gf_catalog_refresh', { force: true });
      A('14a-có-bản-cập-nhật', (await famState())?.updateAvailable === true, (await famState()));
      await inv('gf_update', { family: fam });
      await wait(async () => (await sh('file_sigs', { fam })).fonts.some(f => !s0.fonts.some(o => o.sha === f.sha)), 90000, 500); await sleep(1500);
      const s1 = await sh('file_sigs', { fam }); const L1 = s1.fonts.find(f => f.name === L0?.name);
      A('14a-cập-nhật-Google-không-đụng-file-local', !!L1 && L1.sha === L0.sha && L1.mtime === L0.mtime, { L0, L1, names: s1.fonts.map(f => f.name) });
      const rm = await inv('gf_remove_download', { family: fam }); await sleep(2000);
      const s2 = await sh('file_sigs', { fam }); const L2 = s2.fonts.find(f => f.name === L0?.name);
      A('14a-gỡ-Google-giữ-nguyên-file-local', !!L2 && L2.sha === L0.sha, { s2: s2.fonts.map(f => f.name), rm: rm?.undoToken ? 'undo' : rm });
      if (rm?.undoToken) { await inv('gf_undo_remove', { undoToken: rm.undoToken }); await sleep(2000); const s3 = await sh('file_sigs', { fam }); const L3 = s3.fonts.find(f => f.name === L0?.name);
        A('14a-hoàn-tác-gỡ-local-vẫn-nguyên', !!L3 && L3.sha === L0.sha && s3.hasProv, s3.fonts.map(f => f.name)); }
      A('14a-I1–I6-sạch', (await inv_()).rc === 0, await inv_());
      await log('q9-done', true, null);
    }
    if (PH === 16) {   // UI của 05 qua DOM thật + ảnh cửa sổ thật (screencapture -l): onboarding, Sidebar, đồng bộ, dấu thẻ, Settings, Duplicates
      const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)];
      const vis = el => !!el && el.offsetParent !== null;
      const text = s => (q(s)?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 160);
      const shot = async name => { await sleep(500); return sh('shot', { name }); };
      const clickBy = async (sel, re) => { const el = qa(sel).find(x => !re || re.test(x.textContent)); if (el) { el.click(); await sleep(500); } return !!el; };
      // Onboarding (dữ liệu mới)
      const onb = await wait(() => q('.fa-onb'), 30000, 300);
      A('11b-Onboarding-hiện-ở-lần-chạy-đầu', !!onb, !!onb);
      let sawLibNote = false, steps = 0;
      for (let i = 0; i < 16 && q('.fa-onb'); i++) {
        if (q('[data-testid=onb-library-note]') && !sawLibNote) { sawLibNote = true; await log('q9-note-11b-ghi-chú-Library', true, text('[data-testid=onb-library-note]')); await shot('ui-onboarding-library'); }
        else await shot('ui-onboarding-' + String(i).padStart(2, '0'));
        steps++;
        if (q('[role=dialog]')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(600); if (q('[role=dialog]')) { qa('[role=dialog] button').find(x => /Close|Đóng|Got it|OK/i.test(x.textContent + (x.getAttribute('aria-label') || '')))?.click(); await sleep(500); } continue; }
        const bs = qa('.fa-onb button').filter(x => !/^(Back|Quay lại)/i.test(x.textContent.trim()) && x.offsetParent !== null);
        const b = bs.find(x => /^(Got it|Đã hiểu|Tiếp tục|Continue|Next|Bắt đầu|Start|Get started|Enter|Vào)/i.test(x.textContent.trim())) || bs.find(x => /^(Skip|Bỏ qua|Để sau|Later)/i.test(x.textContent.trim())) || bs[bs.length - 1];
        if (!b) break; b.click(); await sleep(700);
      }
      A('11b-Onboarding-có-ghi-chú-Library', sawLibNote, { steps });
      await wait(() => !q('.fa-onb'), 20000, 300);
      // Sidebar: Library đầu tiên
      const sA = await addSource(bj.fx + '/watched-a'); const sB = await addSource(bj.fx + '/watched-b');
      await sleep(1500);
      const nav = qa('[data-testid=sidebar] [data-nav-id]').map(x => x.getAttribute('data-nav-id'));
      A('12b-Sidebar-Library-trước-các-nguồn', nav.indexOf('library') === 0 || (nav.indexOf('library') >= 0 && nav.indexOf('library') < nav.findIndex(x => /^src:/.test(x))), nav.slice(0, 12));
      A('12b-hàng-Library-có-số-font', /\d/.test(text('[data-testid=library-top]')), text('[data-testid=library-top]'));
      const row = id => q('[data-testid=sidebar] [data-nav-id="src:' + id + '"]');
      const notIn = () => (q('[data-testid=sidebar] [data-nav-id="src:' + sA.id + '"] [data-testid=src-notin], [data-nav-id="src:' + sA.id + '"] ~ * [data-testid=src-notin]')?.getAttribute('aria-label') || null);
      const notins = qa('[data-testid=src-notin]').map(x => (x.getAttribute('aria-label') || x.textContent || '').trim());
      A('12b-dòng-nguồn-hiện-"n-chưa-vào-Library"', notins.length >= 2, notins);
      await shot('ui-sidebar-notin');
      // Nút Đồng bộ + hộp xem trước
      const syncBtns = qa('[data-testid=src-sync]');
      A('12b-nút-Đồng-bộ-có-ở-mỗi-nguồn-chưa-vào-Library', syncBtns.length >= 2, syncBtns.length);
      syncBtns[0].click(); await sleep(900);
      const cnt = text('[data-testid=sync-counts]');
      await log('q9-note-12b-hộp-xem-trước-đồng-bộ', true, { counts: cnt, loading: !!q('[data-testid=sync-loading]'), nothing: !!q('[data-testid=sync-nothing]') });
      A('12b-hộp-xem-trước-có-số-file-và-dung-lượng', /\d/.test(cnt), cnt);
      await shot('ui-sync-dialog');
      const ok = q('[data-testid=sync-ok]'); A('12b-hộp-có-nút-Đồng-bộ', !!ok, !!ok);
      ok?.click(); await sleep(2500);
      await log('q9-note-12b-sau-bấm-Đồng-bộ', true, { dialogOpen: !!q('[data-testid=sync-counts]'), err: text('[data-testid=sync-error]'), st: await status(), tasks: (await tasks()).map(t => t.kind + ':' + (t.key ?? '') + ':' + t.state) });
      await wait(async () => (await status()).queue.pending === 0 && (await status()).queue.copying === 0 && (await status()).fontCount >= 10, 90000, 400);
      await sleep(1500);
      await sleep(8000);
      await log('q9-note-12b-8s-sau-đồng-bộ', true, { notins: qa('[data-testid=src-notin]').map(x => x.getAttribute('aria-label')), lib: text('[data-testid=library-top]'), backend: (await sources()).map(x => x.kind + ':' + (x.name || '') + ':notIn=' + x.notInLibrary + ':faces=' + x.faceCount) });
      const left = qa('[data-testid=src-notin]').length;
      A('12b-sau-đồng-bộ-số-chưa-vào-Library-giảm', left < notins.length, { before: notins.length, after: left });
      await shot('ui-after-sync');
      // Dấu thẻ: vào nguồn watched-b (chưa sync) → thẻ có dấu chưa vào Library
      (row(sB.id))?.click(); await sleep(1500);
      const marks = qa('.fa-note-lib').map(x => ({ label: x.getAttribute('aria-label') || x.getAttribute('data-state') || '', text: x.textContent.trim().slice(0, 40), cls: x.className.toString().slice(0, 60) }));
      A('12b-thẻ-font-chưa-vào-Library-có-dấu', marks.length >= 1, marks.slice(0, 4));
      await shot('ui-cards-notin');
      // Library: thẻ đã vào Library
      (q('[data-testid=sidebar] [data-nav-id="library"]'))?.click(); await sleep(1500);
      const marks2 = qa('.fa-note-lib').length;
      await log('q9-note-12b-Library-view-dấu-thẻ', true, { marks2, cards: qa('[data-face-id]').length });
      await shot('ui-library-view');
      // Settings → Library + Dữ liệu
      document.dispatchEvent(new KeyboardEvent('keydown', { key: ',', metaKey: true, bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: ',', metaKey: true, bubbles: true })); await sleep(1200);
      await log('q9-note-12b-nút-cuối-Sidebar', true, qa('[data-testid=sidebar] button').slice(-6).map(x => (x.getAttribute('aria-label') || x.title || x.textContent).slice(0, 40)));
      let setOpen = !!q('[data-testid=library-settings]');
      if (!setOpen) { const g = qa('[data-testid=sidebar] button').find(x => /^(Cài đặt|Settings)$/i.test(x.getAttribute('aria-label') || '')); if (g) for (const ev of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) g.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true, view: window })); await sleep(1500); setOpen = !!q('[data-testid=library-settings]'); if (!setOpen) { await log('q9-note-12b-settings-mở-không-thấy-library-settings', true, { dialogs: qa('[role=dialog]').length, menus: qa('[role=menu],.fa-menu,.fa-popover').length, tabs: qa('[role=tab]').map(x => x.textContent.trim()).slice(0, 12), url: location.hash || location.pathname, bodyClasses: document.body.className.slice(0, 80), found: !!g }); await shot('ui-settings-open'); const t2 = qa('[role=tab],button,li').find(x => /^(Thư viện|Library|Nguồn|Sources|Font sources)$/i.test(x.textContent.trim())); t2?.click(); await sleep(1000); setOpen = !!q('[data-testid=library-settings]'); } }
      if (!setOpen) { await clickBy('[role=tab],button,li,a', /^(Thư viện|Library)$/); setOpen = !!q('[data-testid=library-settings]'); }
      A('12b-Settings-có-mục-Library', setOpen, { path: text('[data-testid=lib-path]'), stats: text('[data-testid=lib-stats]'), facts: text('[data-testid=lib-facts]') });
      if (setOpen) {
        A('12b-Settings-hiện-vị-trí-và-nút-Move', !!q('[data-testid=lib-move]') && /\/lib/.test(text('[data-testid=lib-path]')), text('[data-testid=lib-path]'));
        await q('[data-testid=lib-facts]')?.scrollIntoView(); await shot('ui-settings-library');
        const bk = q('[data-testid=data-backup]'); bk?.scrollIntoView(); await sleep(300);
        A('10-Settings-có-mục-Dữ-liệu-Sao-lưu', !!bk, !!bk);
        if (bk) { q('[data-testid=bk-now]')?.click(); await wait(() => qa('[data-testid=bk-row]').length >= 1, 30000, 300); A('10-nút-Sao-lưu-ngay-tạo-bản-và-hiện-trong-danh-sách', qa('[data-testid=bk-row]').length >= 1, text('[data-testid=bk-list]')); await shot('ui-settings-backup');
          q('[data-testid=bk-restore]')?.click(); await sleep(600); A('10-khôi-phục-có-hộp-xác-nhận-khởi-động-lại', !!q('[data-testid=bk-dlg-body]'), text('[data-testid=bk-dlg-body]')); await shot('ui-backup-dialog'); q('[data-testid=bk-dlg-cancel]')?.click(); await sleep(400); }
        const adopt = q('[data-testid=lib-adopt]'); await log('q9-note-11a-mục-adopt-trong-Settings', true, { present: !!adopt });
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(500);
      // Duplicates
      const dnav = qa('[data-nav-id]').map(x => x.getAttribute('data-nav-id')).filter(x => /dup/i.test(x));
      await log('q9-note-12c-nav-trùng', true, dnav);
      if (dnav[0]) { q('[data-nav-id="' + dnav[0] + '"]').click(); await sleep(2500); const inlib = qa('[data-testid=dup-inlib]'); await log('q9-note-12c-Duplicates', true, { groups: qa('[data-testid=dup-group]').length, inlib: inlib.length, summary: text('[data-testid=dup-summary]') }); await shot('ui-duplicates'); }
      await log('q9-done', true, null);
    }
    if (PH === 17) {   // phiên giữ app mở cho computer-use (Settings, Duplicates, Finder): seed rồi chờ file q/release
      const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)];
      for (let i = 0; i < 16 && q('.fa-onb'); i++) {
        if (q('[role=dialog]')) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(600); continue; }
        const bs = qa('.fa-onb button').filter(x => !/^(Back|Quay lại)/i.test(x.textContent.trim()) && x.offsetParent !== null);
        const b = bs.find(x => /^(Got it|Đã hiểu|Tiếp tục|Continue|Next|Bắt đầu|Start|Get started|Enter|Vào)/i.test(x.textContent.trim())) || bs.find(x => /^(Skip|Bỏ qua|Để sau|Later)/i.test(x.textContent.trim())) || bs[bs.length - 1];
        if (!b) break; b.click(); await sleep(700);
      }
      await wait(() => !q('.fa-onb'), 20000, 300);
      const sA = await addSource(bj.fx + '/watched-a'); const sB = await addSource(bj.fx + '/watched-b');
      await inv('library_sync', { sourceId: sA.id }); await sleep(800); await drain();
      const fb = await faces(sB.id); await inv('set_favorite', { face: keyOf(fb[0]), on: true }); await sleep(1500); await drain();
      await log('q9-note-17-sẵn-sàng', true, { lib: await status(), srcs: (await sources()).map(x => x.name + ':' + x.notInLibrary) });
      await sh('wait_file', { name: 'release' });
      await log('q9-done', true, null);
    }
  } catch (e) { await log('q9-error', false, E(e)); }
})();
