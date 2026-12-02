// GUI QA Online Sources (07): bản DEBUG, dữ liệu tạm, mock catalogue/file server, FONTATLAS_NET_LOCALONLY=1. Điểm dừng cho driver: bước "q9-wait-<seq>-<op>" (detail = {op,…}); driver ghi kết quả vào settings ui.qa.ack.<seq>.
(async () => {
  const T = window.__TAURI_INTERNALS__;
  const inv = (c, a) => T.invoke(c, a);
  const T0 = Date.now(); let n = 0;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wait = async (fn, ms = 20000, step = 100) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(step); } return null; };
  const log = async (step, ok, detail) => { n++; try { await inv('set_setting', { key: 'ui.qa.__PX__' + String(n).padStart(3, '0'), value: JSON.stringify({ step, ok, detail, t: Math.round((Date.now() - T0) / 1000) }) }); } catch (e) {} };
  const ch = cb => '__CHANNEL__:' + T.transformCallback(x => { try { cb(x && x.message !== undefined ? x.message : x); } catch (e) {} });
  const quiet = () => '__CHANNEL__:' + T.transformCallback(() => {});
  const keyOf = r => ({ hashHex: r.hashHex ?? r.hash_hex, faceIndex: r.faceIndex ?? r.face_index ?? 0 });
  const mkq = (text, sourceIds, extra = {}) => ({ text, vi: null, license: [], variable: null, italic: null, sourceIds, favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 2000, axisFilter: [], ...extra });
  const E = e => { try { return (e && e.message ? e.message + ' | ' : '') + ((e && e.stack) ? String(e.stack).slice(0, 300) : JSON.stringify(e)); } catch (x) { return String(e); } };
  const q = s => document.querySelector(s);
  const qa = s => [...document.querySelectorAll(s)];
  const snap = async name => { try { document.getAnimations().forEach(x => { try { x.finish(); } catch (e) {} }); } catch (e) {} await sleep(120); try { await inv('plugin:event|emit', { event: 'qa-snap', payload: name }); } catch (e) {} await sleep(600); };
  const go = async (name, settle = 0) => { await log('q9-wait-' + name, true, null); if (settle) await sleep(settle); };
  const srcByDir = async d => (await inv('list_sources', {})).find(x => (x.path ?? '').replace(/\/+$/, '').endsWith('/' + d));
  const idle = async (ms = 120000) => wait(async () => { const st = await inv('scan_status', {}); return !st.running && !st.scanning; }, ms, 250);
  const addSource = async (p, d) => { await inv('add_source', { path: p }); const s = await wait(() => srcByDir(d), 15000); await sleep(800); await idle(); await sleep(600); return s; };
  const facesOf = async sid => ((await inv('query_faces', { q: mkq('', [sid]) })).items || []);
  const totalFaces = async () => ((await inv('list_sources', {})).reduce((a, s) => a + (s.faceCount || 0), 0));
  const pathOf = f => f.path ?? f.row?.path ?? null;
  const num = () => qa('[data-testid=task-num]').map(x => x.textContent.trim());
  const toasts = () => qa('[role=status],[data-testid=toast],.fa-toast').map(x => x.textContent.trim().slice(0, 100));
  // Quan sát khay: ghi mỗi lần trạng thái đổi (nút, các dòng, vòng). Tự mở popover để thấy dòng.
  const OB = { ev: [], on: false, last: '' };
  const state = () => ({ btn: !!q('[data-testid=task-button]'), label: q('[data-testid=task-button]')?.getAttribute('aria-label') ?? null, count: q('[data-testid=task-count]')?.textContent ?? null, ring: !!q('[data-testid=task-ring]'), rows: qa('[data-testid=task-row]').map(r => (r.getAttribute('data-kind') || '') + '|' + (r.getAttribute('data-state') || '') + '|' + r.textContent.trim().replace(/\s+/g, ' ').slice(0, 90)) });
  setInterval(() => { if (!OB.on) return; const b = q('[data-testid=task-button]'); if (b && !q('[data-testid=task-popover]') && OB.autoOpen !== false) b.click(); const s = state(); const k = JSON.stringify(s); if (k !== OB.last) { OB.last = k; OB.ev.push({ t: Date.now(), ...s }); } }, 30);
  const obStart = () => { OB.ev = []; OB.last = ''; OB.on = true; OB.autoOpen = true; return Date.now(); };
  const obStop = () => { OB.on = false; };
  const doneRe = /Xong|Done|✓/;
  const kindSeen = (k, since = 0) => OB.ev.filter(e => e.t >= since && e.rows.some(r => r.startsWith(k + '|')));
  const lingerOf = (kind, since) => { // từ lúc dòng kind báo xong tới lúc nút khay biến mất
    const done = OB.ev.find(e => e.t >= since && e.rows.some(r => r.startsWith(kind + '|') && doneRe.test(r)));
    if (!done) return { doneAt: null, goneAt: null, lingerMs: null };
    const gone = OB.ev.find(e => e.t > done.t && !e.btn);
    return { doneAt: done.t - since, goneAt: gone ? gone.t - since : null, lingerMs: gone ? gone.t - done.t : null };
  };
  const compact = since => OB.ev.filter(e => e.t >= since).slice(0, 14).map(e => ({ dt: e.t - since, btn: e.btn, count: e.count, rows: e.rows.map(x => x.slice(0, 70)) }));
  const closePop = async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(250); };
  const waitNoTray = async (ms = 20000) => { OB.autoOpen = false; await closePop(); const r = await wait(() => !q('[data-testid=task-button]'), ms, 200); OB.autoOpen = true; return !!r; };

  await wait(() => window.__faLocale, 20000); window.__faLocale?.('vi'); await sleep(500);
  const PH = __PH__;
  const A = (id, cond, detail) => log('q9-chk-' + id, !!cond, detail);
  let seq = 0;
  // sh: nhờ driver (shell/python) làm việc ngoài app rồi trả kết quả JSON (mock điều khiển, broker ensure, kiểm thư mục tải, CoreText…)
  const sh = async (op, args = {}) => {
    const key = '__PX__' + String(++seq).padStart(3, '0');   // duy nhất theo pha: ack của pha trước còn trong DB
    await log('q9-wait-' + key + '-' + op, true, { op, ...args });
    const r = await wait(async () => (await inv('get_setting', { key: 'ui.qa.ack.' + key })), 180000, 250);
    try { return JSON.parse(r); } catch (e) { return { raw: r }; }
  };
  const fam = async (name) => (await inv('gf_catalog_search', { query: { query: name, limit: 20 } })).items.find(x => x.family === name) || null;
  const stateOf = async (name) => (await fam(name))?.state ?? null;
  const updFlag = async (name) => (await fam(name))?.updateAvailable ?? null;   // M8: state chỉ còn notDownloaded|downloaded|active; cờ riêng updateAvailable
  const live = async () => ((await inv('list_tasks', {})).tasks || []).filter(t => t.kind === 'onlineDownload');
  const rowsOnline = () => qa('[data-testid=task-row]').filter(r => (r.getAttribute('data-kind') || '') === 'onlineDownload').map(r => ({ state: r.getAttribute('data-state'), text: r.textContent.trim().replace(/\s+/g, ' ').slice(0, 120) }));
  // job: chạy một lệnh gf_* trả id việc; chờ việc hết chạy; trả các dòng khay onlineDownload MỚI xuất hiện từ lúc bắt đầu (lấy từ nhật ký quan sát khay, không phải dòng cũ còn lưu lại)
  const job = async (fn, ms = 90000) => {
    const t0 = Date.now(); const base = rowsOnline().map(r => r.state + '|' + r.text); let tid = null, err = null; try { tid = await fn(); } catch (e) { err = E(e); return { tid: null, err, sawRunning: false, rows: [], toasts: toasts() }; }
    let saw = false, progress = [];
    while (Date.now() - t0 < ms) { const l = await live(); const mine = l.find(t => t.id === tid); if (mine) { saw = true; progress.push(mine.done + '/' + (mine.total ?? '?')); } else if (saw || Date.now() - t0 > 3000) break; await sleep(60); }
    await sleep(900);
    const rows = OB.ev.filter(e => e.t >= t0).flatMap(e => e.rows).filter(r => r.startsWith('onlineDownload|')).map(r => { const [, state, ...t] = r.split('|'); return { state, text: t.join('|') }; });
    const uniq = []; rows.forEach(r => { if (!base.includes(r.state + '|' + r.text) && !uniq.some(x => x.state === r.state && x.text === r.text)) uniq.push(r); });
    return { tid, err, sawRunning: saw, progress: [...new Set(progress)].slice(0, 12), rows: uniq, toasts: toasts() };
  };
  const lastRow = (j, name) => [...j.rows].reverse().find(r => !name || r.text.includes(name)) || null;
  const okRow = r => !!r && r.state === 'done';
  const failedJob = (j, name) => { const r = lastRow(j, name); return failRow(r) || (!okRow(r) && (j.toasts || []).length > 0); };   // lỗi hiện ở khay (dòng failed) hoặc thông báo
  const failRow = r => !!r && r.state === 'failed';
  const activeOf = async () => (await inv('activation_state', {})).filter(x => x.state === 'active');
  const TIDY = [];   // họ đã bật, tắt lại cuối pha
  const gotoGf = async () => { const el = qa('[data-testid=sidebar] *').find(x => x.children.length === 0 && /^Google Fonts$/.test(x.textContent.trim())); el?.click(); await sleep(900); return !!el; };
  try {
    await wait(() => q('[data-testid=splash]') === null && (q('.fa-onb') || q('.fa-lib')), 90000);
    for (let i = 0; i < 20 && q('.fa-onb'); i++) { [...document.querySelectorAll('button')].find(x => /^(Bỏ qua|Skip|Để sau|Đã hiểu|Tiếp tục|Bắt đầu|Vào thư viện)/.test(x.textContent.trim()))?.click(); await sleep(500); }
    await sleep(800); obStart();
    const folder = await inv('gf_managed_folder', {});
    await log('q9-boot', true, { ph: PH, managed: folder.path, writable: folder.writable, trashBefore: (await sh('trash', { mark: 'begin' })).count });

    if (PH === 1) {
      // ── 1. danh mục
      const mk = await sh('mock', { reset: true, ctl: { catalogue: 'v1' } });
      let st = await inv('gf_catalog_refresh', { force: true });
      A('1a-catalogue', st.available && st.familyCount === 10 && !st.offline && st.enabled, st);
      const lg = await sh('mocklog', {});
      A('1b-chỉ-loopback-và-1-yêu-cầu-catalogue', lg.paths.length >= 1 && lg.paths.every(p => p === '/release/gf-catalog.json.gz'), lg);
      const r = await inv('gf_catalog_search', { query: { query: 'Roboto', limit: 5 } });
      A('1c-tìm-Roboto', r.items[0]?.family === 'Roboto FAGF' && r.items[0].state === 'notDownloaded', r.items.map(x => x.family + ':' + x.state));
      const vi = await inv('gf_catalog_search', { query: { vietnamese: true, limit: 50 } });
      A('1d-lọc-tiếng-Việt', vi.total === 8, vi.total);
      const pv = await inv('gf_preview_fetch', { families: ['Oswald FAGF'] });
      A('1e-xem-trước-không-tải-họ', pv.length === 1 && (await stateOf('Oswald FAGF')) === 'notDownloaded', pv);
      await gotoGf(); await snap('p1-1-google-fonts');

      // ── 2. tải + bật thật (scope Session)
      let j = await job(() => inv('gf_download', { family: 'Oswald FAGF', activate: true, auto: false }));
      const rowO = lastRow(j, 'Oswald');
      A('2a-việc-tải-xong', j.sawRunning && okRow(rowO), { j: { err: j.err, progress: j.progress }, rowO });
      await sleep(800);
      A('2b-họ-đang-bật', (await stateOf('Oswald FAGF')) === 'active', await stateOf('Oswald FAGF'));
      const act = await activeOf();
      const m1 = await sh('managed', { expect: ['Oswald FAGF'], cat: 'v1' });
      A('2c-thư-mục-tải-sạch', m1.rc === 0, m1);
      const ct = await sh('coretext', { dir: 'managed' });
      A('2d-CoreText-có-font-đã-bật', ct.count >= 1, ct);
      A('2e-activation_state-active', act.length >= 1, act.length);
      await snap('p1-2-oswald-active'); TIDY.push('Oswald FAGF');
      await inv('gf_deactivate', { family: 'Oswald FAGF' }); await sleep(800);
      A('2f-tắt-không-xoá-file', (await stateOf('Oswald FAGF')) === 'downloaded' && (await sh('managed', { expect: ['Oswald FAGF'], cat: 'v1' })).rc === 0 && (await sh('coretext', { dir: 'managed' })).count === 0, await stateOf('Oswald FAGF'));
      TIDY.pop();

      // ── 3. sha sai
      await sh('mock', { reset: true, ctl: { corrupt: ['Roboto-Regular.ttf'] } });
      j = await job(() => inv('gf_download', { family: 'Roboto FAGF', activate: true, auto: false }));
      A('3a-sha-sai-việc-lỗi', failedJob(j, 'Roboto'), { j: { err: j.err }, rows: j.rows, toasts: j.toasts });
      A('3b-không-bật-không-file-dở', (await stateOf('Roboto FAGF')) === 'notDownloaded' && (await sh('managed', { expect: ['Oswald FAGF'], cat: 'v1' })).rc === 0, await stateOf('Roboto FAGF'));
      A('3c-thư-viện-không-có-font-mới', !(await activeOf()).some(x => /roboto/i.test(JSON.stringify(x))), null);
      await snap('p1-3-sha-sai');
      await sh('mock', { reset: true });
      j = await job(() => inv('gf_download', { family: 'Roboto FAGF', activate: false, auto: false }));
      A('3d-thử-lại-sau-khi-sửa-thành-công', !failedJob(j, 'Roboto') && (await stateOf('Roboto FAGF')) === 'downloaded' && (await sh('managed', { expect: ['Oswald FAGF', 'Roboto FAGF'], cat: 'v1' })).rc === 0, { rows: j.rows });
      // họ nhiều file: chỉ file italic hỏng ⇒ cả họ bị huỷ nguyên tử
      await sh('mock', { reset: true, ctl: { corrupt: ['LibreBaskerville-Italic'] } });
      j = await job(() => inv('gf_download', { family: 'Libre Baskerville FAGF', activate: true, auto: false }));
      A('3e-họ-2-file,-1-file-hỏng:-hỏng-cả-họ,-không-nửa-họ', failedJob(j, 'Libre') && (await sh('managed', { expect: ['Oswald FAGF', 'Roboto FAGF'], cat: 'v1' })).rc === 0, { rows: j.rows });
      await sh('mock', { reset: true });

      // ── 4. huỷ giữa chừng
      await sh('mock', { reset: true, ctl: { bytes_per_sec: 20000 } });
      const t4 = Date.now(); const pj = job(() => inv('gf_download', { family: 'Open Sans FAGF', activate: true, auto: false }));
      await sleep(1500); const cx = await inv('gf_cancel_download', { family: 'Open Sans FAGF' }); const j4 = await pj;
      A('4a-huỷ-giữa-chừng', cx === true && !okRow(lastRow(j4, 'Open')) && (await stateOf('Open Sans FAGF')) === 'notDownloaded', { cx, rows: j4.rows, ms: Date.now() - t4 });
      A('4b-không-file-dở', (await sh('managed', { expect: ['Oswald FAGF', 'Roboto FAGF'], cat: 'v1' })).rc === 0, null);
      const lg4 = await sh('mocklog', { clear: true }); await sleep(2500); const lg4b = await sh('mocklog', {});
      A('4c-sau-huỷ-mock-không-còn-yêu-cầu-mới', lg4b.paths.length === 0, lg4b);
      await sh('mock', { reset: true });

      // ── 5. đường tự động (broker /v1/ensure như payload plugin)
      const ens = (fam, extra = {}) => sh('ensure', { family: fam, doc: 'poster.indd', miss: true, ...extra });
      await sh('mocklog', { clear: true });
      let e1 = await ens('Playfair Display FAGF');
      A('5a-ensure-có-trên-Google-→-fetching', ['fetching', 'activated'].includes(e1.status), e1);
      await wait(async () => (await inv('gf_auto_recent', {})).some(x => x.family === 'Playfair Display FAGF'), 60000, 300);
      const rec = await inv('gf_auto_recent', {});
      A('5b-gf_auto_recent-có-họ', rec.some(x => x.family === 'Playfair Display FAGF' && x.faceCount >= 1), rec);
      A('5c-đã-bật-+-thư-mục-tải', (await stateOf('Playfair Display FAGF')) === 'active' && (await sh('managed', { expect: ['Oswald FAGF', 'Roboto FAGF', 'Playfair Display FAGF'], cat: 'v1' })).rc === 0, await stateOf('Playfair Display FAGF'));
      await snap('p1-5-auto-fetched');
      let e2 = await ens('Playfair Display FAGF'); A('5d-hỏi-lại-→-đã-có', ['activated', 'already_active'].includes(e2.status), e2);
      const und = await inv('gf_auto_undo', { family: 'Playfair Display FAGF' }); await sleep(800);
      A('5e-Hoàn-tác-tắt-font,-file-còn', und.undone >= 1 && (await stateOf('Playfair Display FAGF')) === 'downloaded', und);
      const e3 = await ens('Source Code Pro FAGF', { miss: false }); const l3 = await sh('mocklog', {});
      A('5f-miss:false-→-không-tải', e3.status !== 'fetching' && !l3.paths.some(p => /sourcecodepro/.test(p)), { e3, paths: l3.paths });
      const e4 = await ens('Nonexistent Sans'); A('5g-họ-không-có-trên-Google-→-missing', e4.status === 'missing', e4);
      const l4 = await sh('mocklog', {}); A('5h-không-yêu-cầu-/raw-cho-họ-không-có', !l4.paths.some(p => /nonexistent/i.test(p)), l4.paths);
      // tắt nguồn trực tuyến
      await inv('set_settings', { patch: { onlineSourcesEnabled: false } }); await sleep(500); await sh('mocklog', { clear: true });
      const e5 = await ens('Fira Sans FAGF'); await sleep(2500); const l5 = await sh('mocklog', {});
      A('5i-tắt-nguồn-→-missing,-mock-0-yêu-cầu', e5.status === 'missing' && l5.paths.length === 0, { e5, n: l5.paths.length });
      let ref5 = null; try { ref5 = await inv('gf_catalog_refresh', { force: true }); } catch (e) { ref5 = { err: E(e) }; }
      const st5 = await inv('gf_catalog_status', {}); const l5b = await sh('mocklog', {});
      A('5j-tắt-nguồn-→-không-gọi-mạng-khi-làm-mới', st5.enabled === false && l5b.paths.length === 0, { ref5, st5 });
      await inv('set_settings', { patch: { onlineSourcesEnabled: true } }); await sleep(500);

      // ── 6. cập nhật v1 → v2 (chỉ phát hiện + lỗi; áp dụng cần Thùng rác nên cần FONTATLAS_TRASH_DIR)
      j = await job(() => inv('gf_download', { family: 'Fira Sans FAGF', activate: false, auto: false }));
      A('6a-tải-Fira-v1', okRow(lastRow(j, 'Fira')), { rows: j.rows });
      await sh('mock', { reset: true, ctl: { catalogue: 'v2' } });
      st = await inv('gf_catalog_refresh', { force: true });
      const upd = await inv('gf_updates_list', {});
      A('6b-chỉ-Fira-có-bản-cập-nhật', st.familyCount === 11 && upd.length === 1 && upd[0].family === 'Fira Sans FAGF' && upd[0].fromCommit !== upd[0].toCommit, { n: st.familyCount, upd });
      const s6 = { fira: await stateOf('Fira Sans FAGF'), firaUpd: await updFlag('Fira Sans FAGF'), oswald: await stateOf('Oswald FAGF'), oswaldUpd: await updFlag('Oswald FAGF'), milt: await stateOf('Miltonian FAGF') };
      A('6c-trạng-thái-thẻ-(cờ-updateAvailable-chỉ-ở-Fira)', s6.fira === 'downloaded' && s6.firaUpd === true && s6.oswald === 'downloaded' && s6.oswaldUpd === false && s6.milt === 'notDownloaded', s6);
      const only = await inv('gf_catalog_search', { query: { updatesOnly: true, limit: 20 } });
      A('6c2-lọc-updatesOnly-chỉ-trả-Fira', only.total === 1 && only.items[0]?.family === 'Fira Sans FAGF', only.items.map(x => x.family));
      A('6d-không-tự-cập-nhật-(file-v1-nguyên)', (await sh('managed', { expect: ['Oswald FAGF', 'Roboto FAGF', 'Playfair Display FAGF', 'Fira Sans FAGF'], cat: 'v1' })).rc === 0, null);
      await gotoGf(); await snap('p1-6-update-available');
      await sh('mock', { ctl: { corrupt: ['FiraSans-Regular.ttf'] } });
      const ju = await job(() => inv('gf_update', { family: 'Fira Sans FAGF' }));
      A('6e-cập-nhật-với-file-v2-hỏng:-việc-báo-lỗi', failedJob(ju, 'Fira'), { err: ju.err, rows: ju.rows, toasts: ju.toasts });
      A('6e2-...-và-giữ-bản-cũ-(file-v1,-vẫn-có-cập-nhật)', (await sh('managed', { expect: ['Oswald FAGF', 'Roboto FAGF', 'Playfair Display FAGF', 'Fira Sans FAGF'], cat: 'v1' })).rc === 0 && (await updFlag('Fira Sans FAGF')) === true, { st: await stateOf('Fira Sans FAGF'), upd: await updFlag('Fira Sans FAGF') });
      await sh('mock', { reset: true });
      // 6f: cập nhật THẬT (bản cũ vào Thùng rác giả <data>/trash-sim, không phải ~/.Trash)
      const ALL4 = ['Oswald FAGF', 'Roboto FAGF', 'Playfair Display FAGF', 'Fira Sans FAGF'];
      const ts0 = await sh('fsinfo', { dir: 'trash' });
      const jo = await job(() => inv('gf_update', { family: 'Fira Sans FAGF' }));
      await sleep(800);
      const upd2 = await inv('gf_updates_list', {}); const tsA = await sh('fsinfo', { dir: 'trash' });
      A('6f-cập-nhật-thật:-việc-xong,-hết-"có-cập-nhật"', okRow(lastRow(jo, 'Fira')) && upd2.length === 0 && (await stateOf('Fira Sans FAGF')) === 'downloaded' && (await updFlag('Fira Sans FAGF')) === false && (await inv('gf_catalog_search', { query: { updatesOnly: true, limit: 5 } })).total === 0, { rows: jo.rows, err: jo.err, upd2 });
      A('6g-sau-cập-nhật-thư-mục-tải-khớp-catalogue-v2', (await sh('managed', { expect: ALL4, cat: 'v2' })).rc === 0, null);
      A('6h-bản-cũ-vào-Thùng-rác-giả-(không-phải-Thùng-rác-thật)', tsA.files.length > ts0.files.length && tsA.files.some(f => /FiraSans-Regular\.ttf$/.test(f.rel)), { before: ts0.files.length, after: tsA.files.length, names: tsA.files.slice(0, 6).map(f => f.rel) });
      await sh('mock', { reset: true, ctl: { catalogue: 'v2' } });

      // ── 6b. gỡ bản tải + Hoàn tác (Thùng rác giả)
      const mng = await sh('fsinfo', { dir: 'managed' }); const tsB = await sh('fsinfo', { dir: 'trash' });
      const rm = await inv('gf_remove_download', { family: 'Roboto FAGF' });
      await sleep(800);
      const mng2 = await sh('fsinfo', { dir: 'managed' }); const tsC = await sh('fsinfo', { dir: 'trash' });
      A('R1-gỡ-bản-tải:-file-vào-Thùng-rác-giả,-họ-hết-tải', rm.trashed >= 2 && !!rm.undoToken && (await stateOf('Roboto FAGF')) === 'notDownloaded' && tsC.files.length >= tsB.files.length + rm.trashed && !mng2.files.some(f => /^Roboto FAGF\//.test(f.rel)), { rm, before: tsB.files.length, after: tsC.files.length });
      A('R2-các-họ-khác-còn-nguyên', (await sh('managed', { expect: ['Oswald FAGF', 'Playfair Display FAGF', 'Fira Sans FAGF'], cat: 'v2' })).rc === 0, null);
      let badTok = null; try { await inv('gf_undo_remove', { undoToken: 'khong-co-token' }); } catch (e) { badTok = E(e); }
      A('R3-token-Hoàn-tác-sai-bị-từ-chối', !!badTok, badTok);
      await inv('gf_undo_remove', { undoToken: rm.undoToken }); await sleep(900);
      const mng3 = await sh('fsinfo', { dir: 'managed' }); const tsD = await sh('fsinfo', { dir: 'trash' });
      A('R4-Hoàn-tác:-họ-về-đúng-chỗ,-nội-dung-y-nguyên', (await stateOf('Roboto FAGF')) === 'downloaded' && mng3.sig === mng.sig && (await sh('managed', { expect: ALL4, cat: 'v2' })).rc === 0, { sameSig: mng3.sig === mng.sig });
      A('R5-Hoàn-tác:-Thùng-rác-giả-không-còn-file-của-họ', tsD.files.length === tsC.files.length - rm.trashed, { c: tsC.files.length, d: tsD.files.length });
      // gỡ họ đang bật bị từ chối
      await job(() => inv('gf_download', { family: 'Playfair Display FAGF', activate: true, auto: false })); await sleep(1000);
      let rmAct = null; try { await inv('gf_remove_download', { family: 'Playfair Display FAGF' }); } catch (e) { rmAct = E(e); }
      A('R6-không-gỡ-họ-đang-bật', !!rmAct && (await sh('managed', { expect: ALL4, cat: 'v2' })).rc === 0, rmAct);
      await inv('gf_deactivate', { family: 'Playfair Display FAGF' }); await sleep(800);
      await sh('mock', { reset: true, ctl: { catalogue: 'v2' } }); await inv('gf_catalog_refresh', { force: true });

      // ── 7. giao diện: độ tương phản chữ Sidebar (sáng/tối)
      const lum = c => { const m = c.match(/[\d.]+/g).map(Number); const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
      const cr = (a, b) => { const x = lum(a), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100; };
      const contrast = () => { const sb = q('[data-testid=sidebar]'); if (!sb) return null; const items = [...sb.querySelectorAll('*')].filter(x => x.children.length === 0 && x.textContent.trim().length > 2).slice(0, 12);
        const bgOf = el => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; if (b && !/rgba?\(0, 0, 0, 0\)|transparent/.test(b)) return { b, op: getComputedStyle(e).opacity }; } return { b: 'rgb(255, 255, 255)' }; };
        return items.map(el => { const cs = getComputedStyle(el), bg = bgOf(el); let ratio = null; try { ratio = cr(cs.color, bg.b); } catch (e) {} return { t: el.textContent.trim().slice(0, 24), color: cs.color, bg: bg.b, ratio }; }); };
      const scheme = () => (document.documentElement.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
      const c1 = { theme: scheme(), sidebar: contrast() }; await snap('p1-7-sidebar-theme-a');
      const tog = qa('button').find(b => /moon|dark|tối|sáng|theme/i.test((b.getAttribute('aria-label') || '') + (b.getAttribute('title') || '') + (b.getAttribute('data-testid') || '')));
      let c2 = null; if (tog) { tog.click(); await sleep(900); c2 = { theme: scheme(), sidebar: contrast() }; await snap('p1-7-sidebar-theme-b'); tog.click(); await sleep(500); }
      await log('q9-ui-contrast', true, { c1, c2, toggle: !!tog });
      await sh('shot', { name: 'p1-window' });
      TIDY.forEach(() => {});
    }

    if (PH === 2) {
      // ── đổi thư mục tải (cần các họ đã tải ở PH1)
      await sh('mock', { reset: true, ctl: { catalogue: 'v2' } }); await inv('gf_catalog_refresh', { force: true });
      const j0 = await job(() => inv('gf_download', { family: 'Oswald FAGF', activate: true, auto: false }));
      await sleep(1200); A('F0-bật-Oswald-từ-bản-đã-tải', (await activeOf()).length >= 1, { rows: j0.rows, st: await stateOf('Oswald FAGF') });
      const before = await sh('fsinfo', { dir: 'managed' });
      const prov = before.files.filter(f => /provenance\.json$/.test(f.rel)).length;
      // không ghi được
      await sh('prep_dirs', {});
      let e1 = null; try { await inv('gf_managed_folder_change', { newPath: before.qdir + '/ro', moveExisting: true }); } catch (e) { e1 = E(e); }
      const f1 = await inv('gf_managed_folder', {}); const aft1 = await sh('fsinfo', { dir: 'managed' });
      A('F1-thư-mục-không-ghi-được-bị-từ-chối', !!e1 && f1.path === before.managed && aft1.sig === before.sig, { e1, path: f1.path });
      let e2 = null; try { await inv('gf_managed_folder_change', { newPath: before.qdir + '/afile/sub', moveExisting: true }); } catch (e) { e2 = E(e); }
      A('F2-đường-dẫn-nằm-trong-một-file-bị-từ-chối', !!e2 && (await inv('gf_managed_folder', {})).path === before.managed, { e2 });
      // chuyển (move)
      await sh('mocklog', { clear: true });
      const mv = await job(() => inv('gf_managed_folder_change', { newPath: before.qdir + '/managed ünï cödé', moveExisting: true }));
      const f3 = await inv('gf_managed_folder', {}); const aft3 = await sh('fsinfo', { dir: 'managed' }); const old = await sh('fsinfo', { dir: before.managed });
      A('F3-đổi-thư-mục-có-chuyển', f3.path.endsWith('/managed ünï cödé') && okRow(lastRow(mv)), { path: f3.path, rows: mv.rows, err: mv.err });
      A('F4-chuyển-(không-chép):-cùng-ổ-giữ-inode,-chỗ-cũ-trống', aft3.files.length === before.files.length && aft3.inodes === before.inodes && old.files.length === 0, { n: aft3.files.length, before: before.files.length, sameInodes: aft3.inodes === before.inodes, oldN: old.files.length });
      A('F5-provenance-còn-nguyên', aft3.files.filter(f => /provenance\.json$/.test(f.rel)).length === prov && prov >= 1, prov);
      const m3 = await sh('managed', { expect: ['Oswald FAGF', 'Roboto FAGF', 'Playfair Display FAGF', 'Fira Sans FAGF'], cat: 'v2' });
      A('F6-thư-mục-mới-khớp-catalogue', m3.rc === 0, m3);
      await sleep(800); const ct = await sh('coretext', { dir: 'managed' });
      A('F7-font-đang-bật-vẫn-bật-ở-đường-dẫn-mới', (await activeOf()).length >= 1 && ct.count >= 1, { st: await stateOf('Oswald FAGF'), ct });
      const l3 = await sh('mocklog', {}); A('F8-chuyển-không-gọi-mạng', l3.paths.length === 0, l3.paths);
      await snap('p2-moved');
      // đổi mà KHÔNG chuyển: bản cũ ở lại chỗ cũ, rời thư viện
      const newDir = f3.path; const sigBefore = aft3.sig;
      await inv('gf_deactivate', { family: 'Oswald FAGF' });
      let e4 = null; try { await inv('gf_managed_folder_change', { newPath: before.qdir + '/managed3', moveExisting: false }); } catch (e) { e4 = E(e); }
      await sleep(1500); const f4 = await inv('gf_managed_folder', {}); const keep = await sh('fsinfo', { dir: newDir });
      A('F9-đổi-không-chuyển:-file-ở-lại-nguyên-vẹn', !e4 && f4.path.endsWith('/managed3') && keep.sig === sigBefore, { e4, path: f4.path });
      const rest = await stateOf('Oswald FAGF'); A('F10-bản-đã-tải-rời-khỏi-thư-viện', rest === 'notDownloaded', rest);
      // chuyển lại về thư mục cũ có sẵn họ
      let e5 = null; try { await inv('gf_managed_folder_change', { newPath: newDir, moveExisting: false }); } catch (e) { e5 = E(e); }
      await sleep(2000); const back = await stateOf('Oswald FAGF');
      await log('q9-note-F11', true, { e5, stateAfterPointingBack: back, note: 'ghi nhận hành vi: trỏ lại thư mục chứa sẵn các họ' });
      await sh('prep_dirs', { cleanup: true });
    }

    if (PH === 3) {
      // ── offline có cache; tắt/bật nguồn
      const st = await inv('gf_catalog_status', {});
      A('O1-offline-có-cache:-danh-mục-vẫn-có,-báo-offline', st.available && st.offline && st.familyCount >= 10, st);
      const r = await inv('gf_catalog_search', { query: { query: 'Bebas', limit: 5 } }); A('O2-tìm-kiếm-từ-cache', r.items[0]?.family === 'Bebas Neue FAGF', r.items.map(x => x.family));
      await gotoGf(); await snap('p3-offline');
      const off = !!q('[data-testid=gf-offline]'); await log('q9-note-O3', true, { gfOfflineBanner: off });
      const j = await job(() => inv('gf_download', { family: 'Bebas Neue FAGF', activate: true, auto: false }));
      A('O4-tải-khi-offline:-việc-lỗi-dễ-hiểu,-không-file-dở', failedJob(j, 'Bebas') && (await stateOf('Bebas Neue FAGF')) === 'notDownloaded' && (await sh('managed', { expect: null, cat: 'v1', loose: true })).partial === 0, { rows: j.rows, err: j.err });
      const ja = await job(() => inv('gf_download', { family: 'Oswald FAGF', activate: true, auto: false }));
      await sleep(1200); A('O5-họ-đã-tải-vẫn-bật-được-khi-offline', (await activeOf()).length >= 1, { rows: ja.rows, toasts: ja.toasts });
      await inv('gf_deactivate', { family: 'Oswald FAGF' });
      // tắt nguồn: mock trở lại, không yêu cầu nào
      await sh('mock', { reset: true, ctl: { catalogue: 'v1' } }); await sh('mocklog', { clear: true });
      await inv('set_settings', { patch: { onlineSourcesEnabled: false } }); await sleep(12000);
      const l0 = await sh('mocklog', {}); const st0 = await inv('gf_catalog_status', {});
      A('O6-tắt-nguồn-12-s:-0-yêu-cầu-dù-TTL-ngắn', l0.paths.length === 0 && st0.enabled === false, { n: l0.paths.length });
      await inv('set_settings', { patch: { onlineSourcesEnabled: true } }); await sleep(500);
      await inv('gf_catalog_refresh', { force: false }).catch(() => {}); await sleep(8000);
      const l1 = await sh('mocklog', {}); const nCat = l1.paths.filter(p => p === '/release/gf-catalog.json.gz').length;
      A('O7-bật-lại:-không-bão-yêu-cầu-catalogue', nCat >= 1 && nCat <= 3, { nCat });
      const st1 = await inv('gf_catalog_status', {}); A('O8-hết-offline', st1.available && !st1.offline, st1);
    }

    if (PH === 4) {
      // ── không có cache + offline
      const st = await inv('gf_catalog_status', {});
      A('N1-không-cache-+-offline:-không-có-danh-mục,-không-treo', st.available === false && st.offline === true, st);
      const r = await inv('gf_catalog_search', { query: { query: 'Roboto', limit: 5 } }).catch(e => ({ err: E(e) }));
      A('N2-tìm-kiếm-không-lỗi-hỏng-app', (r.items && r.items.length === 0) || !!r.err, r);
      await gotoGf(); await sleep(500); await snap('p4-no-cache-offline');
      const ui = { offlineBanner: !!q('[data-testid=gf-offline]'), empty: !!q('[data-testid=gf-empty]'), text: (q('[data-testid=gf-page]')?.innerText || '').replace(/\s+/g, ' ').slice(0, 160) };
      await log('q9-note-N3', true, ui);
      await sh('mock', { reset: true, ctl: { catalogue: 'v1' } });
      const st2 = await inv('gf_catalog_refresh', { force: true });
      A('N4-có-mạng-lại-và-làm-mới:-ra-danh-mục', st2.available && !st2.offline && st2.familyCount === 10, st2);
      await snap('p4-recovered');
    }

    if (PH === 5) {
      // ── (a) broker ensure có doc khi CHƯA có danh mục (không cache, lúc khởi động offline) → lazy refresh → fetching → downloaded
      const st0 = await inv('gf_catalog_status', {});
      A('L0-chưa-có-danh-mục-lúc-bắt-đầu', st0.available === false, st0);
      await sh('mock', { reset: true, ctl: { catalogue: 'v1' } }); await sh('mocklog', { clear: true });
      const e1 = await sh('ensure', { family: 'Playfair Display FAGF', doc: 'poster.indd', miss: true });
      A('L1-ensure-khi-chưa-có-danh-mục-→-fetching-(làm-mới-lười)', ['fetching', 'activated'].includes(e1.status), e1);
      await wait(async () => (await inv('gf_auto_recent', {})).some(x => x.family === 'Playfair Display FAGF'), 25000, 400);
      let rec = await inv('gf_auto_recent', {}); let st1 = await inv('gf_catalog_status', {});
      const autoContinued = rec.some(x => x.family === 'Playfair Display FAGF');
      if (!rec.some(x => x.family === 'Playfair Display FAGF')) {
        const e1b = await sh('ensure', { family: 'Playfair Display FAGF', doc: 'poster.indd', miss: true });   // thiết kế "hỏi lại" của plugin
        await wait(async () => (await inv('gf_auto_recent', {})).some(x => x.family === 'Playfair Display FAGF'), 60000, 400);
        rec = await inv('gf_auto_recent', {});
        await log('q9-note-L2b', true, { secondEnsure: e1b.status, fetchedAfterSecondEnsure: rec.some(x => x.family === 'Playfair Display FAGF') });
      }
      A('L2-làm-mới-lười-rồi-tải-+-bật-(tự-động-hoặc-sau-lần-hỏi-lại)', rec.some(x => x.family === 'Playfair Display FAGF') && st1.available, { autoContinued, st1 });
      await log('q9-note-L2', true, { tựTiếpTụcSauLàmMớiLười: autoContinued, ghiChú: 'false = phải hỏi lại (ensure lần 2) mới tải' });
      const lg = await sh('mocklog', {});
      A('L3-danh-mục-lấy-đúng-1-lần,-chỉ-loopback', lg.paths.filter(p => p === '/release/gf-catalog.json.gz').length === 1 && lg.paths.every(p => /^\/(release|raw)\//.test(p)), lg.paths);
      A('L4-thư-mục-tải-sạch', (await sh('managed', { expect: ['Playfair Display FAGF'], cat: 'v1' })).rc === 0, null);
      await inv('gf_auto_undo', { family: 'Playfair Display FAGF' }); await sleep(800);
      // ── (b) redirect sang host lạ bị chặn
      await sh('mock', { reset: true, ctl: { redirect: { 'Roboto-Regular.ttf': 'http://192.0.2.1:9/evil.ttf' } } }); await sh('mocklog', { clear: true });
      const t2 = Date.now(); const pj = job(() => inv('gf_download', { family: 'Roboto FAGF', activate: false, auto: false }), 60000);
      await sleep(600); const cn = await sh('conns', {}); const jr = await pj; const dt = Date.now() - t2; const lr = await sh('mocklog', {});
      A('X1-redirect-sang-host-lạ:-việc-lỗi-nhanh', failedJob(jr, 'Roboto') && dt < 20000, { ms: dt, rows: jr.rows, toasts: jr.toasts });
      A('X2-không-có-kết nối-tới-host-lạ', !cn.remotes.some(r => /192\.0\.2\.1/.test(r)), cn);
      A('X3-không-file-dở,-họ-không-vào-thư-mục-tải', (await stateOf('Roboto FAGF')) === 'notDownloaded' && (await sh('managed', { loose: true })).partial === 0 && !(await sh('fsinfo', { dir: 'managed' })).files.some(f => /^Roboto FAGF\//.test(f.rel)), { n302: lr.status.filter(x => x === 302).length });
      // ── (c) đổi thư mục khi đang tải → busy
      await sh('mock', { reset: true, ctl: { bytes_per_sec: 20000 } });
      const pj2 = job(() => inv('gf_download', { family: 'Open Sans FAGF', activate: false, auto: false }), 60000);
      await sleep(1500); const f0 = await inv('gf_managed_folder', {}); let eb = null;
      try { await inv('gf_managed_folder_change', { newPath: (await sh('fsinfo', { dir: 'managed' })).qdir + '/busy-target', moveExisting: true }); } catch (e) { eb = E(e); }
      A('B1-đổi-thư-mục-khi-đang-tải-bị-từ-chối', !!eb, eb);
      await log('q9-note-B1', true, { dạngLỗi: eb, thấyBusy: /busy/i.test(eb || '') });
      A('B2-thư-mục-không-đổi', (await inv('gf_managed_folder', {})).path === f0.path, f0.path);
      await inv('gf_cancel_download', { family: 'Open Sans FAGF' }); await pj2; await sh('mock', { reset: true });
      A('B3-sau-khi-huỷ-đổi-thư-mục-được', (await (async () => { try { await inv('gf_managed_folder_change', { newPath: f0.path, moveExisting: false }); return true; } catch (e) { return E(e); } })()) === true, null);
    }

    const tr = await sh('trash', { mark: 'end' });
    A('Z-không-file-nào-vào-Thùng-rác-thật', tr.new === 0, tr);
    for (const f of (await inv('gf_catalog_search', { query: { limit: 50, state: ['active'] } })).items) { try { await inv('gf_deactivate', { family: f.family }); } catch (e) {} }
    await sleep(800); const left = await sh('coretext', { dir: 'managed' });
    A('Z2-dọn:-không-còn-font-QA-đăng-ký-trong-CoreText', left.count === 0, left);
    await go('end', 0); await log('q9-done', true, null);
  } catch (e) { await log('q9-error', false, E(e)); }
})();
