// Tái hiện lỗi "Library: lọc rồi reset thì thẻ mờ / không hiện font" trên app native thật (bản DEBUG, dữ liệu tạm).
// Ghi lại mọi query_faces / query_families (query gửi đi + total trả về) và trạng thái DOM sau mỗi chuỗi thao tác.
// Chạy bằng filter_repro.sh (không thuộc luồng CI).
(async () => {
  const T = window.__TAURI_INTERNALS__;
  const origInvoke = T.invoke.bind(T);
  const inv = (c, a) => origInvoke(c, a);
  let n = 0; const T0 = Date.now();
  const log = async (step, ok, detail) => { n++; try { await inv('set_setting', { key: 'ui.qa.' + String(n).padStart(3, '0'), value: JSON.stringify({ step, ok, detail, t: Math.round((Date.now() - T0) / 1000) }) }); } catch (e) {} };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wait = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = fn(); if (v) return v; } catch (e) {} await sleep(100); } return null; };
  const snap = async name => { try { await inv('plugin:event|emit', { event: 'qa-snap', payload: name }); } catch (e) {} await sleep(450); };

  // Ghi mọi lệnh truy vấn: IPC của app đọc T.invoke lúc gọi nên bọc ở đây là đủ.
  const calls = []; let seq = 0; let inflight = 0;
  const TRACK = new Set(['query_faces', 'query_families', 'family_groups']);
  window.__faTrace = (cmd, args, ms, r, err) => {
    if (!TRACK.has(cmd)) return;
    if (ms < 0) { inflight++; return; }
    inflight--;
    const end = Date.now() - T0;
    calls.push({ id: ++seq, cmd, t: end - Math.round(ms), t2: end, ms: Math.round(ms), args, state: err ? 'err' : 'ok', err: err ? String(err.message || err).slice(0, 160) : undefined, total: r && (r.total ?? (Array.isArray(r) ? r.length : undefined)), n: r && r.items ? r.items.length : undefined });
  };
  // Dạng gọn của một truy vấn: chỉ các trường KHÁC mặc định (đủ để thấy bộ lọc nào còn sót).
  const DEF = { text: null, vi: null, license: [], variable: null, italic: null, sourceIds: [], favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'auto', descending: false, offset: 0, limit: 100, axisFilters: [], hard: [], rawAxisRanges: [], faceKeys: null, classes: [], subclasses: [], traits: [], includeSecondary: false, confidentOnly: false, certainOnly: false, minConfidence: null, langs: [], langMode: 'all', badgeLang: null, weightClass: null, widthClass: null, varAxisMatch: { wght: true, wdth: true }, groupByFamily: false, anatomy: [], anatomyGroup: 'face', gfTags: [], foundries: [], designers: [], personality: [], otFeatures: [], otMode: 'all', color: null, formats: [], styleCount: null };
  const diff = o => { const out = {}; for (const k of Object.keys(o || {})) if (JSON.stringify(o[k]) !== JSON.stringify(DEF[k])) out[k] = o[k]; return out; };
  const brief = c => {
    const a = c.args || {};
    const q = a.q || a.query || {};
    const body = c.cmd === 'query_families' ? { sources: q.sources, text: q.text, fav: q.favoritesOnly || undefined, styleCount: q.styleCount ?? undefined, measured: q.measured ? diff(q.measured) : null, off: q.offset } : diff(q);
    return { id: c.id, cmd: c.cmd, q: body, state: c.state, total: c.total, n: c.n };
  };

  const ui = () => window.__faUi.store; const st = () => ui().getState();
  const clearAllBtn = () => document.querySelector('[data-testid=filter-clear-all]');

  // Chờ app + nạp dữ liệu: thêm các nguồn fixture rồi chờ quét xong.
  await wait(() => document.querySelector('.fa-lib, [data-testid=splash], .fa-onb'), 30000);
  await wait(() => window.__faUi, 5000);
  // Bỏ qua onboarding (lần đầu): chờ hết splash rồi bấm "Bỏ qua hướng dẫn" tới khi thấy thư viện.
  for (let i = 0; i < 40 && !document.querySelector('.fa-lib'); i++) {
    const b = [...document.querySelectorAll('button')].find(x => /Bỏ qua hướng dẫn|Skip/.test(x.textContent));
    if (b) b.click(); await sleep(500);
  }
  await wait(() => document.querySelector('.fa-lib'), 15000);
  try { window.__faLocale?.('vi'); } catch (e) {}
  for (const d of ['A', 'B', 'C', 'K', ...('__BIG__' === '1' ? ['L'] : [])]) { try { await inv('add_source', { path: '__QA_DIR__/' + d }); } catch (e) { await log('add_source ' + d, false, String(e && e.message || e).slice(0, 200)); } }
  await sleep(500);
  for (let i = 0; i < 2400 && (await inv('scan_status', {})).running; i++) await sleep(250);
  await sleep(1500);
  const base = await inv('query_families', { query: { sources: ['library'], text: null, favoritesOnly: false, tagIds: [], styleCount: null, measured: null, offset: 0, limit: 100, sort: 'name', descending: false } }).catch(e => ({ err: String(e) }));
  const baseFaces = await inv('query_faces', { q: { ...DEF, offset: 0, limit: 5 } }).catch(e => ({ err: String(e) }));
  await log('baseline', !!base.total, { families: base.total, faces: baseFaces.total, err: base.err || baseFaces.err });
  const BASE_FAM = base.total, BASE_FACES = baseFaces.total;

  const FILTERS = {
    italic: { italic: true },
    variable: { variable: true },
    vi_full: { vi: 'full' },
    weightClass: { weightClass: [300, 500] },
    xheight: { rawAxisRanges: [{ axis: 'x_height_em', range: [0.4, 0.6] }] },
    contrast: { rawAxisRanges: [{ axis: 'contrast', range: [0.0, 0.5] }] },
    personality: { personality: ['sincerity'] },
    lang: { langs: [{ code: 'vie', level: 'full' }] },
    gfTags: { gfTags: ['serif'] },
    formats: { formats: ['ttf'] },
    class_serif: { classes: ['serif'] },
    nothing: { rawAxisRanges: [{ axis: 'x_height_em', range: [5, 6] }] }, // cố ý không khớp: 0 kết quả hợp lệ
  };

  // Trạng thái hiển thị của lưới SAU KHI đã yên (không còn truy vấn đang bay, quá ngưỡng 120 ms của useLate).
  const idle = async (ms = 20000) => { const t = Date.now(); await sleep(60); while (Date.now() - t < ms) { if (inflight === 0) break; await sleep(25); } const took = Date.now() - t; await sleep(450); return took; };
  const probe = () => {
    const fam = document.querySelector('[data-testid=family-grid]');
    const flat = document.querySelector('[data-testid=library-grid-scroller]')?.closest('[role=grid]');
    const grid = fam || flat;
    const cards = fam ? [...document.querySelectorAll('[data-testid=family-card]')] : [...document.querySelectorAll('[role=gridcell]')];
    const slot = fam ? [...document.querySelectorAll('.fa-fam-slot')] : cards;
    const op = slot.slice(0, 40).map(e => +getComputedStyle(e).opacity);
    const skel = document.querySelectorAll('[data-testid=grid-skeleton], .fa-cell-skeleton').length;
    const empty = !cards.length ? (grid?.textContent || document.querySelector('.fa-lib')?.textContent || '').trim().slice(0, 90) : null;
    const s = st();
    return { mode: fam ? 'family' : flat ? 'flat' : 'none', pending: grid?.getAttribute('data-pending') ?? null, busy: grid?.getAttribute('aria-busy') ?? null, cards: cards.length, skeletons: skel, minOpacity: op.length ? Math.min(...op) : null, empty, view: s.view, filters: Object.keys(s.filters || {}), clearBtn: !!clearAllBtn(), sh: (fam || document.querySelector('[data-testid=library-grid-scroller]'))?.scrollHeight ?? null, scrollTop: (fam || document.querySelector('[data-testid=library-grid-scroller]'))?.scrollTop ?? null };
  };
  const lastOf = cmd => { for (let i = calls.length - 1; i >= 0; i--) if (calls[i].cmd === cmd && calls[i].state !== 'inflight') return calls[i]; return null; };
  const expectTotal = () => (probe().mode === 'family' ? BASE_FAM : BASE_FACES);
  const verdict = (p, label, want) => {
    const lf = lastOf(p.mode === 'family' ? 'query_families' : 'query_faces');
    const problems = [];
    if (p.pending) problems.push('MỜ KẸT: data-pending=' + p.pending);
    if (p.minOpacity != null && p.minOpacity < 0.99) problems.push('thẻ opacity ' + p.minOpacity);
    if (p.skeletons && p.cards === 0) problems.push('chỉ có khung xương');
    if (want != null && BASE_SH[p.mode] != null && p.sh !== BASE_SH[p.mode]) problems.push(`HIỂN THỊ sai: scrollHeight ${p.sh} ≠ gốc ${BASE_SH[p.mode]} (đang hiện danh sách khác tổng gốc)`);
    if (want != null && lf && lf.total !== want && p.sh === BASE_SH[p.mode]) problems.push(`(chỉ ghi chú) truy vấn cũ hoàn tất cuối: total ${lf.total}; màn hình vẫn đúng`);
    if (want != null && lf && lf.total !== want && BASE_SH[p.mode] == null) problems.push(`backend total ${lf.total} ≠ mong đợi ${want}`);
    if (want > 0 && p.cards === 0) problems.push('KHÔNG HIỆN THẺ dù total>0: ' + p.empty);
    if (want === 0 && p.cards > 0) problems.push('còn thẻ dù total=0');
    const notes = problems.filter(x => x.startsWith('(chỉ ghi chú)')); const real = problems.filter(x => !x.startsWith('(chỉ ghi chú)'));
    return { notes, label, ok: real.length === 0, problems: real, p, last: lf && brief(lf) };
  };

  const resetViaButton = async () => { const b = clearAllBtn(); if (b) { b.click(); return 'button'; } st().setFilters({}); return 'store(no-button)'; };
  const results = []; const LAT = {}; const BASE_SH = {};
  const record = async (r) => { results.push(r); await log((r.ok ? 'OK ' : 'FAIL ') + r.label, r.ok, { problems: r.problems, p: r.p, last: r.last }); };

  for (const mode of ['family', 'flat']) {
    ui().getState().setView('all'); ui().getState().setFilters({}); ui().getState().setGroupByFamily(mode === 'family'); await idle();
    BASE_SH[mode] = probe().sh;
    await log('mode ' + mode, true, probe());
    await snap('repro-' + mode + '-base');

    // 1) Từng bộ lọc riêng lẻ → reset bằng nút "Xoá tất cả".
    for (const [name, f] of Object.entries(FILTERS)) {
      calls.length = 0;
      st().setFilters(f); const onMs = await idle(); (LAT[mode + '/' + name] ??= {}).on = { settleMs: onMs, calls: calls.map(c => c.ms) };
      const pf = probe(); const lf = lastOf(mode === 'family' ? 'query_families' : 'query_faces');
      await record({ ...verdict(pf, `${mode}/${name}/đang lọc`, null), applied: lf && brief(lf) });
      await snap(`repro-${mode}-${name}-on`);
      calls.length = 0; const how = await resetViaButton(); const rsMs = await idle(); LAT[mode + '/' + name].reset = { settleMs: rsMs, calls: calls.map(c => c.ms) };
      const pr = probe();
      const r = verdict(pr, `${mode}/${name}/sau reset(${how})`, mode === 'family' ? BASE_FAM : BASE_FACES);
      await record(r);
      if (!r.ok) await snap(`repro-${mode}-${name}-reset-FAIL`);
    }

    // 2) Nhiều bộ lọc cùng lúc → reset.
    calls.length = 0;
    st().setFilters({ ...FILTERS.italic, ...FILTERS.vi_full, ...FILTERS.xheight, ...FILTERS.personality }); await idle();
    await record({ ...verdict(probe(), `${mode}/combo4/đang lọc`, null), applied: lastOf(mode === 'family' ? 'query_families' : 'query_faces') && brief(lastOf(mode === 'family' ? 'query_families' : 'query_faces')) });
    await resetViaButton(); await idle();
    await record(verdict(probe(), `${mode}/combo4/sau reset`, mode === 'family' ? BASE_FAM : BASE_FACES));

    // 3) Đổi bộ lọc nhanh liên tiếp (không chờ), rồi reset ngay / reset sau.
    for (const gap of [0, 15, 60]) {
      calls.length = 0;
      for (const f of [FILTERS.italic, FILTERS.variable, FILTERS.xheight, FILTERS.vi_full, FILTERS.personality, FILTERS.weightClass]) { st().setFilters(f); if (gap) await sleep(gap); else await Promise.resolve(); }
      await resetViaButton(); await idle();
      await record(verdict(probe(), `${mode}/nhanh gap=${gap}ms → reset`, mode === 'family' ? BASE_FAM : BASE_FACES));
      calls.length = 0;
      for (const f of [FILTERS.italic, FILTERS.variable, FILTERS.xheight, FILTERS.vi_full]) { st().setFilters(f); if (gap) await sleep(gap); }
      await idle();
      const pa = probe();
      await record({ ...verdict(pa, `${mode}/nhanh gap=${gap}ms → dừng ở vi_full`, null) });
      await resetViaButton(); await idle();
      await record(verdict(probe(), `${mode}/nhanh gap=${gap}ms → reset sau khi yên`, mode === 'family' ? BASE_FAM : BASE_FACES));
    }

    // 4) Lọc → cuộn → reset.
    st().setFilters(FILTERS.vi_full); await idle();
    const sc = document.querySelector('[data-testid=family-grid]') || document.querySelector('[data-testid=library-grid-scroller]');
    if (sc) { sc.scrollTop = 4000; await sleep(300); }
    const ps = probe();
    await resetViaButton(); await idle();
    await record({ ...verdict(probe(), `${mode}/lọc→cuộn(${ps.scrollTop})→reset`, mode === 'family' ? BASE_FAM : BASE_FACES) });

    // 5) Reset khi đang tải: đặt lọc rồi reset trong cùng nhịp / sau 1 nhịp.
    for (const gap of [0, 1, 30]) {
      calls.length = 0;
      st().setFilters(FILTERS.xheight); if (gap) await sleep(gap);
      await resetViaButton(); await idle();
      await record(verdict(probe(), `${mode}/lọc→reset sau ${gap}ms (đang tải)`, mode === 'family' ? BASE_FAM : BASE_FACES));
    }

    // 6) Vào Font Set / Smart Set rồi về Library; 7) sang Google Fonts rồi về.
    const cols = await inv('list_collections', {}).catch(() => []);
    let setId = cols.find(c => !c.smart)?.id;
    if (setId == null) { try { const c = await inv('create_collection', { name: 'repro set' }); setId = c.id; } catch (e) { await log('create_collection', false, String(e && e.message || e).slice(0, 150)); } }
    st().setFilters(FILTERS.italic); await idle();
    if (setId != null) { st().setView('col:' + setId); await idle(); await record({ ...verdict(probe(), `${mode}/lọc italic → vào Font Set`, null) }); }
    st().setView('all'); await idle();
    await record(verdict(probe(), `${mode}/… → về Library (bộ lọc còn: ${Object.keys(st().filters)})`, null));
    await resetViaButton(); await idle();
    await record(verdict(probe(), `${mode}/… → reset sau khi về Library`, mode === 'family' ? BASE_FAM : BASE_FACES));
    st().setFilters(FILTERS.italic); await idle();
    st().setView('gf'); await sleep(1500); await idle(); await log(`${mode}/gf`, true, { ...probe(), filtersNow: Object.keys(st().filters), parked: Object.keys(st().parkedFilters || {}) });
    st().setView('all'); await idle();
    await record(verdict(probe(), `${mode}/lọc italic → Google Fonts → về Library`, null));
    await resetViaButton(); await idle();
    await record(verdict(probe(), `${mode}/… → reset sau GF`, mode === 'family' ? BASE_FAM : BASE_FACES));
  }


  // ── Similar: bật lọc → mở "Xem tất cả" Similar của một font → (reset | đổi lọc) → Quay lại → kiểm bộ lọc + lưới. ──
  const similarRun = async (mode, how) => {
    st().setView('all'); st().setFilters({}); st().setGroupByFamily(mode === 'family'); await idle();
    const first = (await inv('query_faces', { q: { ...DEF, offset: 0, limit: 1 } })).items[0];
    const face = { hashHex: first.hashHex, faceIndex: first.faceIndex };
    st().setFilters(FILTERS.vi_full); await idle();
    st().openSimilar({ face, name: first.family, style: first.subfamily, faces: [], scores: {}, loading: true }, 0);
    const faces = []; const scores = {}; const t0 = Date.now();
    for (let off = 0; faces.length < 2000; off += 100) {
      const raw = await inv('similar_faces', { face, opts: { weights: { proportion: 1, weight: 1, structure: 1, detail: 1 }, useImage: false, k: 12, viOnly: false, sourceIds: [], weightRange: null }, q: { ...DEF, offset: off, limit: 100 } });
      for (const it of raw.items) { const k = { hashHex: it.hashHex ?? it.row?.hashHex, faceIndex: it.faceIndex ?? it.row?.faceIndex }; const id = k.hashHex + ':' + k.faceIndex; if (!(id in scores)) { faces.push(k); scores[id] = it.similarity ?? 0; } }
      if (!raw.items.length || off + raw.items.length >= raw.total) break;
    }
    st().finishSimilar(face, faces, scores); const simMs = Date.now() - t0; await idle();
    const inSim = probe();
    const hdr = !!document.querySelector('[data-testid=similar-header]');
    if (how === 'reset') { await resetViaButton(); await idle(); } else if (how === 'change') { st().setFilters(FILTERS.italic); await idle(); }
    const midP = probe();
    document.querySelector('[data-testid=similar-back]')?.click(); await idle();
    const after = probe();
    const wantNone = how === 'reset';
    const probs = [];
    if (wantNone && after.filters.length) probs.push('reset trong Similar nhưng Quay lại bộ lọc hiện lại: ' + after.filters);
    if (how === 'change' && !after.filters.includes('italic')) probs.push('đổi lọc trong Similar bị mất khi Quay lại');
    if (after.pending) probs.push('MỜ KẸT sau Quay lại');
    if (after.cards === 0) probs.push('không có thẻ sau Quay lại: ' + after.empty);
    if (after.minOpacity != null && after.minOpacity < .99) probs.push('opacity ' + after.minOpacity);
    await record({ label: `${mode}/similar(${faces.length} faces, ${simMs}ms)+lọc vi_full → ${how} → Quay lại`, ok: !probs.length, problems: probs, p: { inSimilar: { hdr, cards: inSim.cards, empty: inSim.empty, pending: inSim.pending }, mid: midP.cards, after }, last: null });
    await snap(`repro-similar-${mode}-${how}`);
    if (wantNone) { st().setFilters({}); await idle(); }
  };
  for (const mode of ['family', 'flat']) for (const how of ['reset', 'change', 'none']) { try { await similarRun(mode, how); } catch (e) { await log('similar lỗi ' + mode + '/' + how, false, String(e && e.stack || e).slice(0, 400)); } }

  // ── Hiệu năng cuộn (Theo họ): nhảy tới vị trí ngẫu nhiên, đo tới khi mọi thẻ đang thấy có mẫu chữ (data-loaded) + số request/ font tải. ──
  const perf = async () => {
    st().setView('all'); st().setFilters({}); st().setGroupByFamily(true); await idle();
    const sc = document.querySelector('[data-testid=family-grid]'); if (!sc) return log('perf', false, 'không có lưới');
    const visible = () => [...document.querySelectorAll('[data-testid=family-slot]')].filter(e => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
    const done = () => { const v = visible(); if (!v.length) return false; return v.every(e => e.querySelector('[data-testid=family-preview]')?.getAttribute('data-loaded')) && !document.querySelector('[data-testid=grid-skeleton]'); };
    const fontRes = () => performance.getEntriesByType('resource').filter(r => /font/i.test(r.name)).length;
    const jumps = []; const max = sc.scrollHeight - sc.clientHeight;
    for (let i = 0; i < 14; i++) {
      calls.length = 0; const f0 = fontRes(); const target = Math.floor(((i * 0.37 + 0.11) % 1) * max); const t0 = performance.now();
      sc.scrollTop = target;
      let firstCard = null; let ok = false;
      while (performance.now() - t0 < 15000) { if (firstCard == null && visible().length) firstCard = Math.round(performance.now() - t0); if (done()) { ok = true; break; } await sleep(16); }
      jumps.push({ target, ms: Math.round(performance.now() - t0), firstCard, ok, reqs: calls.filter(c => c.cmd === 'query_families').length, reqMs: calls.filter(c => c.cmd === 'query_families').map(c => c.ms), fonts: fontRes() - f0, visible: visible().length });
      await sleep(250);
    }
    // Cuộn liên tục kiểu lăn chuột: 700px mỗi 60ms trong 4s; lấy mẫu tỉ lệ thẻ thấy mà chưa có mẫu chữ.
    sc.scrollTop = 0; await sleep(500); calls.length = 0; const f0 = fontRes(); const samples = []; const t1 = performance.now();
    while (performance.now() - t1 < 4000) { sc.scrollTop += 700; await sleep(60); const v = visible(); samples.push(v.length ? v.filter(e => !e.querySelector('[data-testid=family-preview]')?.getAttribute('data-loaded')).length / v.length : 1); }
    await sleep(1500);
    const ms = jumps.map(x => x.ms), pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
    await log('PERF-jump', true, { n: jumps.length, p50: pct(ms, .5), p95: pct(ms, .95), max: pct(ms, 1), notDone: jumps.filter(x => !x.ok).length, avgReqs: jumps.reduce((a, x) => a + x.reqs, 0) / jumps.length, avgFonts: jumps.reduce((a, x) => a + x.fonts, 0) / jumps.length, jumps });
    await log('PERF-scroll', true, { frames: samples.length, avgUnloaded: +(samples.reduce((a, x) => a + x, 0) / samples.length).toFixed(2), maxUnloaded: Math.max(...samples), reqs: calls.filter(c => c.cmd === 'query_families').length, fonts: fontRes() - f0, doneAfter1500ms: done() });
    await snap('repro-perf-after-scroll');
  };
  try { await perf(); } catch (e) { await log('perf lỗi', false, String(e && e.stack || e).slice(0, 400)); }

  const bad = results.filter(r => !r.ok);
  const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
  const onAll = Object.values(LAT).map(v => v.on?.settleMs).filter(x => x != null), rsAll = Object.values(LAT).map(v => v.reset?.settleMs).filter(x => x != null);
  await log('LATENCY', true, { settle_on: { p50: pct(onAll, .5), p95: pct(onAll, .95), max: pct(onAll, 1) }, settle_reset: { p50: pct(rsAll, .5), p95: pct(rsAll, .95), max: pct(rsAll, 1) }, per: Object.fromEntries(Object.entries(LAT).map(([k, v]) => [k, [v.on?.settleMs, v.reset?.settleMs]])) });
  const lat = calls.filter(c => c.t2).map(c => c.t2 - c.t).sort((a, b) => a - b);
  await log('SUMMARY', bad.length === 0, { total: results.length, bad: bad.map(r => r.label), base: [BASE_FAM, BASE_FACES], latencyMs: { n: lat.length, p50: lat[lat.length >> 1], max: lat[lat.length - 1] } });
  await log('done', true, '');
})().catch(async e => { try { await window.__TAURI_INTERNALS__.invoke('set_setting', { key: 'ui.qa.999', value: JSON.stringify({ step: 'error', ok: false, detail: String(e && e.stack || e) }) }); } catch (x) {} });
