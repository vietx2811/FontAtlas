(async () => {
  const T = window.__TAURI_INTERNALS__;
  const inv = (c, a) => T.invoke(c, a);
  let n = 0; const T0 = Date.now();
  // Lỗi React (ErrorBoundary chỉ console.error): gom lại, đính vào bước FAIL để biết nguyên nhân.
  const consoleErrors = []; const origErr = console.error.bind(console);
  console.error = (...a) => { try { consoleErrors.push(a.map(x => x && x.stack ? String(x.stack) : String(x)).join(' ').slice(0, 800)); } catch (e) {} origErr(...a); };
  window.addEventListener('error', e => consoleErrors.push(String(e.error && e.error.stack || e.message).slice(0, 800)));
  const log = async (step, ok, detail) => { n++; if (!ok && consoleErrors.length) detail = { detail, consoleErrors: consoleErrors.splice(0, 3) }; try { await inv('set_setting', { key: 'ui.qa.' + String(n).padStart(2, '0'), value: JSON.stringify({ step, ok, detail, t: Math.round((Date.now() - T0) / 1000) }) }); } catch (e) {} };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // settle: CHỜ VẼ LẠI trước khi chụp ảnh (đổi theme/layout/animation). WKWebView không có tín hiệu "đã vẽ xong" để chờ theo điều kiện, nên đây là số ms nhỏ có chủ ý — chỉ dùng ngay trước snap() hoặc sau khi ép theme.
  const settle = ms => sleep(ms);
  // Cửa sổ QA bị che thì WebView không chạy requestAnimationFrame; Sonner gỡ toast bằng rAF nên toast đã đóng dồn lại. Hẹn giờ dự phòng
  // chỉ trong lượt QA (đếm số lần phải dùng để báo cáo); khi cửa sổ hiện, rAF thật chạy trước và hẹn giờ bị huỷ.
  const rawRaf = window.requestAnimationFrame.bind(window), rawCancel = window.cancelAnimationFrame.bind(window);
  const rafTimers = new Map(); let rafFallbacks = 0;
  window.requestAnimationFrame = cb => {
    const id = rawRaf(t => { clearTimeout(rafTimers.get(id)); rafTimers.delete(id); cb(t); });
    rafTimers.set(id, setTimeout(() => { rafTimers.delete(id); rawCancel(id); rafFallbacks++; cb(performance.now()); }, 300));
    return id;
  };
  window.cancelAnimationFrame = id => { clearTimeout(rafTimers.get(id)); rafTimers.delete(id); rawCancel(id); };
  // Số khung hình thật trong 300ms (đo bằng rAF gốc) + trạng thái hiển thị: kèm vào các bước liên quan tới toast.
  const frames = () => new Promise(res => { let n = 0, on = true; const f = () => { n++; if (on) rawRaf(f); }; rawRaf(f); setTimeout(() => { on = false; res({ rafIn300ms: n, visibility: document.visibilityState, rafFallbacks }); }, 300); });
  const fontsReady = () => wait(() => document.fonts.status === 'loaded', 8000); // font đã nạp xong trước khi chụp (điều kiện thật)
  // Khi thả không nhận (over != 'ok'): ghi phần tử thật sự nằm dưới con trỏ để biết đích bị che hay khuất.
  const dropHit = (x, y, target) => { const h = document.elementFromPoint(x, y), r = target.getBoundingClientRect(); return { x: Math.round(x), y: Math.round(y), view: [window.innerWidth, window.innerHeight], rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], inTarget: !!h && target.contains(h), hit: h ? `${h.tagName.toLowerCase()}.${String(h.className?.baseVal ?? h.className).trim().split(/\s+/).slice(0, 3).join('.')}` : null, drop: Object.keys(h?.closest('[data-drop-col],[data-drop-case],[data-testid]')?.dataset ?? {}).slice(0, 3), stack: document.elementsFromPoint(x, y).slice(0, 5).map(n => `${n.tagName.toLowerCase()}.${String(n.className?.baseVal ?? n.className).trim().split(/\s+/).slice(0, 2).join('.')}:${getComputedStyle(n).pointerEvents}`), pointer: [Math.round(x), Math.round(y)], lastRealPtr: lastReal, nowMs: Math.round(performance.now()) }; };
  const wait = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = fn(); if (v) return v; } catch (e) {} await sleep(150); } return null; };
  // Thanh bên rail + bảng: mục ở bảng đang ẩn không có khung, phải mở đúng bảng trước khi đo hoặc thả vào.
  const reveal = async el => { const p = el?.closest('[data-pane]')?.dataset.pane; if (p) { document.querySelector(`[data-rail-area="${p}"]`)?.click(); await sleep(150); } };
  // Tooltip đang mở nuốt Esc đầu (Tooltip.tsx: capture trên document + stopPropagation; chủ ý). Đóng nó trước để Esc của bước đi tới popover/màn cần đóng.
  // Chỉ gửi Esc khi có tooltip thật (không có thì Esc thừa sẽ lọt vào app). Trả nhãn các tooltip đã thấy để bước ghi vào detail.
  const dropTips = async step => {
    const tips = [...document.querySelectorAll('[role=tooltip]')].map(t => t.textContent.trim().slice(0, 40));
    if (!tips.length) return tips;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const gone = !!(await wait(() => !document.querySelector('[role=tooltip]'), 3000));
    await log('tooltip-before-esc', true, { step, tips, gone });
    return tips;
  };
  // MÔI TRƯỜNG: bước cần focus ghi trạng thái cửa sổ trước khi chạy. Chỉ khi cửa sổ app thử mất focus / bị che / đổi cỡ thì bước hỏng được
  // thử lại MỘT lần sau khi kích hoạt lại cửa sổ (báo cáo đếm riêng). Điều kiện kiểm không đổi; thử lại vẫn hỏng là FAIL.
  let blurs = 0, resizes = 0; window.addEventListener('blur', () => blurs++); window.addEventListener('resize', () => resizes++);
  const winState = async () => { let key = null; try { key = await inv('plugin:window|is_focused', { label: 'main' }); } catch (e) {} const f = await frames(); return { key, vis: f.visibility, frames: f.rafIn300ms, w: window.innerWidth, h: window.innerHeight, blurs, resizes, at: Math.round(Date.now() / 1000) }; };
  const envReasons = (a, b = a) => { const r = []; if (a.key === false || b.key === false || b.blurs > a.blurs) r.push('mất focus'); if (a.vis !== 'visible' || b.vis !== 'visible' || !a.frames || !b.frames) r.push('cửa sổ bị che (không vẽ khung hình)'); if (b.resizes > a.resizes || a.w !== b.w || a.h !== b.h) r.push('cửa sổ đổi kích thước'); return r; };
  // Chuột/trackpad THẬT chạm cửa sổ thử trong lúc kéo giả lập sẽ dời đích đang rê (app nghe mọi pointermove): đếm để báo cáo, không đổi điều kiện kiểm.
  let realMoves = 0, lastReal = null; window.addEventListener('pointermove', e => { if (e.isTrusted) { realMoves++; lastReal = [Math.round(e.clientX), Math.round(e.clientY), Math.round(performance.now())]; } }, true);
  const activate = async () => { await inv('plugin:event|emit', { event: 'qa-activate', payload: null }); await sleep(800); };
  // Trước thao tác không lặp lại được (kéo-thả): ghi trạng thái, đang mất focus/bị che thì kích hoạt trước.
  const ensureActive = async step => { const win = await winState(), reasons = envReasons(win); await log('env-focus', true, { step, win, at: win.at }); if (reasons.length) { await activate(); await log('env-activate', true, { step, reasons, at: win.at }); } };
  // attempt() trả [ok, detail]; reset() đưa màn hình về trạng thái đầu bước.
  const focusStep = async (step, attempt, reset) => {
    const a = await winState(); await log('env-focus', true, { step, win: a, at: a.at });
    let [ok, detail] = await attempt();
    if (!ok) {
      const b = await winState(), reasons = envReasons(a, b);
      if (reasons.length) { await log('env-retry', true, { step, reasons, first: detail, win: [a, b], at: b.at }); await activate(); await reset(); [ok, detail] = await attempt(); }
    }
    return [ok, detail];
  };
  // Ngôn ngữ giao diện cố định cho cả lượt QA (mặc định vi; QA_LANG=en cho lượt chụp ảnh tiếng Anh). Không phụ thuộc ngôn ngữ của máy.
  await wait(() => window.__faLocale, 20000); window.__faLocale?.('__QA_LANG__'); await wait(() => document.documentElement.lang === '__QA_LANG__' || document.querySelector('[data-testid=splash], .fa-onb, .fa-lib'), 8000);
  // Kích thước cửa sổ thật: report.py cảnh báo "ENV: màn hình nhỏ" khi máy không đủ chỗ cho cửa sổ 1400×920 @2x.
  await log('env-screen', true, { w: innerWidth, h: innerHeight, dpr: devicePixelRatio });
  // FONTATLAS_QA_WIN=1344x700: ép cửa sổ về kích thước thấp để tái hiện lỗi ở màn hình nhỏ mà không cần đổi độ phân giải máy (rỗng = giữ nguyên).
  let origWin = null; const unforceWin = async () => { if (!origWin) return; const [w, h] = origWin; origWin = null; try { await inv('glass_probe', { resize: [w, h] }); } catch (e) {} for (let k = 0; k < 24 && Math.abs(window.innerWidth - w) > 2; k++) await sleep(250); await settle(500); };
  const forceWin = async () => { const m = /^(\d+)x(\d+)$/.exec('__QA_WIN__'); if (!m) return; origWin ??= [innerWidth, innerHeight]; try { await inv('glass_probe', { resize: [+m[1], +m[2]] }); } catch (e) {} for (let k = 0; k < 24 && Math.abs(window.innerWidth - +m[1]) > 2; k++) await sleep(250); await settle(500); await log('env-forced-win', true, { w: innerWidth, h: innerHeight, dpr: devicePixelRatio }); };

  // Bộ lọc: bốn nút nhóm dưới Top Bar (data-group) mở popover nhóm (data-testid=group-popover), mỗi mục là một [data-section];
  // không còn hàng chip: nhóm đang lọc có data-set=true, mục đang lọc gỡ ở dòng [data-chip-remove] đầu popover. `pop()` = mục vừa mở.
  let section = null;
  const anyPop = () => document.querySelector('[data-testid=group-popover]');
  const pop = () => (section?.isConnected ? section : null);
  const GROUP_OF = { style: 'properties', weight_class: 'properties', lang: 'language', class: 'category' };
  const chipOf = type => document.querySelector(`.fa-topbar [data-group="${GROUP_OF[type]}"][data-set="true"]`); // nút nhóm đang có lọc
  const closePop = async () => { if (anyPop()) await dropTips('filter-popover'); if (anyPop()) document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' })); await wait(() => !anyPop(), 5000); section = null; };
  // Loại lọc → [nhóm, mục]. Trục đo không có mục riêng thì mở từ "Số đo khác" của Properties (hiện ngay trong popover).
  const SECTIONS = { class: ['category', 'class'], lang: ['language', 'lang'], style: ['properties', 'slant_deg'], x_height_em: ['properties', 'x_height_em'], contrast: ['properties', 'contrast'], weight_class: ['properties', 'weight_class'] };
  const addFilter = async type => {
    await closePop();
    const [group, id] = SECTIONS[type] ?? ['properties', null];
    document.querySelector(`[data-group="${group}"]`)?.click();
    const box = await wait(() => document.querySelector('[data-testid=group-popover]'), 5000);
    if (id) { section = await wait(() => box?.querySelector(`[data-section="${id}"]`), 8000); return section; }
    (await wait(() => box?.querySelector(`[data-axis-add="${type}"]`), 5000))?.click();
    section = await wait(() => box?.querySelector(`[data-section="${type}"]`), 8000); return section;
  };
  const noFilters = () => !document.querySelector('[data-testid=filter-clear-all]');
  const clearChips = async () => { await closePop(); document.querySelector('[data-testid=filter-clear-all]')?.click(); await wait(noFilters, 8000); };
  const popPair = () => pop()?.querySelector('.fa-axrow-nums[data-plain] .fa-axrow-words')?.textContent ?? [...(pop()?.querySelectorAll('.fa-axrow-nums input') ?? [])].map(i => i.value).join('–');
  const btn = (text, root = document) => [...root.querySelectorAll('button')].find(b => b.textContent.trim() === text && !b.disabled);
  // Cửa sổ QA có thể không ở trước nên WKWebView không chạy animation/transition: chốt về trạng thái cuối trước khi chụp.
  const settleAnims = () => { try { document.getAnimations().forEach(x => { try { x.finish(); } catch (e) {} }); } catch (e) {} };
  const snap = async name => { settleAnims(); await sleep(80); /* nhịp vẽ cuối trước khi native chụp */ try { await inv('plugin:event|emit', { event: 'qa-snap', payload: name }); } catch (e) {} await sleep(350); /* chờ native chụp xong (không có tín hiệu hoàn tất) */ };
  const btnHas = (text, root = document) => [...root.querySelectorAll('button')].find(b => b.textContent.includes(text) && !b.disabled);
  // Ảnh PNG xuất ra tệp qua bảng settings (giới hạn 64 KB/khoá → cắt từng đoạn ui.qapng.<theme>.NN); run.sh ghép lại.
  const savePng = async (th, url) => { const errs = []; if (!url) return ['không có dataUrl']; const b = url.split(',')[1]; for (let i = 0, n = 0; i < b.length; i += 60000, n++) { try { await inv('set_setting', { key: 'ui.qapng.' + th + '.' + String(n).padStart(3, '0'), value: b.slice(i, i + 60000) }); } catch (e) { errs.push('đoạn ' + n + ': ' + String(e && e.message || e).slice(0, 120)); } } return errs; };
  // Thuật ngữ typo: rê chuột vào từng nhãn [data-term], tooltip phải có gloss không rỗng (và hình minh hoạ nếu thuật ngữ có hình).
  // Tất định: không đoán độ trễ. Chờ đúng thẻ của đúng thuật ngữ (data-term-card = data-term) cho tới khi nó xuất hiện (trần 20 s chỉ để không treo
  // khi máy quá tải; tooltip hiện sau 450 ms nhưng timer bị trì hoãn khi máy bận), rồi chờ tooltip đóng hẳn trước khi sang thuật ngữ kế.
  // Không nới điều kiện: vẫn yêu cầu gloss không rỗng; thẻ của thuật ngữ KHÁC (tooltip trước chưa đóng) không được tính.
  const termCheck = async sel => {
    const terms = [...new Set([...document.querySelectorAll(sel)].map(e => e.dataset.term))]; const bad = [], artMissing = []; let art = 0; const n = terms.length;
    const card = term => [...document.querySelectorAll('[role=tooltip] [data-term-card]')].find(c => c.dataset.termCard === term);
    // Phần tử tra lại SỐNG mỗi lần (màn có thể vẽ lại khi dữ liệu về muộn): sự kiện gửi vào nút đã bị gỡ khỏi DOM sẽ không tới React.
    const live = term => [...document.querySelectorAll(sel)].find(e => e.dataset.term === term);
    const fire = (el, type) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse' }));
    for (const term of terms) {
      let el = live(term);
      if (!el) { bad.push(term + ' (nhãn biến mất)'); continue; }
      fire(el, 'pointerover');
      const c = await wait(() => { const x = card(term); return x && x.querySelector('.fa-term-gloss')?.textContent.trim() ? x : null; }, 20000);
      if (!c) bad.push(term + ' [giai đoạn: mở — thẻ/chú giải không hiện]');
      else {
        // Hình minh hoạ vẽ/nạp muộn trên máy tải: đợi tối đa 3 s trước khi đo (thiếu hình sau 3 s vẫn tính là không có hình).
        const withArt = await wait(() => card(term)?.querySelector('svg.fa-term-art'), 3000);
        if (withArt) art++; else artMissing.push(term);
      }
      el = live(term) ?? el; fire(el, 'pointerout');
      const closed = await wait(() => !document.querySelector('[role=tooltip]'), 2000);
      if (!closed) bad.push(term + ' [giai đoạn: đóng — tooltip không đóng sau 2 s; còn thẻ: ' + [...document.querySelectorAll('[role=tooltip] [data-term-card]')].map(x => x.dataset.termCard).join(',') + '; nhãn còn trong DOM: ' + !!live(term) + '; tooltip: ' + [...document.querySelectorAll('[role=tooltip]')].map(x => (x.id || '') + '=' + (x.textContent || '').slice(0, 40) + ' desc-by:' + ([...document.querySelectorAll('[aria-describedby]')].filter(o => (o.getAttribute('aria-describedby') || '').includes(x.id)).map(o => o.tagName + '.' + o.className + '[' + (o.dataset.term || '') + ']').join('|'))).join(' ; ') + '; focus: ' + (document.activeElement?.tagName ?? '') + '.' + (document.activeElement?.className ?? '') + '; splash/inert: ' + !!document.querySelector('[data-testid=splash],[inert]') + ')');
    }
    return { n, bad, art, artMissing };
  };
  try {
    // Chặn hộp thoại chọn thư mục gốc: trả đường dẫn QA (luồng React/IPC còn lại là thật).
    const picks = []; window.__FA_QA_PICKS__ = picks;
    await log('dialog-stub', true, 'window.__FA_QA_PICKS__');
    // Script chạy ngay khi trang load xong: chờ React vẽ onboarding hoặc thư viện (máy bận có thể > 10 s).
    // SPLASH (lớp phủ khi mở app, ~2 s): phím bỏ qua được và bị NUỐT — Esc không được rơi xuống onboarding (O1 có "Bỏ qua hướng dẫn"), phần dưới inert.
    // Nếu máy chậm và splash đã tự kết thúc thì không có gì để kiểm.
    const splash = document.querySelector('[data-testid=splash]');
    if (splash) {
      const inertBelow = !!document.querySelector('[inert]');
      const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.dispatchEvent(esc);
      await wait(() => !document.querySelector('[data-testid=splash]'), 22000); // chưa sẵn sàng thì lượt bỏ qua được nhớ lại, tối đa 20 s
      // Esc phải bị nuốt (defaultPrevented) — listener ở window capture + layout effect nên không có khoảng hở khi máy tải; Esc không rơi xuống onboarding còn kiểm ở splash-esc-stays-o1.
      await log('splash-skip', !document.querySelector('[data-testid=splash]') && inertBelow && esc.defaultPrevented, { inertBelow, prevented: esc.defaultPrevented });
      await wait(() => document.querySelector('.fa-onb h1, .fa-lib'), 90000);
      const h1 = document.querySelector('.fa-onb h1')?.textContent ?? null;
      // Lần đầu: vẫn đứng ở bước 1 (không bị Esc bỏ cả hướng dẫn). Không phải lần đầu: không có onboarding thì không có gì để kiểm.
      await log('splash-esc-stays-o1', h1 === null ? !!document.querySelector('.fa-lib') : /Chào mừng|^Font Atlas$/.test(h1), { h1 });
    } else await log('splash-skip', true, 'đã tự kết thúc trước khi kiểm');
    await wait(() => document.querySelector('.fa-onb, .fa-lib'), 90000);
    // Splash không được rời trước khi app dùng được (trừ khi quá 20 s). Hai mốc cũng là số đo mở app → tương tác (ms từ lúc nạp trang).
    await wait(() => performance.getEntriesByName('fa-ready').length, 25000);
    const markAt = n => Math.round(performance.getEntriesByName(n)[0]?.startTime ?? -1);
    const readyMs = markAt('fa-ready'), splashDoneMs = markAt('fa-splash-done'); // -1 = splash tắt trong cài đặt
    await log('splash-waits-ready', readyMs >= 0 && (splashDoneMs < 0 || splashDoneMs >= readyMs || splashDoneMs >= 20000), { readyMs, splashDoneMs, interactiveMs: Math.max(readyMs, splashDoneMs) });
    // ONBOARDING
    let foldersDone = false; let tipsDone = false; // màn Xong chỉ kiểm bảng phím tắt MỘT lần (sau khi đóng bảng, h1 vẫn là Xong cho tới khi app gỡ onboarding)
    for (let i = 0; i < 60 && document.querySelector('.fa-onb'); i++) {
      const h1 = document.querySelector('.fa-onb h1')?.textContent ?? '';
      await settle(600); // animation chuyển bước onboarding kết thúc trước khi chụp
      // Mỗi bước chụp cả tối lẫn sáng (ép theme như các bước *-light khác), rồi trả theme về như cũ.
      { const root = document.documentElement; const was = root.dataset.theme;
        root.dataset.theme = 'dark'; await settle(250); await snap('onb-' + String(i).padStart(2, '0'));
        root.dataset.theme = 'light'; await settle(250); await snap('onb-' + String(i).padStart(2, '0') + '-light');
        if (was === undefined) delete root.dataset.theme; else root.dataset.theme = was; }
      if (i === 0) {
        // Kính thật (NSGlassEffectView): trong onboarding đúng 1 lớp, vibrancy sidebar đã gỡ, khung kính == bounds contentView, và vẫn khớp sau khi đổi cỡ cửa sổ / đổi theme.
        const probe = async resize => { try { return await inv('glass_probe', { resize: resize ?? null }); } catch (e) { return { error: String(e && e.message || e) }; } };
        const same = p => p.glassFrame && p.glassFrame.length === 4 && Math.abs(p.glassFrame[2] - p.contentBounds[0]) < 1.5 && Math.abs(p.glassFrame[3] - p.contentBounds[1]) < 1.5 && Math.abs(p.glassFrame[0]) < 1.5 && Math.abs(p.glassFrame[1]) < 1.5;
        let p0 = await probe(); for (let k = 0; k < 20 && !p0.error && !(p0.glassCount === 1 && p0.visualEffectCount === 0); k++) { await sleep(250); p0 = await probe(); }
        await log('onb-glass-present', !p0.error && p0.glassCount === 1 && p0.visualEffectCount === 0 && same(p0), p0);
        const p1 = await probe([1180, 800]); let p1b = p1; for (let k = 0; k < 24 && !(!p1b.error && p1b.contentBounds && Math.abs(p1b.contentBounds[0] - 1180) < 2 && p1b.glassCount === 1 && same(p1b)); k++) { await sleep(250); p1b = await probe(); } // đổi cỡ cửa sổ xong khi khung kính khớp
        await log('onb-glass-follows-resize', !p1.error && !p1b.error && p1b.glassCount === 1 && same(p1b) && Math.abs(p1b.contentBounds[0] - 1180) < 2, p1b);
        const root = document.documentElement; const was = root.dataset.theme;
        for (const th of ['light', 'dark']) { root.dataset.theme = th; await wait(() => document.documentElement.dataset.theme === th, 3000); }
        let p2 = await probe(); for (let k = 0; k < 20 && !(!p2.error && p2.glassCount === 1 && same(p2)); k++) { await sleep(250); p2 = await probe(); }
         if (was === undefined) delete root.dataset.theme; else root.dataset.theme = was;
        if (!p0.error) { await probe([p0.contentBounds[0], p0.contentBounds[1]]); for (let k = 0; k < 24; k++) { const pr = await probe(); if (!pr.error && pr.contentBounds && Math.abs(pr.contentBounds[0] - p0.contentBounds[0]) < 2) break; await sleep(250); } } // trả cỡ cửa sổ về như cũ cho các bước sau (chờ tới khi đúng cỡ)
        await log('onb-glass-survives-theme', !p2.error && p2.glassCount === 1 && same(p2), p2);
      }
      const add = btn('+ Thêm thư mục');
      if (add && !foldersDone) {
        const rows = () => document.querySelectorAll('.fa-onb-sources > li:not(.empty)').length;
        const r0 = rows();
        picks.push(['__QA_DIR__/A', '__QA_DIR__/B']); add.click();
        await wait(() => rows() >= r0 + 2);
        await log('onb-add-two-at-once', rows() >= r0 + 2, { before: r0, after: rows(), h1, srcs: (await inv('list_sources', {})).map(s => s.path), ul: document.querySelector('.fa-onb-sources')?.outerHTML.slice(0, 600), alert: document.querySelector('.fa-onb [role=alert], .fa-onb-feedback')?.textContent, picksLeft: picks.length });
        await wait(() => btn('+ Thêm thư mục'));
        picks.push(['__QA_DIR__/C']); btn('+ Thêm thư mục').click();
        await wait(() => rows() >= r0 + 3);
        await log('onb-add-another-later', rows() >= r0 + 3, { after: rows() });
        await wait(() => btn('+ Thêm thư mục'));
        picks.push(['__QA_DIR__/A/']); btn('+ Thêm thư mục').click();
        await wait(() => rows() === r0 + 3, 15000); await wait(() => document.querySelector('.fa-onb-feedback, [role=alert]')?.textContent, 3000); // chờ thông báo trùng hiện (không có cũng đi tiếp)
        const fb = document.querySelector('.fa-onb-feedback, [role=alert]')?.textContent ?? '';
        await log('onb-duplicate-kept', rows() === r0 + 3, { after: rows(), feedback: fb.slice(0, 140) });
        const names = [...document.querySelectorAll('.fa-onb-sources > li:not(.empty)')].map(li => li.textContent.replace(/\s+/g, ' ').slice(0, 80));
        await log('onb-sources-list', names.length === r0 + 3, names);
        await snap('onb-folders-3');
        { // Đường dẫn rút gọn ở giữa, danh sách không đóng khung, cả cột trái cuộn; thả thư mục đã theo dõi: ghi chú tại chỗ, không thêm lần hai.
          const list = document.querySelector('.fa-onb-sources'); const cs = getComputedStyle(list); const left = getComputedStyle(document.querySelector('.fa-onb-left'));
          const paths = [...list.querySelectorAll('.path')].map(e => e.textContent);
          await log('onb-folders-unframed', paths.some(x => x.includes('/…/')) && cs.borderTopWidth === '0px' && cs.maxHeight === 'none' && /auto|scroll/.test(left.overflowY), { paths, border: cs.borderTopWidth, max: cs.maxHeight, left: left.overflowY });
          const note = () => document.querySelector('[data-testid=onb-watched]')?.textContent ?? '';
          const noteBefore = note(); // bước onb-duplicate-kept để lại ghi chú của thư mục A: phải chờ đúng ghi chú của B
          await inv('plugin:event|emit', { event: 'tauri://drag-drop', payload: { paths: ['__QA_DIR__/B'], position: { x: 200, y: 200 } } });
          const dropped = !!(await wait(() => /Đã theo dõi.*\/B$/.test(note()), 8000));
          await log('onb-drop-folder', dropped && rows() === r0 + 3, { noteBefore: noteBefore.slice(0, 160), note: note().slice(0, 160), alert: document.querySelector('.fa-onb [role=alert]')?.textContent ?? null, rows: rows() });
        }
        foldersDone = true;
        const go = await wait(() => btn('Tiếp tục'));
        go?.click(); await wait(() => { const hn = document.querySelector('.fa-onb h1')?.textContent ?? ''; return (hn !== '' && hn !== h1) || !document.querySelector('.fa-onb'); }, 8000); continue; // h1 rỗng = đang chuyển cảnh, chưa phải bước kế
      }
      if (h1 === 'Xong' && !tipsDone && !document.querySelector('[role=dialog]')) {
        tipsDone = true;
        // Cuối hướng dẫn: bảng phím tắt hiện trước khi vào thư viện (lưới thẻ, bỏ qua được); ô minh hoạ vuông không viền.
        await wait(() => document.querySelector('.fa-stage svg.fa-bp'), 8000); // màn Xong vẽ xong ô minh hoạ
        const vb = document.querySelector('.fa-stage svg.fa-bp')?.getAttribute('viewBox');
        const bw = document.querySelector('.fa-stage svg.fa-bp') ? getComputedStyle(document.querySelector('.fa-stage svg.fa-bp')).borderTopWidth : null;
        btn('Vào thư viện')?.click();
        const dlg = await wait(() => document.querySelector('[role=dialog] .fa-tips-grid'), 8000);
        await settle(300); await snap('onb-tips');
        const cards = dlg ? dlg.querySelectorAll('[data-testid=tip-card]').length : 0;
        const dots = document.querySelectorAll('.fa-onb-dots i').length;
        await log('onb-tips-overlay', !!dlg && cards >= 8 && vb === '0 0 480 480' && bw === '0px' && dots >= 6 && !document.querySelector('.fa-onb-keys, .fa-onb-stepno, .fa-legend'), { cards, vb, bw, dots, legend: !!document.querySelector('.fa-legend') });
        continue;
      }
      const order = /Kích hoạt/.test(h1) ? ['Để sau', 'Tiếp tục'] : ['Đã hiểu', 'Không dùng', 'Bỏ qua', 'Tiếp tục', 'Bắt đầu', 'Vào thư viện'];
      // Đóng bảng phím tắt là vào thẳng thư viện: .fa-onb biến mất, thoát vòng lặp.
      const b = await wait(() => (document.querySelector('.fa-onb') ? order.map(t => btn(t)).find(Boolean) : true), 120000);
      if (!b) { await log('onb-stuck', false, h1); break; }
      if (b === true) break;
      b.click(); await wait(() => { const hn = document.querySelector('.fa-onb h1')?.textContent ?? ''; return (hn !== '' && hn !== h1) || !document.querySelector('.fa-onb') || document.querySelector('[role=dialog]'); }, 4000); // h1 rỗng = đang chuyển cảnh: chờ bước kế vẽ h1 để không bỏ lỡ màn Xong; // sang bước kế (h1 đổi) hoặc onboarding đóng
    }
    await wait(() => !document.querySelector('.fa-onb'), 15000);
    await log('onb-finished', !document.querySelector('.fa-onb'), '');
    try { // Rời onboarding: kính phải biến mất và vibrancy sidebar trở lại (không sót NSGlassEffectView dưới webview).
      let pe; for (let k = 0; k < 20; k++) { try { pe = await inv('glass_probe', { resize: null }); } catch (e) { pe = { error: String(e && e.message || e) }; } if (!pe.error && pe.glassCount === 0 && pe.visualEffectCount === 1) break; await sleep(250); }
      await log('onb-glass-gone-after', !pe.error && pe.glassCount === 0 && pe.visualEffectCount === 1, pe);
    } catch (e) { await log('khối-lỗi: Rời onboarding: kính phải biến mất v', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    // THƯ VIỆN
    const cells = () => [...document.querySelectorAll('[role=gridcell][data-face-id]')];
    await wait(() => cells().length >= 10, 120000);
    await wait(() => document.fonts.status === 'loaded', 8000); await settle(300); await snap('library');
    await log('library-cells', cells().length >= 10, { cells: cells().length, header: document.querySelector('header')?.textContent.replace(/\s+/g, ' ').slice(0, 80) });
    // Topbar kính đã cuộn: nội dung đi dưới thanh, đường kẻ chỉ hiện khi đã cuộn; chụp Lưới + Danh sách, light/dark.
    try {
      const prevTheme = document.documentElement.dataset.theme;
      const hdrG = document.querySelector('header.fa-topbar');
      const scrollerG = () => document.querySelector('.fa-main [data-testid=library-grid-scroller], .fa-main .fa-fam-grid');
      for (const lay of ['Lưới', 'Danh sách']) {
        document.querySelector(`button[aria-label="${lay}"]`)?.click(); await settle(400);
        const sc = scrollerG(); if (!sc) continue;
        sc.scrollTop = 0; await settle(200);
        const atTop = !hdrG?.hasAttribute('data-scrolled');
        const canScroll = sc.scrollHeight > sc.clientHeight + 8; // thư viện QA chỉ ~13 font: lưới có thể vừa một màn, không cuộn được
        sc.scrollTop = 420; await settle(500);
        const scrolled = hdrG?.hasAttribute('data-scrolled');
        const cs = getComputedStyle(hdrG); const pb = getComputedStyle(hdrG, '::before');
        await log('topbar-scroll-edge-' + (lay === 'Lưới' ? 'grid' : 'list'), atTop && (canScroll ? !!scrolled && pb.boxShadow !== 'none' && pb.maskImage === 'none' : true), { atTop, canScroll, scrolled, hairline: pb.boxShadow, bar: pb.backgroundColor, backdrop: pb.backdropFilter || pb.webkitBackdropFilter || 'none', afterMask: getComputedStyle(hdrG, '::after').maskImage || getComputedStyle(hdrG, '::after').webkitMaskImage });
        for (const th of ['light', 'dark']) { document.documentElement.dataset.theme = th; await settle(300); await snap('topbar-scrolled-' + (lay === 'Lưới' ? 'grid' : 'list') + '-' + th); }
        sc.scrollTop = 0;
      }
      document.documentElement.dataset.theme = prevTheme; document.querySelector('button[aria-label="Lưới"]')?.click(); await settle(300);
    } catch (e) { await log('khối-lỗi: topbar cuộn', false, String(e && e.stack || e).slice(0, 400)); }
    // Chân sidebar: phẳng (sau), dáng cũ (trước, gỡ luật phẳng tại chỗ), và trạng thái hover (ép bằng lớp vì JS không tạo được :hover); light/dark.
    try {
      const prevT = document.documentElement.dataset.theme;
      const foot = document.querySelector('.fa-foot-actions');
      const btns = [...(foot?.querySelectorAll('.fa-iconbtn') ?? [])];
      const cs0 = btns[0] && getComputedStyle(btns[0]);
      await log('foot-buttons-flat', !!cs0 && btns.length >= 2 && cs0.boxShadow === 'none' && cs0.backgroundColor === 'rgba(0, 0, 0, 0)', { n: btns.length, bg: cs0?.backgroundColor, shadow: cs0?.boxShadow });
      const hov = document.createElement('style'); hov.textContent = '.fa-foot-actions .fa-iconbtn.__qa-h { background: var(--nav-hover) !important; }'; document.head.append(hov);
      for (const th of ['light', 'dark']) {
        document.documentElement.dataset.theme = th; await settle(300);
        await snap('foot-after-' + th);
        btns[1]?.classList.add('__qa-h'); await settle(150); await snap('foot-hover-' + th); btns[1]?.classList.remove('__qa-h');
      }
      hov.remove();
      const removed = [];
      for (const sh of document.styleSheets) { let rs; try { rs = sh.cssRules; } catch { continue; } for (let k = rs.length - 1; k >= 0; k--) if ((rs[k].selectorText || '').includes('.fa-foot-actions .fa-iconbtn')) { removed.push([sh, k, rs[k].cssText]); sh.deleteRule(k); } }
      foot.style.padding = '0 4px';
      for (const th of ['light', 'dark']) { document.documentElement.dataset.theme = th; await settle(300); await snap('foot-before-' + th); }
      foot.style.padding = ''; for (const [sh, k, txt] of removed.reverse()) sh.insertRule(txt, k);
      document.documentElement.dataset.theme = prevT; await settle(200);
    } catch (e) { await log('khối-lỗi: chân sidebar', false, String(e && e.stack || e).slice(0, 400)); }
    // Probe blur của WKWebView: phần tử thường có backdrop-filter vs ::before (z-index:-1) vs ::before của chính thanh; chụp để nhìn mức mờ.
    try {
      document.querySelector('button[aria-label="Danh sách"]')?.click(); await settle(400);
      const sc = document.querySelector('.fa-main [data-testid=library-grid-scroller], .fa-main .fa-fam-grid'); if (sc) { sc.scrollTop = 300; await settle(300); }
      const st = document.createElement('style'); st.id = '__bf';
      st.textContent = `.__bf { position: fixed; top: 150px; width: 300px; height: 110px; z-index: 9999; }
        .__bf-a { left: 540px; -webkit-backdrop-filter: blur(24px) saturate(180%); backdrop-filter: blur(24px) saturate(180%); background: rgba(128,128,128,.05); }
        .__bf-b { left: 860px; background: transparent; } .__bf-b::before { content: ''; position: absolute; inset: 0; z-index: -1; -webkit-backdrop-filter: blur(24px) saturate(180%); backdrop-filter: blur(24px) saturate(180%); background: rgba(128,128,128,.05); }
        .__bf-d { left: 540px; top: 290px; will-change: backdrop-filter; -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); background: rgba(128,128,128,.05); }
        .__bf-e { left: 860px; top: 290px; transform: translateZ(0); -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); background: rgba(128,128,128,.05); }
        .__bf-f { left: 1180px; top: 290px; -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); background: rgba(128,128,128,.4); }
        .__bf-c { left: 1180px; -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); background: rgba(128,128,128,.05); }`;
      document.head.append(st);
      const mk = c => { const d = document.createElement('div'); d.className = '__bf ' + c; document.body.append(d); return d; };
      const A = mk('__bf-a'), B = mk('__bf-b'), C = mk('__bf-c'), D = mk('__bf-d'), E = mk('__bf-e'), F = mk('__bf-f');
      await settle(400);
      const bf = el => { const c = getComputedStyle(el); return c.backdropFilter || c.webkitBackdropFilter || 'none'; };
      const hdr = document.querySelector('header.fa-topbar');
      const info = { transparentConf: window.__QA_TRANSPARENT ?? 'n/a', willChange: bf(D), translateZ: bf(E), elem: bf(A), pseudo: bf(B) === 'none' ? getComputedStyle(B, '::before').backdropFilter || getComputedStyle(B, '::before').webkitBackdropFilter || 'none' : bf(B), elemNoSaturate: bf(C), topbarBefore: getComputedStyle(hdr, '::before').backdropFilter || getComputedStyle(hdr, '::before').webkitBackdropFilter || 'none', supports: CSS.supports('backdrop-filter', 'blur(4px)') + '/' + CSS.supports('-webkit-backdrop-filter', 'blur(4px)'), reduce: document.documentElement.hasAttribute('data-reduce-transparency'), mqReduce: matchMedia('(prefers-reduced-transparency: reduce)').matches };
      await log('PROBE-backdrop ' + JSON.stringify(info), true);
      await snap('backdrop-probe');
      A.remove(); B.remove(); C.remove(); D.remove(); E.remove(); F.remove(); st.remove();
      if (sc) sc.scrollTop = 0; document.querySelector('button[aria-label="Lưới"]')?.click(); await settle(300);
    } catch (e) { await log('khối-lỗi: probe backdrop', false, String(e && e.stack || e).slice(0, 400)); }
    const roboto = cells().find(c => /Roboto/.test(c.textContent) && !/Italic/.test(c.textContent));
    roboto?.click();
    const panel = await wait(() => document.querySelector('[aria-label="Chi tiết font"]'));
    await log('detail-open', !!panel, panel?.querySelector('h2')?.textContent);
    // GIẢI PHẪU
    document.querySelector('[role=tab][aria-label="Giải phẫu"]')?.click();
    { const sa = await wait(() => document.querySelector('[data-testid=anat-showall]'), 30000); if (sa && sa.getAttribute('aria-expanded') !== 'true') sa.click(); } // B1: sáu số chính hiện sẵn, "Xem tất cả" mở bảng đủ số đo
    const rows = await wait(() => { const r = [...document.querySelectorAll('[data-testid=axis-row]')]; return r.length ? r : null; }, 30000);
    const texts = (rows ?? []).map(r => r.textContent.replace(/\s+/g, ' ').trim());
    const numeric = texts.filter(t => /\d+[.,]\d+|\d+\s*°/.test(t)); // đơn vị chung nằm ở tiêu đề nhóm, hàng chỉ còn số
    await snap('anatomy');
    await log('anatomy-numbers', numeric.length >= 5, { rows: texts.length, numeric: numeric.length, sample: texts.slice(0, 8) });
    // Đường kẻ Hxg phải trùng chữ: đo cap của 'H' bằng canvas với đúng font đang vẽ, so với đường cap trong SVG (±1 đơn vị viewBox).
    const hxgCheck = async (step, shot, notFamily = null) => {
      const hxgSvg = await wait(() => { const v = document.querySelector('svg.fa-hxg'); const f = document.querySelector('[data-testid=hxg-text]')?.style.fontFamily; return v && /^(ok|mismatch)$/.test(v.dataset.guides ?? '') && (!notFamily || (f && f !== notFamily)) ? v : null; }, 20000);
      const hxgText = document.querySelector('[data-testid=hxg-text]');
      const capLine = hxgSvg?.querySelector('[data-testid=guide-line][data-line=cap]');
      let inkCap = null;
      if (hxgText) { const c2 = document.createElement('canvas').getContext('2d'); c2.font = '100px ' + hxgText.style.fontFamily; inkCap = c2.measureText('H').actualBoundingBoxAscent; }
      const capY = capLine ? +capLine.getAttribute('y1') : null;
      await snap(shot);
      await log(step, !!hxgSvg && capY !== null && inkCap !== null && Math.abs((112 - inkCap) - capY) <= 1, { capY, expected: inkCap === null ? null : 112 - inkCap, status: hxgSvg?.dataset.guides, family: hxgText?.style.fontFamily, name: document.querySelector('.fa-p-name')?.textContent });
    };
    await hxgCheck('anatomy-hxg-guides-match', 'anatomy-hxg');
    try {
      const orig = document.querySelector('[role=gridcell][aria-selected=true]');
      const serifCell = [...document.querySelectorAll('[role=gridcell][data-face-id]')].find(c => /Playfair|Baskerville/.test(c.textContent ?? ''));
      if (serifCell && orig) { const prevFam = document.querySelector('[data-testid=hxg-text]')?.style.fontFamily; serifCell.click(); await hxgCheck('anatomy-hxg-guides-match-serif', 'anatomy-hxg-serif', prevFam); orig.click(); await wait(() => document.querySelector('[data-testid=hxg-text]')?.style.fontFamily === prevFam, 8000); }
      else await log('anatomy-hxg-guides-match-serif', false, { error: 'không tìm thấy ô serif hoặc ô đang chọn (SKIPPED, không tính là pass)', hasSerif: !!serifCell, hasOrig: !!orig });
    } catch (e) { await log('khối-lỗi: khoi', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    const [okA, termA] = await focusStep('anatomy-term-tooltips', async () => { const r = await termCheck('[data-testid=axis-row] [data-term]'); return [r.n >= 5 && r.bad.length === 0 && r.art > 0, r]; }, async () => { await wait(() => !document.querySelector('[role=tooltip]'), 3000); });
    await log('anatomy-term-tooltips', okA, termA);
    const axisNames = [...document.querySelectorAll('[data-testid=axis-row] .fa-axis-name')].map(e => ({ text: e.textContent.trim(), term: e.dataset.term }));
    await log('anatomy-labels-english', axisNames.length >= 10 && axisNames.every(n => n.term && !/[À-ỹ]/.test(n.text)), { total: axisNames.length, bad: axisNames.filter(n => !n.term || /[À-ỹ]/.test(n.text)), sample: axisNames.slice(0, 8).map(n => n.text) });
    // TƯƠNG TỰ
    document.querySelector('[role=tab][aria-label="Tương tự"]')?.click();
    const acts = await wait(() => { const a = [...document.querySelectorAll('.fa-sim-actions')]; return a.length ? a : null; }, 60000);
    const items = (acts ?? []).map(a => a.closest('li, article, div')?.parentElement?.textContent.replace(/\s+/g, ' ').slice(0, 70));
    const fams = (acts ?? []).map(a => (a.closest('li, article') ?? a.parentElement)?.querySelector('h3, h4, strong, b')?.textContent ?? '');
    await fontsReady(); await settle(300); await snap('similar');
    await log('similar-families', !!acts && !fams.some(f => /^Roboto( FAQA)?$/.test(f.trim())), { count: acts?.length ?? 0, fams, hasOpen: !!btn('Mở font'), hasFamily: !!btnHas('Xem family') });
    // XEM FAMILY
    const xf = btnHas('Xem family'); const target = fams[0];
    xf?.click();
    const chip = await wait(() => document.querySelector('.fa-family-chip'), 20000);
    await wait(() => cells().length > 0, 15000); await fontsReady(); await settle(300);
    await snap('family-chip');
    await log('view-family', !!chip, { chip: chip?.textContent, title: chip?.getAttribute('aria-label'), target, cells: cells().length, cellNames: cells().slice(0, 6).map(c => c.textContent.replace(/\s+/g, ' ').slice(-40)) });
    // Breadcrumb: "‹ Library", "›", tên họ và số đếm phải cùng một baseline (đo bằng hộp inline rỗng đặt trong chữ).
    const baseline = s => { const el = document.querySelector(s); if (!el) return null; const i = document.createElement('i'); i.style.cssText = 'display:inline-block;width:0;height:0'; el.appendChild(i); const y = i.getBoundingClientRect().bottom; i.remove(); return +y.toFixed(2); };
    const bases = ['.fa-family-chip span', '.fa-crumb-sep', '.fa-ttl h1', '.fa-ttl .fa-cnt'].map(baseline);
    await log('family-crumb-baseline', bases.every(v => v !== null && Math.abs(v - bases[0]) <= 0.5), { chip: bases[0], sep: bases[1], name: bases[2], count: bases[3] });
    // LỌC
    const groups = [...document.querySelectorAll('.fa-topbar [data-group]')].map(b => b.dataset.group);
    await log('filter-groups-on-topbar', ['category', 'properties', 'language', 'more'].every(g => groups.includes(g)) && !document.querySelector('.fa-topbar [data-group="category"][data-set="true"], .fa-topbar [data-group="language"][data-set="true"]'), { groups });
    const before = cells().length;
    const sp = await addFilter('style');
    const it = sp?.querySelector('[data-testid=slant-italic]');
    it?.click();
    await wait(() => cells().length !== before || chipOf('style')?.dataset.set === 'true', 15000); await fontsReady(); await settle(300);
    const chip2 = document.querySelector('.fa-family-chip');
    await snap('filter-italic');
    await log('filter-italic', !!sp && !!it, { before, after: cells().length, chip: chip2?.getAttribute('aria-label'), filterChip: chipOf('style')?.textContent });
    await clearChips();
    await log('filter-cleared', true, { cells: cells().length, chip: document.querySelector('.fa-family-chip')?.getAttribute('aria-label') });
    // BỘ LỌC trên toàn thư viện: khoảng slider lấy p1–p99 của chính thư viện, không phải 0–1
    document.querySelector('.fa-family-chip')?.click(); await wait(() => !document.querySelector('.fa-family-chip'), 8000);
    const rangesAll = [];
    for (const axis of ['x_height_em', 'contrast']) { await addFilter(axis); await wait(() => popPair().length > 1, 20000); rangesAll.push(popPair()); } // popover chỉ có ô số khi khoảng của thư viện đã về
    await fontsReady(); await settle(300); await snap('filter-full-library');
    await log('filter-full-library', rangesAll.filter(r => r.length > 1).length >= 2 && rangesAll.some(r => r !== '0–1') && !document.querySelector('.fa-family-chip'), { cells: cells().length, rangesAll });
    await clearChips();
    // HÀNG CHIP: menu, popover, bàn phím
    try {
      const key = (el, init) => el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
      const total = () => Number((document.querySelector('[data-testid=view-count]')?.textContent ?? '').replace(/\D/g, '')) || 0;
      await wait(() => total() > 0, 8000);
      const base = total();
      key(document, { key: 'f', code: 'KeyF', metaKey: true, altKey: true });
      const opened = await wait(() => document.querySelector('[data-testid=group-popover][data-type=category]'), 8000);
      await log('shortcut-opens-filter-group', !!opened, null);
      // Mục đang focus có thể hiện thẻ thuật ngữ: Esc đầu đóng thẻ, Esc sau đóng popover.
      for (let i = 0; i < 3 && anyPop(); i++) { key(document.activeElement ?? document, { key: 'Escape' }); await sleep(300); }
      await addFilter('x_height_em');
      await wait(() => pop()?.querySelector('.fa-axis-name[data-term]'), 20000); // tên trục chỉ vẽ khi khoảng của thư viện đã về
      const tt = await termCheck('[data-testid=group-popover] [data-section=x_height_em] .fa-axis-name[data-term]');
      await log('filter-term-tooltips', tt.n >= 1 && tt.bad.length === 0 && tt.art > 0, tt);
      await clearChips();
      // Weight bằng bàn phím: lưới đổi số lượng, chip hiện giá trị, nháy đúp thanh = bỏ lọc
      await addFilter('weight_class');
      const lo = await wait(() => pop()?.querySelector('[data-testid=rs-lo]'), 20000);
      lo?.focus(); for (let i = 0; i < 5; i++) { const v0 = lo?.getAttribute('aria-valuenow'); key(lo, { key: 'ArrowRight' }); await wait(() => lo?.getAttribute('aria-valuenow') !== v0, 3000); } // mỗi phím phải được React nhận (giá trị đổi) trước phím kế, không bắn dồn
      await wait(() => chipOf('weight_class')?.dataset.set === 'true' && total() > 0 && total() < base, 10000);
      const after = total();
      const th0 = document.documentElement.dataset.theme;
      for (const th of ['light', 'dark']) { document.documentElement.dataset.theme = th; await settle(250); await snap('filter-chips-' + th); }
      if (th0) document.documentElement.dataset.theme = th0; else delete document.documentElement.dataset.theme;
      await log('weight-chip-filters-grid', chipOf('weight_class')?.dataset.set === 'true' && after > 0 && after < base, { base, after, chip: chipOf('weight_class')?.textContent });
      pop()?.querySelector('[data-testid=rs-track]')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await wait(() => !chipOf('weight_class') && total() === base, 10000); // chip chỉ do giá trị sinh ra nên mất theo giá trị
      await log('weight-dblclick-resets', !chipOf('weight_class') && total() === base, { total: total(), base });
      await closePop();
      await log('filter-popover-esc-closes', !anyPop(), null);
      await clearChips();
      // LỌC NGÔN NGỮ (Hyperglot): chọn Tiếng Việt "đủ" → lưới còn font đủ dấu, mọi badge là vie/full; ảnh picker (dark)
      {
        const fpL = await addFilter('lang');
        const row = await wait(() => fpL?.querySelector('[data-code=vie]'), 30000);
        const totalBefore = total();
        row?.click();
        await wait(() => chipOf('lang')?.dataset.set === 'true', 8000);
        const labelFull = document.querySelector('[data-code=vie]')?.getAttribute('aria-label') ?? '';
        const th2 = document.documentElement.dataset.theme;
        document.documentElement.dataset.theme = 'dark'; await settle(250);
        await snap('lang-picker-dark');
        if (th2) document.documentElement.dataset.theme = th2; else delete document.documentElement.dataset.theme;
        await closePop(); await wait(() => total() > 0 && document.querySelectorAll('[role=gridcell] .fa-fam').length > 0, 10000);
        // Lọc Tiếng Việt: mọi thẻ còn lại đủ ký tự → không thẻ nào có dấu "!" thiếu ký tự.
        const marks = [...document.querySelectorAll('[role=gridcell] [data-testid=lang-note]')];
        const after = total();
        const bad = marks.map(m => m.textContent);
        await log('lang-filter-narrows-and-badges', !!row && /(đủ|full)$/.test(labelFull) && after > 0 && after <= totalBefore && bad.length === 0, { totalBefore, after, label: labelFull, marks: marks.length, bad });
        await clearChips();
        // Số đếm cập nhật bất đồng bộ sau khi bỏ lọc: đợi tới khi về đúng giá trị (tối đa 8 giây) thay vì đọc ngay sau một lần sleep cố định.
        const langCleared = await wait(() => noFilters() && total() === totalBefore, 8000);
        await log('lang-filter-cleared', !!langCleared, { total: total(), totalBefore });
      }
      // Gỡ MỘT mục từ dòng "đang lọc" trong popover nhóm → toast Hoàn tác; ⌘⌫ ở ô tìm trống → xoá hết
      const sp2 = await addFilter('style');
      sp2?.querySelector('[data-testid=slant-italic]')?.click();
      await wait(() => chipOf('style')?.dataset.set === 'true', 10000);
      const withFilter = total();
      const rm = await wait(() => document.querySelector('[data-testid=group-popover] [data-chip-remove=italic]'), 5000);
      rm?.click();
      await wait(() => !chipOf('style'), 5000);
      // Đúng toast của lần gỡ này (nêu tên "Italic"): toast "xoá tất cả" của các bước trước có thể còn trên màn hình.
      const undoBtn = await wait(() => [...document.querySelectorAll('.fa-toast')].find(x => x.textContent.includes('Italic'))?.querySelector('button:not([aria-label])'), 5000);
      await log('popover-removes-one-filter', !!rm && !chipOf('style') && !!undoBtn, { remove: !!rm, undo: !!undoBtn });
      await closePop();
      undoBtn?.click(); await wait(() => !!chipOf('style') && total() === withFilter, 10000);
      await log('toast-undo-restores', !!chipOf('style') && total() === withFilter, { total: total(), withFilter });
      // dọn: bỏ lọc để các bước sau chạy trên thư viện đầy đủ
      const sinput = document.querySelector('.fa-search input');
      sinput?.focus(); key(sinput ?? document, { key: 'Backspace', metaKey: true }); await wait(noFilters, 10000);
      await log('chips-clear-all', noFilters(), null);
    } catch (e) { await log('khối-lỗi: HÀNG CHIP LỌC', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    // CÀI ĐẶT → SIDEBAR
    document.querySelector('button[aria-label="Cài đặt"]')?.click();
    const st = await wait(() => document.querySelector('[data-testid=settings]'));
    await snap('settings');
    // Theme tối qua radio trong Cài đặt (đường thật: applyTheme + theme cửa sổ native cho lớp kính sidebar), không đặt data-theme bằng JS.
    try {
      const radioOf = re => [...document.querySelectorAll('[data-testid=settings] input[type=radio][name=theme]')].find(r => re.test(r.closest('label')?.textContent ?? ''));
      radioOf(/^(Tối|Dark)$/)?.click(); await wait(() => document.documentElement.dataset.theme === 'dark', 8000); await settle(300);
      await snap('settings-dark-real');
      const darkApplied = document.documentElement.dataset.theme === 'dark';
      radioOf(/^(Sáng|Light)$/)?.click(); await wait(() => document.documentElement.dataset.theme === 'light', 8000);
      await log('settings-theme-radio-dark', darkApplied && document.documentElement.dataset.theme === 'light', { darkApplied, after: document.documentElement.dataset.theme });
    } catch (e) { await log('khối-lỗi: Theme tối qua radio trong Cài đặt đư', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    // 0.4.0 — Cài đặt: "Xoá danh sách font vừa xem" (Dữ liệu) và công tắc "Tự phát hiện font thêm, xoá hoặc đổi trong thư mục nguồn" (Thư viện và nguồn).
    try {
      const goto = async name => { const b = [...document.querySelectorAll('.fa-set-nav button')].find(x => x.textContent.trim() === name); b?.click(); return !!b; };
      const recentN = async () => (await inv('recent_views', { limit: 50 })).length;
      const had = await recentN();
      const nav1 = await goto('Dữ liệu');
      const clr = await wait(() => document.querySelector('[data-testid=clear-recent]'), 10000);
      clr?.click();
      const toast = await wait(() => [...document.querySelectorAll('.fa-toast')].find(x => /Đã xoá danh sách font vừa xem/.test(x.textContent)), 8000);
      let left = -1; for (let i = 0; i < 40 && left !== 0; i++) { left = await recentN(); if (left !== 0) await sleep(250); }
      await log('settings-clear-recent', nav1 && !!clr && !!toast && left === 0, { had, left, toast: !!toast });
      const nav2 = await goto('Thư viện và nguồn');
      const sw = await wait(() => [...document.querySelectorAll('[role=switch]')].find(x => x.getAttribute('aria-label') === 'Tự phát hiện font thêm, xoá hoặc đổi trong thư mục nguồn'), 10000);
      const watch = async () => (await inv('get_settings', {})).cloudWatch;
      const w0 = await watch();
      sw?.click();
      let w1 = w0; for (let i = 0; i < 40 && w1 === w0; i++) { await sleep(250); w1 = await watch(); }
      const aria1 = sw?.getAttribute('aria-checked');
      sw?.click();
      let w2 = w1; for (let i = 0; i < 40 && w2 === w1; i++) { await sleep(250); w2 = await watch(); }
      await log('settings-cloud-watch', nav2 && !!sw && w1 === !w0 && w2 === w0 && aria1 === String(w1), { w0, w1, w2, aria1 });
    } catch (e) { await log('khối-lỗi: 040  Cài đặt Xoá danh sách font vừa', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    // Bật font tự động (0.3.0): nhóm có đủ 6 app theo thứ tự cố định, công tắc chung, nhật ký; trạng thái thật do backend quyết nên chỉ kiểm cấu trúc.
    try {
      [...document.querySelectorAll('.fa-set-nav button')].find(b => /(Bật font tự động|Auto-activation)/.test(b.textContent))?.click();
      await wait(() => document.querySelectorAll('[data-testid=auto-app]').length === 6, 15000);
      const ids = [...document.querySelectorAll('[data-testid=auto-app]')].map(x => x.dataset.app).join(',');
      for (const th of ['dark', 'light']) { document.documentElement.dataset.theme = th; await settle(250); await snap('auto-activation-' + th); }
      await log('auto-activation-page', ids === 'photoshop,aftereffects,illustrator,indesign,incopy,affinity' && !!document.querySelector('[data-testid=auto-switch]') && !!document.querySelector('[data-testid=auto-log], [data-testid=auto-log-empty]') && !document.querySelector('[data-testid=auto-error]'), { ids, error: document.querySelector('[data-testid=auto-error]')?.textContent ?? null });
    } catch (e) { await log('khối-lỗi: Bật font tự động 030 nhóm có đủ 6 ap', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    const nav = [...document.querySelectorAll('[aria-label="Thanh bên"] button, nav button, aside button')].find(b => b.textContent.includes('Tất cả'));
    nav?.click();
    const left = await wait(() => !document.querySelector('[data-testid=settings]') && cells().length > 0, 10000);
    await fontsReady(); await settle(300); await snap('after-settings');
    await log('settings-sidebar-leaves', !!st && !!left, { settingsOpened: !!st, navFound: !!nav, cells: cells().length });

    // ===== TÊN TRÊN THẺ BẰNG FONT GIAO DIỆN · TOOLTIP · ĐA CHỌN · MENU NGỮ CẢNH (sáng) =====
    document.documentElement.dataset.theme = 'light';
    const key = c => c.querySelector('[data-testid=face-name]');
    const hover = el => el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    const unhover = el => el.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' }));
    const tip = () => document.querySelector('[role=tooltip]');
    const names = () => cells().map(key).filter(Boolean);
    await wait(() => cells().length >= 10 && names().length >= 3, 30000);
    await fontsReady(); await settle(100); await snap('cards-ui-font-names');
    // Tên thẻ dùng chung một font giao diện; chỉ phần preview mới dùng font thật của face.
    const nameFams = [...new Set(names().map(n => getComputedStyle(n).fontFamily))];
    const ownMarked = names().filter(n => n.dataset.ownFont).length;
    await log('card-names-ui-font', names().length >= 3 && nameFams.length === 1 && ownMarked === 0, { names: names().length, families: nameFams.slice(0, 3), ownMarked });
    // Tooltip: rê chuột vào chấm tiếng Việt của thẻ đầu, rồi vào nút Cài đặt
    const vi0 = cells()[0].querySelector('.fa-star');
    hover(vi0);
    // Tất định: tooltip phải là của ĐÚNG phần tử (aria-describedby trỏ tới nó), và phải đóng hẳn trước khi sang phần tử kế; không dùng sleep cố định.
    const tipFor = el => () => { const x = tip(); return x && el.getAttribute('aria-describedby')?.split(' ').includes(x.id) ? x : null; };
    const closed = () => wait(() => !tip(), 5000);
    const t1 = await wait(tipFor(vi0), 20000);
    const t1Text = t1?.textContent; await settle(100); await snap('tooltip-badge');
    unhover(vi0); await closed();
    const gear = document.querySelector('button[aria-label="Cài đặt"]');
    hover(gear);
    const t2 = await wait(tipFor(gear), 20000);
    const t2Text = t2?.textContent; await settle(100); await snap('tooltip-settings');
    unhover(gear); await closed();
    await log('tooltip-hover', !!t1 && !!t2 && /Cài đặt/.test(t2Text) && /⌘,/.test(t2Text) && !tip(), { badge: t1Text, gear: t2Text, leftover: !!tip(), nativeTitles: document.querySelectorAll('[title]').length });
    // Đa chọn: click + ⌘-click. Đo lưới so với panel chi tiết trước/sau khi panel mở và thanh chọn xuất hiện.
    const r1 = n => Math.round(n * 10) / 10;
    const rect = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: r1(r.left), r: r1(r.right), t: r1(r.top), b: r1(r.bottom), w: r1(r.width) }; };
    const measure = label => {
      const sc = document.querySelector('[data-testid=library-grid-scroller]'); const grid = document.querySelector('[role=grid]');
      const lib = document.querySelector('.fa-lib'); const panel = document.querySelector('aside.fa-panel');
      const size = Number(document.querySelector('[data-testid=sample-open]')?.dataset.size ?? 34);
      const cols = Number(grid?.getAttribute('aria-colcount'));
      const expected = grid ? Math.max(1, Math.floor((grid.getBoundingClientRect().width - 28) / (140 + size * 2.6 + 8))) : null;
      const sr = sc?.getBoundingClientRect(); const pr = panel?.getBoundingClientRect();
      return { label, scroller: rect(sc), grid: rect(grid), lib: rect(lib), panel: rect(panel), cols, expected, fits: !!sr && (!pr || sr.right <= pr.left + 1), colsOk: cols === expected, hidden: document.hidden, focus: document.hasFocus() };
    };
    // rAF có thể không chạy khi cửa sổ QA ở nền → hẹn giờ thật để không treo; số tick = 0 chứng minh WebView đang không dựng khung.
    const rafTicks = ms => new Promise(res => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) rawRaf(f); }; rawRaf(f); setTimeout(() => res(n), ms + 100); });
    const cs = cells();
    const m0 = measure('before-panel');
    cs[0].click(); await sleep(300); // CÓ CHỦ Ý theo thời gian: đo lưới ở +300ms/+800ms sau khi panel mở để bắt đè lấn nhất thời trong lúc animation
    const m1 = measure('panel-open+300ms');
    await sleep(500); // (tiếp) mốc +800ms
    const m1b = measure('panel-open+800ms');
    cs[1].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }));
    const bar = await wait(() => document.querySelector('[data-testid=selection-count]'), 5000);
    await settle(100); await snap('selection-bar');
    await log('cmd-click-two', /^2 đã chọn$/.test(bar?.textContent ?? ''), { bar: bar?.textContent, selected: cells().filter(c => c.getAttribute('aria-selected') === 'true').length });
    const m2 = measure('bar-shown');
    await sleep(500); // CÓ CHỦ Ý theo thời gian: mốc +500ms sau khi thanh chọn hiện (lưới không được bị đè)
    const m3 = measure('bar-shown+500ms');
    const ticks = await rafTicks(500);
    const m4 = measure('after-raf');
    await log('grid-fits-panel', [m1, m1b, m2, m3, m4].every(m => m.fits && m.colsOk), { rafTicksIn500ms: ticks, m0, m1, m1b, m2, m3, m4 });
    const barBox = bar?.closest('.fa-selbar')?.getBoundingClientRect(); const hdr = document.querySelector('header.fa-topbar');
    // Lưới cuộn dưới thanh công cụ kính: chỗ nội dung bắt đầu = mép trên vùng cuộn + phần đệm, không phải mép trên lưới.
    const sc0 = document.querySelector('.fa-main [data-testid=library-grid-scroller], .fa-main .fa-fam-grid'); const contentTop = sc0 ? sc0.getBoundingClientRect().top + parseFloat(getComputedStyle(sc0).paddingTop) : null;
    await log('selection-bar-in-row', !!barBox && contentTop !== null && barBox.bottom <= contentTop + 1 && !!hdr?.contains(bar) && !!bar.closest('.fa-family-row'), { bar: barBox && [Math.round(barBox.top), Math.round(barBox.bottom)], contentTop: contentTop && Math.round(contentTop), header: hdr?.className });

    // Pill chọn: 2 font → Pair these · Compare dùng được, Find similar mờ
    const pcGroup = document.querySelector('.fa-selpill[role=group]');
    const actNames = [...(pcGroup?.querySelectorAll('button') ?? [])].map(b => b.getAttribute('aria-label'));
    await snap('topbar-actions-2');
    await log('topbar-actions-two', !!pcGroup && actNames.includes('So sánh') && actNames.includes('Ghép cặp') && pcGroup.querySelector('[aria-label="Tìm tương tự"]')?.getAttribute('aria-disabled') === 'true' && actNames.includes('2 chọn'), { actNames, text: pcGroup?.textContent });

    // Đang chọn 2 font thì Side Peek là bảng tóm tắt: chọn lại một font trước khi thử công tắc Active.
    const solo = async () => { cells()[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); await settle(400); };
    const pair = async () => { await solo(); cells()[1].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })); await settle(400); };
    await solo();

    // ACTIVE (2c): công tắc có nhãn, trạng thái + phạm vi, nút trên thẻ, Top Bar, ⌘⇧A, cả family. Engine CoreText THẬT nhưng chỉ font fixture trong thư mục QA;
    // mọi bước trả về trạng thái "tắt" và cuối cùng kiểm tra không còn font nào bật (phạm vi Persistent chỉ bật thoáng qua rồi đổi lại).
    try {
      const actOn = async () => (await inv('activation_state', {})).filter(x => x.state === 'active');
      const waitActive = async (pred, ms = 15000) => { const t0 = Date.now(); let last = null; while (Date.now() - t0 < ms) { last = await actOn(); if (pred(last)) return last; await sleep(200); } return last; };
      const row = () => document.querySelector('aside.fa-panel [data-testid=active-row]');
      const sw = () => row()?.querySelector('[data-testid=active-switch]');
      const status = () => row()?.querySelector('[data-testid=active-status]')?.textContent;
      // Số trên mục "Đang bật" của thanh bên phải đi theo mỗi lần bật/tắt (trước đây đứng yên ở 0).
      const navCount = () => [...document.querySelectorAll('button')].find(b => /^Đang bật/.test(b.textContent ?? ''))?.textContent?.replace(/\D/g, '');
      await wait(row, 10000);
      const termA2 = await termCheck('[data-testid=active-row] [data-term]');
      await log('active-peek-labelled', !!sw() && sw().getAttribute('aria-label') === 'Active' && sw().getAttribute('aria-checked') === 'false' && status() === 'Chưa bật' && termA2.n === 1 && termA2.bad.length === 0 && termA2.art === 1, { aria: sw()?.getAttribute('aria-label'), checked: sw()?.getAttribute('aria-checked'), status: status(), termA2 });
      sw().click();
      await wait(() => status() === 'Đang bật · phiên này', 15000);
      let st = await waitActive(x => x.length === 1);
      await wait(() => navCount() === '1', 8000);
      await snap('active-peek-on');
      await log('active-sidebar-count', navCount() === '1', { nav: navCount() });
      await log('active-peek-on-session', status() === 'Đang bật · phiên này' && sw().getAttribute('aria-checked') === 'true' && st.length === 1 && st[0].scope === 'session', { status: status(), state: st.map(x => [x.hashHex.slice(0, 8), x.scope, x.status]) });
      const scopeBtn = () => row()?.querySelector('[data-testid=active-scope]');
      scopeBtn()?.click();
      await wait(() => status() === 'Luôn bật', 15000);
      st = await waitActive(x => x.length === 1 && x[0].scope === 'persistent');
      const persistOk = status() === 'Luôn bật' && st.length === 1 && st[0].scope === 'persistent' && sw().getAttribute('aria-checked') === 'true';
      scopeBtn()?.click();
      await wait(() => status() === 'Đang bật · phiên này', 15000);
      st = await waitActive(x => x.length === 1 && x[0].scope === 'session');
      await log('active-peek-scope', persistOk && status() === 'Đang bật · phiên này' && st.length === 1 && st[0].scope === 'session', { persistOk, status: status(), state: st.map(x => [x.scope, x.status]) });
      // Thẻ: font đang mở trong panel là font vừa bật (cmd-click có thể đưa panel sang thẻ thứ hai): tìm theo trạng thái, không theo chỉ số.
      const pressed = c => c.querySelector('[data-testid=cell-active]')?.getAttribute('aria-pressed') === 'true';
      const [cOn, cOff] = [cells()[0], cells()[1]].sort((x, y) => Number(pressed(y)) - Number(pressed(x)));
      const dot = cOn.querySelector('[data-testid=active-dot]');
      const powBtn = cOff.querySelector('[data-testid=cell-active]');
      // Chấm là nút bật/tắt, đứng ĐẦU dòng tên (trước tên), phẳng không quầng: xanh khi bật, xám khi tắt; badge ngôn ngữ không dùng màu xanh của chấm.
      const firstOf = c => c.querySelector('.fa-fam-name')?.firstElementChild;
      const bgOf = c => getComputedStyle(c.querySelector('.fa-dot')).backgroundColor;
      const badge = cOn.querySelector('.fa-lang-badge');
      await log('active-dot-first-and-badge-neutral', firstOf(cOn) === cOn.querySelector('[data-testid=cell-active]') && getComputedStyle(cOn.querySelector('[data-testid=cell-active]')).position === 'absolute' && firstOf(cOff) === powBtn && powBtn.tagName === 'BUTTON' && bgOf(cOn) !== bgOf(cOff) && getComputedStyle(cOn.querySelector('.fa-dot')).boxShadow === 'none' && !cOn.querySelector('.fa-fam-foot [data-testid=cell-active]') && (!badge || getComputedStyle(badge).color !== bgOf(cOn)), { on: bgOf(cOn), off: bgOf(cOff), badge: badge && getComputedStyle(badge).color });
      await log('active-card-controls', pressed(cOn) && !pressed(cOff) && !!dot && !cOff.querySelector('[data-testid=active-dot]') && !!powBtn, { onHasDot: !!dot, offPressed: pressed(cOff), onPressed: pressed(cOn) });
      await pair();
      powBtn.click();
      st = await waitActive(x => x.length === 2);
      await wait(() => cOff.querySelector('[data-testid=active-dot]'), 8000);
      await snap('active-cards-on');
      await log('active-card-toggle', st.length === 2 && !!cOff.querySelector('[data-testid=active-dot]') && /^2 đã chọn$/.test(document.querySelector('[data-testid=selection-count]')?.textContent ?? ''), { n: st.length, selection: document.querySelector('[data-testid=selection-count]')?.textContent });
      // Thanh chọn: cả lựa chọn đang bật → nút "Tắt kích hoạt"; bấm → tắt hết; "Kích hoạt" → bật hết; ⌘⇧A → tắt.
      // Top Bar KHÔNG còn nút nguồn (hai nút cùng việc chỉ làm rối); ⌘⇧A vẫn chạy.
      const sbBtn = () => document.querySelector('[data-testid=selbar-activate]');
      const lbl = () => sbBtn()?.textContent;
      const noTopBtn = !document.querySelector('header.fa-topbar [data-testid=topbar-activate]');
      const labelOk1 = lbl() === 'Tắt kích hoạt';
      sbBtn().click();
      st = await waitActive(x => x.length === 0); await wait(() => lbl() === 'Kích hoạt', 8000);
      const offOk = st.length === 0 && lbl() === 'Kích hoạt' && navCount() === '0';
      sbBtn().click();
      st = await waitActive(x => x.length === 2); await wait(() => lbl() === 'Tắt kích hoạt', 8000);
      await wait(() => navCount() === '2', 8000);
      const onOk = st.length === 2 && lbl() === 'Tắt kích hoạt' && navCount() === '2';
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'A', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
      st = await waitActive(x => x.length === 0);
      await wait(() => navCount() === '0', 8000);
      await log('active-topbar-multi', noTopBtn && labelOk1 && offOk && onOk && st.length === 0 && navCount() === '0', { noTopBtn, labelOk1, offOk, onOk, afterShortcut: st.length, nav: navCount() });
      await solo(); await wait(() => document.querySelector('aside.fa-panel [data-testid=family-active]'), 8000);
      // Cả family: nút cạnh StyleDropdown bật mọi kiểu của family (≥ 2 file), bấm lại tắt hết.
      const famBtn = () => document.querySelector('aside.fa-panel [data-testid=family-active]');
      const styleCount = Number((document.querySelector('aside.fa-panel .fa-dd-btn .cnt')?.textContent ?? '').replace(/\D/g, '')) || 0;
      famBtn()?.click();
      st = await waitActive(x => x.length >= 1 && (styleCount <= 1 || x.length >= 2) && famBtn()?.getAttribute('aria-pressed') === 'true');
      const famOn = !!famBtn() && famBtn().getAttribute('aria-pressed') === 'true';
      await snap('active-family-on');
      famBtn()?.click();
      const stOff = await waitActive(x => x.length === 0);
      await wait(() => famBtn()?.getAttribute('aria-pressed') === 'false', 8000);
      await log('active-family', famOn && stOff.length === 0 && famBtn()?.getAttribute('aria-pressed') === 'false', { styleCount, onCount: st.length, famOn, offCount: stOff.length });
      // Dark: ảnh panel + thẻ đang bật.
      sw().click(); await waitActive(x => x.length === 1);
      const themeAct = document.documentElement.dataset.theme; document.documentElement.dataset.theme = 'dark'; await settle(400);
      await snap('active-peek-dark');
      if (themeAct) document.documentElement.dataset.theme = themeAct; else document.documentElement.removeAttribute('data-theme');
      sw().click(); const fin = await waitActive(x => x.length === 0);
      await log('active-clean', fin.length === 0, { left: fin.map(x => [x.hashHex.slice(0, 8), x.scope]) });
    } catch (e) { await log('khối-lỗi: mọi bước trả về trạng thái tắt và cu', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA

    await pair();
    // Compare (⇧C / nút) với 2 font: màn Compare thật, số đo thật, Esc quay lại giữ vùng chọn
    // Pill gỡ/dựng lại theo vùng chọn: tìm lại nút lúc bấm, không dùng phần tử đã giữ từ trước.
    const compareBtn = document.querySelector('.fa-selpill button[aria-label="So sánh"]');
    compareBtn?.click();
    const tbl = await wait(() => document.querySelector('.cmp-tbl'), 30000);
    await wait(() => document.querySelectorAll('.cmp-tbl .cmp-metric, .cmp-tbl .cmp-na').length >= 8, 30000);
    await settle(600); await snap('compare-open');
    const colHeads = [...document.querySelectorAll('.cmp-tbl .ch')];
    const metricCells = document.querySelectorAll('.cmp-tbl .cmp-metric').length;
    const ovlCount = 2; // Overlay không còn là hàng; kiểm ở các bước overlay bên dưới
    const crashed = /Lỗi giao diện/.test(document.body.textContent ?? '');
    const sizeBefore = [...document.querySelectorAll('.cmp-line')].map(x => x.style.fontSize);
    btn('Match x-height')?.click(); await wait(() => [...document.querySelectorAll('.cmp-line')].map(x => x.style.fontSize).join('|') !== sizeBefore.join('|'), 5000);
    const sizeAfter = [...document.querySelectorAll('.cmp-line')].map(x => x.style.fontSize);
    const xhRow = [...document.querySelectorAll('.cmp-tbl .row')].find(r => /x-height/.test(r.querySelector('.rh')?.textContent ?? ''));
    const xhVals = [...(xhRow?.querySelectorAll('.cmp-val b') ?? [])].map(b => b.textContent);
    const colResized = sizeAfter[1] !== sizeBefore[1] || xhVals[0] === xhVals[1]; // cột 2 đổi cỡ trừ khi x-height hai font bằng nhau
    await snap('compare-match-xheight');
    await log('compare-open', !!tbl && colHeads.length === 2 && colHeads[0].classList.contains('base') && metricCells >= 4 && ovlCount === 2 && !crashed && sizeBefore[0] === sizeAfter[0] && colResized, { colResized, xhVals, cols: colHeads.length, metricCells, ovlCount, crashed, sizeBefore, sizeAfter, text: tbl?.textContent.slice(0, 200) });
    // ── Compare v2 (H1–H8) ──
    const ariaBtn = (pre, root = document) => [...root.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? '').startsWith(pre));
    const heads = () => [...document.querySelectorAll('.cmp-tbl .ch')];
    const headName = h => h?.querySelector('.t span')?.textContent;
    // H1: cột property neo ngang (computed style thật trong WKWebView)
    const rhCs = getComputedStyle(document.querySelector('.cmp-tbl .rh[role=rowheader]')); const tblCs = getComputedStyle(document.querySelector('.cmp-tbl'));
    await log('compare-sticky-property-col', rhCs.position === 'sticky' && rhCs.left === '0px' && tblCs.overflowX !== 'hidden' && parseFloat(rhCs.zIndex) >= 2, { pos: rhCs.position, left: rhCs.left, tblOverflow: tblCs.overflowX, z: rhCs.zIndex });
    // H2: pin
    const namesBefore = heads().map(headName);
    ariaBtn('Pin cột', heads()[1])?.click(); await wait(() => heads()[0]?.dataset.pinned === 'true', 5000);
    const afterPin = heads().map(headName);
    await snap('compare-v2-pinned');
    await log('compare-pin', afterPin[0] === namesBefore[1] && heads()[0].dataset.pinned === 'true' && heads()[1].classList.contains('base') && /mốc/.test(heads()[1].textContent), { namesBefore, afterPin });
    ariaBtn('Bỏ pin', heads()[0])?.click(); await wait(() => heads()[0]?.dataset.pinned !== 'true', 5000);
    // H3: + thêm font, × bỏ
    const addBtn = [...document.querySelectorAll('.cmp-tbl button')].find(b => b.getAttribute('aria-label') === 'Thêm font');
    addBtn?.click();
    const dlg = await wait(() => document.querySelector('.cmp-picker'), 8000);
    const opt = await wait(() => dlg?.querySelector('button[role=option]'), 15000);
    const optName = opt?.textContent;
    await snap('compare-v2-picker');
    opt?.click(); await wait(() => heads().length === 3, 15000);
    const added = heads().length;
    await wait(() => document.querySelectorAll('.cmp-tbl .cmp-metric, .cmp-tbl .cmp-na').length >= 12, 20000);
    ariaBtn('Bỏ font này khỏi so sánh', heads()[2])?.click(); await wait(() => heads().length === 2, 8000);
    await log('compare-add-remove', !!dlg && !!optName && added === 3 && heads().length === 2 && !document.querySelector('.cmp-picker'), { optName, added, after: heads().length });
    // H6: sửa specimen tại chỗ, áp dụng mọi cột; ký tự thiếu xám + NoteMark
    const prevSample = document.querySelector('.cmp-edit')?.value;
    const setVal = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    setVal(document.querySelector('.cmp-edit'), 'Quạ đen 龍');
    await wait(() => [...document.querySelectorAll('.cmp-spec-view')].every(v => v.textContent === 'Quạ đen 龍'), 8000);
    const specNotes = () => [...document.querySelectorAll('.cmp-spec .fa-note')].filter(n => /^Thiếu:/.test(n.getAttribute('aria-label') ?? ''));
    await wait(() => specNotes().length >= document.querySelectorAll('.cmp-edit').length && document.querySelectorAll('.cmp-spec-view').length === [...document.querySelectorAll('.cmp-spec-view')].filter(v => v.querySelector('.miss')).length, 20000); // mọi cột đều thiếu 龍 (font Latin)
    const views = [...document.querySelectorAll('.cmp-spec-view')].map(v => v.textContent);
    const missNote = [...document.querySelectorAll('.cmp-spec .fa-note')].map(n => n.getAttribute('aria-label')).find(x => /^Thiếu:/.test(x ?? ''));
    const missCol = getComputedStyle(document.querySelector('.cmp-spec .miss')).color; const inkCol = getComputedStyle(document.querySelector('.cmp-spec-view')).color;
    await snap('compare-v2-edit');
    await log('compare-edit-specimen', document.querySelectorAll('.cmp-edit').length === 2 && views.every(v => v === 'Quạ đen 龍') && document.querySelector('.cmp-edit').value === 'Quạ đen 龍' && !!missNote && missCol !== inkCol && specNotes().length === 2 && [...document.querySelectorAll('.cmp-spec .miss')].every(m => !/^[A-Za-z0-9 ]$/.test(m.textContent)) && [...document.querySelectorAll('.cmp-spec-view')].every(v => v.querySelector('.miss')?.textContent === '龍' || [...v.querySelectorAll('.miss')].some(m => m.textContent === '龍')), { views, missNote, missCol, inkCol, miss: document.querySelectorAll('.cmp-spec .miss').length });
    // Chẩn đoán phát hiện glyph thiếu trong WKWebView thật (ghi số liệu để chỉnh phép thử)
    try {
      const famRaw = getComputedStyle(document.querySelector('.cmp-spec-view')).fontFamily; const famName = famRaw.split(',')[0].trim().replace(/^["']|["']$/g, '');
      const cv = document.createElement('canvas'); cv.width = 80; cv.height = 64; const g = cv.getContext('2d');
      const stacks = { famSerif: `40px "${famName}", serif`, famSans: `40px "${famName}", sans-serif`, famMono: `40px "${famName}", monospace`, famOnly: `40px "${famName}"`, noneSerif: '40px "__none__", serif', noneSans: '40px "__none__", sans-serif', noneOnly: '40px "__none__"' };
      const diag = {};
      for (const ch of ['龍', 'ạ', 'Q']) {
        diag[ch] = {};
        for (const [k, f] of Object.entries(stacks)) { g.clearRect(0, 0, 80, 64); g.font = f; g.fillStyle = '#000'; g.fillText(ch, 4, 48); const d = g.getImageData(0, 0, 80, 64).data; let sum = 0, h = 0; for (let i = 3; i < d.length; i += 4) { sum += d[i]; h = (h * 31 + d[i]) | 0; } g.font = f.replace('40px', '64px'); diag[ch][k] = `${sum}/${h}/${g.measureText(ch).width.toFixed(1)}`; }
      }
      await log('compare-glyph-diag', true, { famRaw, famName, diag, fontsCheck: document.fonts.check(`40px "${famName}"`, '龍') });
    } catch (e) { await log('compare-glyph-diag', true, { err: String(e) }); }
    // PNG giữ ký tự thiếu: xám + chữ ghi chú (ảnh không có hover)
    const pngMiss = await (window.__faQaComparePng ? window.__faQaComparePng() : null);
    await log('compare-png-missing-note', !!pngMiss && pngMiss.texts.some(x => /^Thiếu: /.test(x)), { notes: pngMiss?.texts.filter(x => /Thiếu/.test(x)) });
    // Esc của bộ gõ (isComposing/229) trong ô specimen không đóng màn Compare
    const ed = document.querySelector('.cmp-edit'); ed.focus();
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: true, bubbles: true, cancelable: true })); await settle(150); // kiểm PHỦ ĐỊNH (màn phải còn mở): cho handler Esc một nhịp để (nếu sai) đóng màn
    await log('compare-esc-ime-stays-open', !!document.querySelector('.cmp-tbl') && document.activeElement === ed, { open: !!document.querySelector('.cmp-tbl') });
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await wait(() => document.activeElement !== ed, 3000); await settle(100); // Esc thường trong ô: chỉ blur, màn vẫn mở (phủ định: thêm một nhịp)
    await log('compare-esc-in-field-blurs', document.activeElement !== ed && !!document.querySelector('.cmp-tbl'), {});
    setVal(document.querySelector('.cmp-edit'), prevSample ?? 'Chữ Việt đẹp — Ấn tượng'); await wait(() => document.querySelector('.cmp-edit')?.value === (prevSample ?? 'Chữ Việt đẹp — Ấn tượng'), 3000);
    // H7: hàng Vietnamese có TermTip "Stacked diacritics" + chữ "dấu chồng"; ký tự dấu chồng được đánh dấu
    const viHead = document.querySelector('[data-row="specimen.vi"]');
    await log('compare-vi-row', /Vietnamese/.test(viHead?.querySelector('b')?.textContent ?? '') && viHead?.querySelector('[data-term="vi_marks"]')?.textContent === 'Stacked diacritics' && /dấu chồng/.test(viHead?.textContent ?? '') && document.querySelectorAll('.cmp-vi [data-stacked="true"]').length >= 5, { head: viHead?.textContent, stacked: document.querySelectorAll('.cmp-vi [data-stacked="true"]').length });
    // H8a: Overlay là vùng chung, bật bằng nút; mắt trên tiêu đề cột chọn font; mốc đặc
    const ovBtn = btn('Overlay');
    ovBtn?.click(); await wait(() => document.querySelector('.cmp-ovl text'), 8000); await settle(300); // overlay vẽ xong trước khi lấy mẫu/chụp
    const styles1 = [...document.querySelectorAll('.cmp-ovl text')].map(x => x.getAttribute('data-style'));
    await snap('compare-v2-overlay');
    const eye1 = ariaBtn('Overlay ·', heads()[1]); eye1?.click(); await wait(() => [...document.querySelectorAll('.cmp-ovl text')].map(x => x.getAttribute('data-style')).join('|') !== styles1.join('|'), 5000);
    const styles2 = [...document.querySelectorAll('.cmp-ovl text')].map(x => x.getAttribute('data-style'));
    eye1?.click(); await wait(() => [...document.querySelectorAll('.cmp-ovl text')].map(x => x.getAttribute('data-style')).join('|') === styles1.join('|'), 5000);
    const pngOv = await (window.__faQaComparePng ? window.__faQaComparePng() : null);
    await log('compare-overlay-toggle', ovBtn?.getAttribute('aria-pressed') === 'true' && styles1.join() === 'solid,line' && styles2.join() === 'solid' && !document.querySelector('[data-row="specimen.overlay"]') && !!pngOv && pngOv.overlayLayers === 2 && pngOv.rows.includes('overlay'), { styles1, styles2, pngLayers: pngOv?.overlayLayers });
    // H8b: thanh đo theo min–max của các font đang xem: hai marker không dính nhau khi giá trị khác nhau
    const bars = [...document.querySelectorAll('.cmp-tbl .row')].filter(r => r.querySelectorAll('.cmp-pbar').length === 2).map(r => [...r.querySelectorAll('.cmp-pbar i')].map(i => parseFloat(i.style.width)));
    await log('compare-pbar-scale', bars.length > 0 && bars.some(b => Math.abs(b[0] - b[1]) > 5) && !document.querySelector('.cmp-pbar em'), { rows: bars.length, spreads: bars.slice(0, 6) });
    // Ảnh dark cho bảng v2 (overlay + pin + thanh tô từ 0)
    const themeV2 = document.documentElement.dataset.theme; document.documentElement.dataset.theme = "dark"; await settle(400); // đổi theme: chờ vẽ lại trước khi đo/chụp
    const fillGaps = [...document.querySelectorAll('.cmp-tbl .cmp-page')].map(pg => Math.round(pg.parentElement.getBoundingClientRect().bottom - pg.getBoundingClientRect().bottom));
    const noteBg = (document.querySelector('.cmp-tbl .fa-note') ? getComputedStyle(document.querySelector('.cmp-tbl .fa-note')).color : '').match(/\d+/g)?.map(Number) ?? [];
    await log('compare-dark-fill-and-note-grey', fillGaps.length > 0 && fillGaps.every(g => g <= 1) && noteBg.length >= 3 && Math.max(...noteBg.slice(0, 3)) - Math.min(...noteBg.slice(0, 3)) <= 20 && noteBg[0] >= 120, { fillGaps, noteBg });
    await snap('compare-v2-dark');
    if (themeV2) document.documentElement.dataset.theme = themeV2; else document.documentElement.removeAttribute("data-theme");
    const termC = await termCheck('.cmp-tbl .rh [data-term]');
    await log('compare-term-tooltips', termC.n >= 10 && termC.bad.length === 0 && termC.art >= 8, termC);
    // PNG: vẽ như nút Xuất nhưng không qua hộp thoại (móc QA); phải có overlay, đơn vị, nhãn không bị cắt.
    const rgbSum = el => { const m = (el ? getComputedStyle(el).backgroundColor : '').match(/\d+/g); return m ? m.slice(0, 3).reduce((a, b) => a + +b, 0) : -1; };
    const lightSpec = rgbSum(document.querySelector('.cmp-page'));
    const pngL = await (window.__faQaComparePng ? window.__faQaComparePng() : null);
    // Lưu ảnh PNG thật (mặt chữ thật) vào bảng settings (khoá ui.qapng.*, không trùng ui.qa.%); run.sh ghi ra tệp.
    const saveErrL = await savePng('light', pngL?.dataUrl);
    await log('compare-png-content', !!pngL && pngL.rows.includes('overlay') && pngL.rows.includes('vi') && pngL.texts.some(x => /\d,\d+ (em|°|tỷ lệ|×)/.test(x)) && !pngL.texts.some(x => x.includes('…')) && pngL.dark === false, { rows: pngL?.rows, units: pngL?.texts.filter(x => /\d,\d+ /.test(x)).slice(0, 4), ellipsis: pngL?.texts.filter(x => x.includes('…')), warn: pngL?.texts.filter(x => /Thiếu|Dấu/.test(x)) });
    // DARK: vùng specimen nền tối, đổi theme lúc đang mở là đổi ngay; PNG theo theme.
    const prevTheme = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = 'dark'; await settle(200); // đổi theme: chờ vẽ lại rồi đo nền specimen
    const darkSpec = rgbSum(document.querySelector('.cmp-page'));
    const darkInk = getComputedStyle(document.querySelector('.cmp-page')).color;
    const pngD = await (window.__faQaComparePng ? window.__faQaComparePng() : null);
    const saveErrD = await savePng('dark', pngD?.dataUrl);
    await log('compare-png-saved', saveErrL.length === 0 && saveErrD.length === 0, { light: saveErrL, dark: saveErrD });
    await snap('compare-dark');
    await log('compare-dark-specimen', lightSpec > 700 && darkSpec >= 0 && darkSpec < 60 && /^rgb\(25[0-9]/.test(darkInk) && !!pngD && pngD.dark === true && pngD.specimenBg.toLowerCase() === '#09090b', { lightSpec, darkSpec, darkInk, pngDark: pngD?.dark, bg: pngD?.specimenBg });
    // Sidebar dark: mục đang chọn phải đọc được (tương phản chữ/nền ≥ 4.5:1) và nền là màu đặc, không phải khối sáng.
    const lumOf = rgb => { const [r, g, bl] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
    const parseC = c => { const m = (c ?? '').match(/[\d.]+/g); return m ? m.map(Number) : null; };
    const navSel = document.querySelector('.fa-side .fa-nav[aria-current="true"]');
    const navBg = parseC(navSel && getComputedStyle(navSel).backgroundColor); const navFg = parseC(navSel && getComputedStyle(navSel).color);
    let navRatio = null;
    if (navBg && navFg) { const [l1, l2] = [lumOf(navBg), lumOf(navFg)].sort((p, q) => q - p); navRatio = (l1 + 0.05) / (l2 + 0.05); }
    const themeBtnF = document.querySelector('.fa-side [aria-label="Giao diện sáng/tối"]');
    const tb = getComputedStyle(themeBtnF ?? document.body); const tbBg = parseC(tb.backgroundColor); const tbFg = parseC(tb.color);
    const tbRatio = tbBg && tbFg ? (() => { const [l1, l2] = [lumOf(tbBg), lumOf(tbFg)].sort((p, q) => q - p); return (l1 + 0.05) / (l2 + 0.05); })() : null;
    await log('sidebar-selected-contrast-dark', !!navSel && navBg && navBg.length >= 3 && (navBg[3] === undefined || navBg[3] === 1) && navRatio >= 4.5 && lumOf(navBg) < 0.12 && tbRatio !== null && tbRatio >= 3, { navBg, navFg, navRatio, tbBg, tbFg, tbRatio });
    if (prevTheme) document.documentElement.dataset.theme = prevTheme; else document.documentElement.removeAttribute('data-theme');
    await dropTips('compare-close-keeps-selection');
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await wait(() => !document.querySelector('.cmp-tbl') && document.querySelector('[data-testid=selection-count]'), 25000);
    await log('compare-close-keeps-selection', !document.querySelector('.cmp-tbl') && /^2 đã chọn$/.test(document.querySelector('[data-testid=selection-count]')?.textContent ?? ''), { count: document.querySelector('[data-testid=selection-count]')?.textContent });

    // Pair these (2 font): màn Combo thật từ command pair_these; Esc về thư viện giữ vùng chọn
    const pairBtn = [...document.querySelectorAll('.fa-selpill[role=group] button')].find(x => x.getAttribute('aria-label') === 'Ghép cặp');
    pairBtn?.click();
    const prRoot = await wait(() => document.querySelector('.pr'), 20000);
    await wait(() => document.querySelector('[data-testid=pair-combo], [data-testid=zero-state], .pr-state[role=alert]'), 30000);
    await settle(500); await snap('pair-these-open');
    const comboN = document.querySelectorAll('[data-testid=pair-combo]').length;
    const prAlert = document.querySelector('.pr-state[role=alert]')?.textContent ?? null;
    const prLabels = document.querySelectorAll('[data-testid=pair-label]').length;
    const prCrashed = /Lỗi giao diện/.test(document.body.textContent ?? '');
    await log('pair-these-open', !!prRoot && !prAlert && !prCrashed && (comboN === 0 ? !!document.querySelector('[data-testid=zero-state]') : comboN <= 3 && prLabels >= comboN), { comboN, prLabels, prAlert, prCrashed, first: document.querySelector('[data-testid=pair-summary]')?.textContent });
    await dropTips('pair-these-close-keeps-selection');
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await wait(() => !document.querySelector('.pr') && document.querySelector('[data-testid=selection-count]'), 8000);
    await log('pair-these-close-keeps-selection', !document.querySelector('.pr') && /^2 đã chọn$/.test(document.querySelector('[data-testid=selection-count]')?.textContent ?? ''), { count: document.querySelector('[data-testid=selection-count]')?.textContent });

    // Menu ngữ cảnh trong vùng chọn → giữ vùng chọn, menu nhiều font
    const r0 = cs[0].getBoundingClientRect();
    cs[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r0.left + 60, clientY: r0.top + 60, button: 2 }));
    const menu = await wait(() => document.querySelector('[role=menu]'), 3000);
    await settle(100); await snap('context-menu');
    const labels = [...document.querySelectorAll('[role=menuitem]')].map(i => i.textContent);
    await log('context-menu-open', !!menu && labels.some(l => /^Thêm vào Font Set/.test(l)) && !!bar && document.querySelector('[data-testid=selection-count]')?.textContent === '2 đã chọn', { labels, header: menu?.textContent.slice(0, 30) });
    const addProj = [...document.querySelectorAll('[role=menuitem]')].find(i => /^Thêm vào Font Set/.test(i.textContent));
    addProj?.click();
    const newProj = await wait(() => [...document.querySelectorAll('[role=menuitem]')].find(i => i.textContent === 'Font Set mới…'), 3000);
    await settle(100); await snap('context-submenu');
    newProj?.click();
    const nameInput = await wait(() => document.querySelector('input[aria-label="Tên Font Set"]'), 3000);
    await settle(100); await snap('new-project-prompt');
    if (nameInput) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(nameInput, 'QA hai font');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      nameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    }
    let proj = null;
    for (let i = 0; i < 30 && !proj?.itemCount; i++) { await sleep(300); proj = (await inv('list_collections', {})).find(c => c.name === 'QA hai font'); }
    await settle(100); await snap('project-created');
    await log('new-project-has-two-fonts', !!proj && proj.itemCount === 2, { proj, toast: document.querySelector('.fa-toast')?.textContent, sidebar: [...document.querySelectorAll('[aria-label="Thanh bên"] button')].some(b => /QA hai font/.test(b.textContent)) });
    // Esc bỏ chọn: chờ menu/hộp nhập/tooltip đã đóng (điều kiện thật, không đoán thời gian), rồi gửi Esc tới phần tử đang focus như bàn phím thật.
    const overlays = () => document.querySelector('[role=menu], [role=dialog], [role=alertdialog], [role=tooltip]');
    const idle = await wait(() => !overlays() && document.querySelector('[data-testid=selection-count]'), 10000);
    await dropTips('escape-clears');
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const cleared = await wait(() => !document.querySelector('[data-testid=selection-count]') && cells().every(c => c.getAttribute('aria-selected') !== 'true'), 8000);
    await log('escape-clears', !!idle && !!cleared, { idleBeforeEsc: !!idle, left: cells().filter(c => c.getAttribute('aria-selected') === 'true').length, overlay: overlays()?.outerHTML.slice(0, 160) ?? null, active: document.activeElement && (document.activeElement.tagName + '.' + String(document.activeElement.className).slice(0, 40)), bar: document.querySelector('[data-testid=selection-count]')?.textContent ?? null });
    // Chuột phải thẻ chưa chọn (1 font) + tiêu đề panel bằng font của thẻ + dark
    const c3 = cells()[3]; const r3 = c3.getBoundingClientRect();
    c3.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r3.left + 50, clientY: r3.top + 50, button: 2 }));
    await wait(() => document.querySelector('[role=menu]'), 3000);
    await wait(() => document.querySelectorAll('[role=menuitem]').length > 0 && document.querySelector('[aria-label="Chi tiết font"] h2'), 5000);
    const single = [...document.querySelectorAll('[role=menuitem]')].map(i => i.textContent);
    const h2 = document.querySelector('[aria-label="Chi tiết font"] h2');
    await wait(() => h2 && h2.dataset.ownFont, 8000);
    await snap('context-menu-single');
    await log('context-menu-single', single.includes('Mở chi tiết') && single.includes('Tìm tương tự') && cells().filter(c => c.getAttribute('aria-selected') === 'true').length === 1, { single, panelTitleOwnFont: h2?.dataset.ownFont ?? null, panelTitleFamily: h2 && getComputedStyle(h2).fontFamily.slice(0, 40) });
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await wait(() => !document.querySelector('[role=menu]'), 5000);
    document.documentElement.dataset.theme = 'dark';
    await settle(150); // đổi theme: chờ vẽ lại trước khi mở menu để chụp
    c3.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r3.left + 50, clientY: r3.top + 50, button: 2 }));
    await wait(() => document.querySelector('[role=menu]'), 3000);
    await settle(100); await snap('context-menu-dark');
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const gear2 = document.querySelector('button[aria-label="Cài đặt"]'); hover(gear2); await wait(tip, 3000); await settle(100); await snap('tooltip-dark'); unhover(gear2);
    document.documentElement.dataset.theme = 'light';
    await log('dark-snapshots', true, '');
    // Nút sáng/tối ở sidebar phải đổi cả appearance cửa sổ native (lớp kính vibrancy của sidebar)
    const themeBtn = document.querySelector('button[aria-label="Giao diện sáng/tối"]');
    const nativeTheme = () => inv('plugin:window|theme', { label: 'main' }).catch(e => 'err:' + e);
    const themeBefore = await nativeTheme();
    const cssBefore = document.documentElement.dataset.theme;
    const nativeFollows = async () => { let nt = await nativeTheme(); for (let k = 0; k < 20 && nt !== document.documentElement.dataset.theme; k++) { await sleep(250); nt = await nativeTheme(); } return nt; }; // theme native đổi bất đồng bộ: chờ tới khi khớp CSS
    themeBtn?.click(); await wait(() => document.documentElement.dataset.theme !== cssBefore, 8000);
    const css1 = document.documentElement.dataset.theme, native1 = await nativeFollows();
    themeBtn?.click(); await wait(() => document.documentElement.dataset.theme !== css1, 8000);
    const css2 = document.documentElement.dataset.theme, native2 = await nativeFollows();
    await log('native-theme-follows', css1 === native1 && css2 === native2, { themeBefore, css1, native1, css2, native2 });
    // Phân loại: chip ở đầu panel + lọc theo class bằng facet thật
    const cchip = await wait(() => document.querySelector('[data-testid=class-chip]'), 10000);
    await settle(150); await snap('class-chip');
    const chipText = (cchip?.textContent ?? '').trim();
    const countNow = () => Number((document.querySelector('[data-testid=view-count]')?.textContent ?? '').replace(/\D/g, ''));
    // Tổng ban đầu: đợi tới khi > 0 và đứng yên qua hai lần đọc (thư viện còn đang tải thì số chưa ổn định).
    let total0 = 0; for (let i = 0, prev = -1; i < 40; i++) { total0 = countNow(); if (total0 > 0 && total0 === prev) break; prev = total0; await sleep(300); }
    const grp = await addFilter('class'); // theo data-section, không theo chữ (QA chạy cả tiếng Anh)
    await wait(() => grp?.querySelectorAll('[data-testid^="class-facet-"]').length > 0, 30000); // facet tải sau debounce; máy chậm có thể lâu hơn 15 giây
    const boxes = [...(grp?.querySelectorAll('[data-testid^="class-facet-"]') ?? [])]; // chỉ hàng class (bỏ công tắc hybrid/confident và subclass)
    const label0 = boxes[0]?.closest('label')?.textContent ?? '';
    boxes[0]?.click();
    const chips = await wait(() => (chipOf('class')?.dataset.set === 'true' ? chipOf('class') : null), 8000);
    const facetCount = Number((boxes[0]?.closest('label')?.querySelector('.fa-count')?.textContent ?? '').replace(/\D/g, ''));
    await wait(() => countNow() === facetCount, 10000);
    await settle(300); await snap('class-filter');
    const total1 = countNow();
    await log('class-chip-and-filter', !!cchip && chipText.length > 0 && boxes.length > 0 && !!chips && total1 > 0 && total1 === facetCount && (boxes.length < 2 || total1 < total0), { facetCount, chipText, facets: boxes.length, label0, total0, total1, chips: chips?.textContent });
    await closePop();
    const sIn = document.querySelector('.fa-search input'); sIn?.focus();
    sIn?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', metaKey: true, bubbles: true, cancelable: true }));
    await wait(noFilters, 5000);
    await wait(() => countNow() === total0, 8000); // số đếm làm mới bất đồng bộ sau khi bỏ nhóm lọc
    await log('class-filter-removed', countNow() === total0, { total0, now: countNow() });
    // Trùng lặp: mục sidebar khớp duplicate_summary thật; trang mới: thẻ hai bản cạnh nhau cùng dòng mẫu, câu thường, Giải quyết (Ẩn, không đụng tệp) → Đã giải quyết → Hoàn tác
    const dq = { text: null, vi: null, license: [], variable: null, italic: null, sourceIds: [], favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 100, axisFilters: [], rawAxisRanges: [], hard: [], faceKeys: null, classes: [], subclasses: [], traits: [] };
    const waitA = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(200); } return null; };
    const dsum = await inv('duplicate_summary', { q: dq });
    const dupBtn = () => [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(x => /Trùng lặp/.test(x.textContent));
    await wait(() => (dsum.total > 0) === !!dupBtn(), 8000);
    await log('duplicates-sidebar-item', (dsum.total > 0) === !!dupBtn() && (dsum.total === 0 || Number((dupBtn().textContent.match(/(\d+)\s*$/) || [])[1]) === dsum.total), { dsum, item: dupBtn()?.textContent ?? null });
    if (dsum.total > 0) {
      dupBtn().click();
      await wait(() => document.querySelector('.dup [data-testid=dup-group]'), 20000);
      await settle(400); await snap('duplicates-view');
      try { // thanh kính nổi của Trùng lặp: nội dung bắt đầu dưới thanh, thanh không đè nhóm đầu
        const dh = document.querySelector('.dup > .dup-h'); const db = document.querySelector('.dup .dup-body'); const g0 = document.querySelector('.dup [data-testid=dup-group]');
        const hb = dh?.getBoundingClientRect(); const gb = g0?.getBoundingClientRect(); const bs = dh && getComputedStyle(dh);
        await log('duplicates-glass-bar', !!hb && !!gb && getComputedStyle(dh).position === 'absolute' && gb.top >= hb.bottom - 1 && bs.borderBottomColor === 'rgba(0, 0, 0, 0)', { hdr: hb && [Math.round(hb.top), Math.round(hb.bottom)], group: gb && Math.round(gb.top), border: bs?.borderBottomColor, pad: db && getComputedStyle(db).paddingTop });
      } catch (e) { await log('khối-lỗi: duplicates-glass-bar', false, String(e && e.stack || e).slice(0, 300)); }
      const dplan = await inv('resolve_preview', { scope: { type: 'all' }, q: dq });
      const cards = [...document.querySelectorAll('[data-testid=dup-group]')];
      const dbtn = [...document.querySelectorAll('.dup button')].map(x => x.textContent.trim());
      const risky = dbtn.filter(x => /xoá|xóa|delete|di chuyển|move|gộp/i.test(x));
      const sides = cards.map(c => [...c.querySelectorAll('[data-testid=dup-spec]')].map(x => x.textContent));
      const sameSample = sides.every(x => x.length >= 2 && x.every(y => y === x[0] && /Việt Nam/.test(y)));
      const rawCodes = /same_content_tidiest|preferred_source|preferred_format|newer_version|newest_unknown|collection_file|may_reflow|chosen_by_user/.test(document.querySelector('.dup')?.textContent ?? '');
      const summary = document.querySelector('[data-testid=dup-summary]')?.textContent ?? '';
      const detailHidden = !document.querySelector('.dup [data-testid=dup-detail]');
      cards[0]?.querySelector('button[aria-expanded]')?.click();
      const detailShown = await wait(() => cards[0]?.querySelector('[data-testid=dup-detail]'), 3000);
      const openBtn = [...cards[0].querySelectorAll('button')].find(x => x.textContent.trim() === 'Mở chi tiết');
      openBtn?.click();
      const panel = await wait(() => document.querySelector('aside.fa-panel h2'), 15000);
      await log('duplicates-view', cards.length === dplan.items.length && cards.length === dsum.total && sameSample && !rawCodes && risky.length === 0 && detailHidden && !!detailShown && !!panel && summary.includes(`${dsum.total} nhóm`) && !/Lỗi giao diện/.test(document.body.textContent ?? ''), { cards: cards.length, plan: dplan.items.length, total: dsum.total, sides, sameSample, rawCodes, risky, detailHidden, shown: !!detailShown, panel: panel?.textContent, summary });
      // Giải quyết nhóm đầu bằng Ẩn (mặc định): không đụng tệp, nhóm biến mất, "Đã giải quyết" có dòng, Hoàn tác đưa nhóm về.
      const rev0 = await inv('resolve_list', { includeUndone: false });
      const firstCard = () => document.querySelector('.dup [data-testid=dup-group]');
      [...firstCard().querySelectorAll('button')].find(x => x.textContent.trim() === 'Giải quyết')?.click();
      const dlg = await wait(() => document.querySelector('[role=dialog] [data-testid=pv-summary]'), 10000);
      await settle(300); await snap('duplicates-preview');
      const hideDefault = document.querySelector('[role=dialog] input[name=dup-act]')?.checked === true;
      document.querySelector('[data-testid=pv-confirm]')?.click();
      const gone = await waitA(async () => (await inv('duplicate_summary', { q: dq })).total === dsum.total - 1, 15000);
      await wait(() => !document.querySelector('[role=dialog]'), 8000);
      const rev1 = await inv('resolve_list', { includeUndone: false });
      await log('duplicates-resolve-hide', !!dlg && hideDefault && !!gone && rev1.length === rev0.length + 1 && rev1[0].action === 'hide', { hideDefault, before: rev0.length, after: rev1.length, action: rev1[0]?.action });
      [...document.querySelectorAll('.dup [role=tab]')].find(x => /Đã giải quyết/.test(x.textContent))?.click();
      const row = await wait(() => document.querySelector('[data-testid=dup-res-row]'), 10000);
      await settle(300); await snap('duplicates-resolved');
      [...(row?.querySelectorAll('button') ?? [])].find(x => x.textContent.trim() === 'Hoàn tác')?.click();
      const back = await waitA(async () => (await inv('duplicate_summary', { q: dq })).total === dsum.total, 15000);
      await log('duplicates-undo', !!row && !!back && (await inv('resolve_list', { includeUndone: false })).length === rev0.length, { restored: !!back });
      [...document.querySelectorAll('.dup [role=tab]')].find(x => /Cần xử lý/.test(x.textContent))?.click();
    } else {
      await log('duplicates-view', true, 'không có nhóm trùng trong fixture QA: mục sidebar ẩn đúng');
    }
    // Thứ tự ưu tiên nguồn (Cài đặt → Thư viện): hàng khớp source_priority; nút ↓ đổi thứ tự thật rồi ↑ trả lại
    try {
      const srcsAll = await inv('list_sources', {});
      const srcsNow = srcsAll.filter(s => s.kind !== 'library'); // Library không tham gia xếp ưu tiên
      const libIds = new Set(srcsAll.filter(s => s.kind === 'library').map(s => s.id));
      const prioNow = async () => (await inv('source_priority', {})).filter(i => !libIds.has(i));
      if (srcsNow.length >= 2) {
        document.querySelector('button[aria-label="Cài đặt"]')?.click();
        await wait(() => document.querySelector('[data-testid=settings]'));
        [...document.querySelectorAll('.fa-set-nav button')].find(b => /Thư viện/.test(b.textContent))?.click();
        const box = await wait(() => document.querySelector('[data-testid=source-priority]'), 8000);
        const order0 = await prioNow();
        const rowsN = () => [...document.querySelectorAll('[data-testid=prio-row] strong')].map(x => x.textContent);
        const nameOf = id => srcsNow.find(s => s.id === id)?.name;
        const match0 = JSON.stringify(rowsN()) === JSON.stringify(order0.map(nameOf));
        await settle(200); await snap('source-priority');
        document.querySelector('[data-testid=prio-row] .mv button:nth-child(2)')?.click();
        const moved = await waitA(async () => { const o = await prioNow(); return o[0] === order0[1] && o[1] === order0[0]; }, 8000);
        document.querySelector('[data-testid=prio-row]:nth-child(2) .mv button:nth-child(1)')?.click();
        const restored = await waitA(async () => JSON.stringify(await prioNow()) === JSON.stringify(order0), 8000);
        await log('source-priority', !!box && match0 && !!moved && !!restored, { rows: rowsN(), order0, match0, moved: !!moved, restored: !!restored });
        [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => b.textContent.includes('Tất cả'))?.click();
        await wait(() => !document.querySelector('[data-testid=settings]') && cells().length > 0, 10000);
      } else {
        await log('source-priority', true, 'ít hơn 2 nguồn trong fixture QA: khối thứ tự ưu tiên ẩn đúng');
      }
    } catch (e) { await log('khối-lỗi: Thứ tự ưu tiên nguồn Cài đặt  Thư vi', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    // Gộp theo family trong Danh sách (R3): ⌥G bật → tiêu đề nhóm khớp family_groups, số hàng khớp, ←/→ thu gọn/mở, ⌥G tắt lại
    try {
      [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => b.textContent.includes('Tất cả'))?.click();
      await wait(() => cells().length > 0, 10000);
      document.querySelector('button[aria-label="Danh sách"]')?.click(); // tiêu đề nhóm là của Danh sách; Lưới gộp = thẻ family
      await wait(() => cells()[0]?.dataset.layout === 'list', 8000);
      document.activeElement?.blur?.();
      const gq = { ...dq, groupByFamily: true, limit: 100 };
      const fg = await inv('family_groups', { q: gq });
      const totalQ = (await inv('query_faces', { q: { ...dq, limit: 1 } })).total;
      const sumCount = fg.reduce((a, g) => a + g.count, 0);
      const altG = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', altKey: true, bubbles: true, cancelable: true }));
      altG();
      const head0 = await waitA(() => document.querySelector('[data-testid=group-head]'), 15000);
      await settle(500); await snap('family-groups');
      const grid = document.querySelector('[role=grid]');
      const colsN = Number(grid?.getAttribute('aria-colcount')) || 1;
      const expectRows = fg.length + fg.reduce((a, g) => a + Math.ceil(g.count / colsN), 0);
      const rowsNow = Number(grid?.getAttribute('aria-rowcount'));
      const label0 = document.querySelector('[data-testid=group-count]')?.textContent ?? '';
      const g0 = fg[0];
      const wantLabel = g0 && g0.matchCount < g0.styleTotal ? `${g0.matchCount}/${g0.styleTotal} kiểu` : `${g0?.styleTotal} kiểu`;
      const topOf = el => el?.getBoundingClientRect().top;
      const headsNow = () => [...document.querySelectorAll('[data-testid=group-head]')];
      const gap0 = headsNow().length >= 2 ? topOf(headsNow()[1]) - topOf(headsNow()[0]) : null;
      headsNow()[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
      await waitA(() => headsNow()[0]?.getAttribute('aria-expanded') === 'false', 5000);
      await waitA(() => { const h = headsNow(); return h.length < 2 || Math.abs(topOf(h[1]) - topOf(h[0]) - 32) <= 1; }, 5000); // layout thu gọn xong khi khoảng cách hàng = 32
      const gap1 = headsNow().length >= 2 ? topOf(headsNow()[1]) - topOf(headsNow()[0]) : null;
      const collapsedOk = headsNow()[0]?.getAttribute('aria-expanded') === 'false' && (gap0 === null || gap1 === null || (gap1 < gap0 && Math.abs(gap1 - 32) <= 1));
      headsNow()[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const reopened = await waitA(() => headsNow()[0]?.getAttribute('aria-expanded') === 'true', 5000);
      altG();
      const off = await waitA(() => !document.querySelector('[data-testid=group-head]') && !document.querySelector('[role=grid]')?.dataset.grouped, 8000);
      document.querySelector('button[aria-label="Lưới"]')?.click(); await wait(() => cells()[0]?.dataset.layout === 'grid', 8000);
      await log('family-groups', !!head0 && sumCount === totalQ && fg.length > 0 && rowsNow === expectRows && label0 === wantLabel && collapsedOk && !!reopened && !!off, { groups: fg.length, sumCount, totalQ, colsN, expectRows, rowsNow, label0, wantLabel, gap0, gap1, collapsedOk, reopened: !!reopened, off: !!off });
    } catch (e) { await log('khối-lỗi: Nhóm theo Family R3 G bật  tiêu đề n', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    // Lưới gộp theo family trên app thật: thẻ phải vẽ được chữ mẫu, không rơi về "không xem trước được".
    try {
      [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => b.textContent.includes('Tất cả'))?.click();
      const altG = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', altKey: true, bubbles: true, cancelable: true }));
      document.activeElement?.blur?.();
      altG();
      const previews = () => [...document.querySelectorAll('[data-testid=family-preview]')];
      const failed = () => document.querySelectorAll('[data-testid=family-error]').length;
      await wait(() => previews().length > 0 && previews().every(p => p.dataset.loaded || p.querySelector('[data-testid=family-error]')), 20000);
      await settle(500); await snap('family-cards');
      // Ảnh chủ dự án: cửa sổ 1400, cả hai theme; xong trả lại cỡ và theme cũ.
      const win = async r => { try { return await inv('glass_probe', { resize: r }); } catch (e) { return {}; } };
      const size = (await win(null)).contentBounds, root = document.documentElement, was = root.dataset.theme;
      if (size) { await win([1400, 900]); for (let k = 0; k < 24 && Math.abs(window.innerWidth - 1400) > 2; k++) await sleep(250); }
      document.querySelectorAll('.fa-toast > button:last-child').forEach(b => b.click()); // ảnh không dính thông báo của bước trước
      for (const th of ['dark', 'light']) { root.dataset.theme = th; await settle(800); await snap('family-cards-1400-' + th); }
      if (was === undefined) delete root.dataset.theme; else root.dataset.theme = was;
      if (size) { await win([size[0], size[1]]); for (let k = 0; k < 24 && Math.abs(window.innerWidth - size[0]) > 2; k++) await sleep(250); }
      const total = previews().length, loaded = previews().filter(p => p.dataset.loaded).length;
      await log('family-cards-preview', total > 0 && loaded === total && failed() === 0, { total, loaded, failed: failed() });
      // Thẻ hai dòng + lớp xếp chồng, ở 1344 và 1000, Gọn và Thoáng: tên một dòng riêng, info dòng dưới, chip tag ở hàng riêng dưới chữ mẫu (góc dưới trái), chip không bị bóp, lớp của cột cuối / hàng cuối không bị cắt.
      const density = async d => { document.querySelector('[data-testid=view-open]')?.click(); (await wait(() => document.querySelector('[data-testid=view-density-' + d + ']'), 5000))?.click(); document.querySelector('[data-testid=view-open]')?.click(); await settle(600); };
      const cardsNow = () => [...document.querySelectorAll('.fa-fam')];
      const cardFacts = () => {
        const cs = cardsNow(), grid = document.querySelector('[data-testid=family-grid]'), g = grid?.getBoundingClientRect();
        const names = cs.map(c => c.querySelector('.fa-fam-name b'));
        return { n: cs.length, cut: names.filter(b => b.scrollWidth > b.clientWidth + 1).length,
          twoLines: cs.every(c => c.querySelector('.fa-fam-info').getBoundingClientRect().top >= c.querySelector('.fa-fam-name').getBoundingClientRect().bottom - 1 && c.querySelector('.fa-fam-preview').getBoundingClientRect().top >= c.querySelector('.fa-fam-info').getBoundingClientRect().bottom - 1),
          tagsBelow: cs.every(c => { const f = c.querySelector('.fa-fam-foot'); return !!f && !c.querySelector('.fa-fam-info .fa-fam-tags') && f.getBoundingClientRect().top >= c.querySelector('.fa-fam-preview').getBoundingClientRect().bottom - 1; }), squashed: cs.flatMap(c => [...c.querySelectorAll('.fa-fam-foot .fa-fam-tag')]).filter(t => t.clientWidth < 94 && t.scrollWidth > t.clientWidth + 1).length,
          stacks: cs.map(c => c.dataset.stack ?? '0').join(''), rightClear: g ? Math.round((g.left + grid.clientWidth - Math.max(...cs.map(c => c.getBoundingClientRect().right))) * 10) / 10 : null,
          height: Math.round(cs[0]?.getBoundingClientRect().height ?? 0) };
      };
      // Họ 3 kiểu (thư mục I) chỉ có mặt trong bước này, gỡ ngay sau để số đếm của các bước khác không đổi.
      const stackId = (await inv('add_source', { path: '__QA_DIR__/I' })).id;
      await wait(() => document.querySelector('.fa-fam[data-stack="2"]'), 20000);
      for (const w of [1344, 1000]) {
        await win([w, 756]); for (let k = 0; k < 24 && Math.abs(window.innerWidth - w) > 2; k++) await sleep(250);
        for (const d of ['compact', 'comfortable']) {
          await density(d);
          await wait(() => previews().every(p => p.dataset.loaded || p.querySelector('[data-testid=family-error]')), 10000);
          const facts = cardFacts();
          for (const th of ['light', 'dark']) { root.dataset.theme = th; await settle(500); await snap('card-family-' + w + '-' + d + '-' + th); }
          const grid = document.querySelector('[data-testid=family-grid]'); grid.scrollTop = grid.scrollHeight; await settle(500);
          const bottomClear = Math.round(grid.getBoundingClientRect().bottom - Math.max(...cardsNow().map(c => c.getBoundingClientRect().bottom))); grid.scrollTop = 0; await settle(300);
          await log('card-layout-family-' + w + '-' + d, facts.n > 0 && facts.twoLines && facts.tagsBelow && facts.squashed === 0 && facts.rightClear >= 6 && bottomClear >= 6 && facts.stacks.includes('1') && facts.stacks.includes('2'), { ...facts, bottomClear });
        }
      }
      await inv('remove_source', { sourceId: stackId });
      await wait(() => !document.querySelector('.fa-fam[data-stack="2"]'), 20000);
      await density('compact');
      if (was === undefined) delete root.dataset.theme; else root.dataset.theme = was;
      if (size) { await win([size[0], size[1]]); for (let k = 0; k < 24 && Math.abs(window.innerWidth - size[0]) > 2; k++) await sleep(250); }
      // Yêu thích: bấm vào đúng phần tử NẰM TRÊN CÙNG tại tâm nút (nút bị lớp khác che thì bước này đỏ), số ở thanh bên đổi theo.
      const favNav = () => document.querySelector('[data-nav-id=star]');
      const favN = () => Number((favNav()?.textContent ?? '').replace(/\D/g, '')) || 0;
      const favTotal = async () => (await inv('query_faces', { q: { text: null, vi: null, license: [], variable: null, italic: null, sourceIds: [], favoritesOnly: true, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 1 } })).total;
      const pressStar = star => { const r = star.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); const hit = !!at && (at === star || star.contains(at)); at?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); return { hit, w: Math.round(r.width), h: Math.round(r.height), top: hit ? 'star' : String(at?.getAttribute('class')) }; };
      {
        const star = () => document.querySelector('[data-testid=family-favorite]');
        const before = favN(), dbBefore = await favTotal();
        const t0 = performance.now(), on = pressStar(star()); await sleep(30); const pressed = star()?.getAttribute('aria-pressed');
        const counted = !!(await wait(() => favN() > before, 8000)), countMs = Math.round(performance.now() - t0), stayed = !!document.querySelector('[data-testid=family-grid]');
        // Số ở thanh bên cộng trước khi ghi xong (starDelta): chờ DB có hạn, vẫn đòi DB phải tăng.
        let dbOn = await favTotal(); for (let i = 0; i < 32 && dbOn <= dbBefore; i++) { await sleep(250); dbOn = await favTotal(); }
        // Nạp lại từ DB (lưới dựng lại ở mục Yêu thích rồi về Tất cả): dấu sao còn nguyên.
        favNav()?.click();
        const kept = !!(await wait(() => star()?.getAttribute('aria-pressed') === 'true', 10000));
        document.querySelector('[data-nav-id=all]')?.click(); await wait(() => document.querySelector('[data-testid=family-grid]') && star()?.getAttribute('aria-pressed') === 'true', 10000);
        await settle(500);
        const off = pressStar(star());
        const back = !!(await wait(() => favN() === before && star()?.getAttribute('aria-pressed') === 'false', 8000));
        await log('favorite-family', on.hit && off.hit && on.w >= 24 && on.h >= 24 && pressed === 'true' && counted && dbOn > dbBefore && stayed && kept && back, { on, off, pressed, counted, countMs, kept, before, after: favN(), dbBefore, dbOn, stayed, back });
      }
      // Chọn thẻ family: 1 lần = chọn + Side Peek (không đi vào); "Xem family"/bấm đúp mới đi vào. Rồi ⌘/⇧/⌘A/Esc và hành động nhóm.
      {
        const fams = () => [...document.querySelectorAll('[data-testid=family-grid] .fa-fam')];
        const chosen = () => document.querySelectorAll('[data-testid=family-slot][data-selected]').length;
        const hit = (el, mods = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...mods }));
        const key = (k, mods = {}, on = document) => on.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods }));
        const peekText = () => document.querySelector('[data-testid=peek-count]')?.textContent ?? '';
        const back = async () => { document.querySelector('.fa-family-chip')?.click(); await wait(() => fams().length > 1, 10000); await settle(500); };
        document.activeElement?.blur?.();
        const multiStyle = () => fams().find(c => c.dataset.stack) ?? fams()[0];
        const name = multiStyle().getAttribute('aria-label');
        hit(multiStyle()); const view = await wait(() => document.querySelector('[data-testid=peek-view-family]'), 8000);
        const title = (await wait(() => document.querySelector('aside.fa-panel .fa-p-name')?.textContent, 8000)) || '';
        const one = chosen(), stayed = !!document.querySelector('[data-testid=family-grid]');
        await snap('select-family-peek');
        view?.click(); const entered = !!(await wait(() => !document.querySelector('[data-testid=family-grid]') && cells().length > 0, 10000));
        await back();
        multiStyle().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
        const dbl = !!(await wait(() => !document.querySelector('[data-testid=family-grid]'), 10000));
        await back();
        await log('select-family-peek', one === 1 && stayed && !!view && title.startsWith(name) && entered && dbl, { name, title, one, stayed, view: !!view, entered, dbl });

        hit(fams()[0]); await settle(200); hit(fams()[1], { metaKey: true }); await settle(300);
        const two = chosen(), twoText = peekText();
        hit(fams()[1], { metaKey: true }); await settle(300); const toggled = chosen();
        await log('multiselect-cmd', two === 2 && twoText.startsWith('2') && toggled === 1, { two, twoText, toggled });
        hit(fams()[0]); await settle(200); hit(fams()[2], { shiftKey: true }); await settle(300); const range = chosen();
        key('a', { metaKey: true }); await settle(600); const all = chosen(), allText = peekText();
        await dropTips('multiselect-shift'); key('Escape'); await settle(300); const none = chosen();
        hit(fams()[0]); await settle(200); fams()[0].focus(); key('ArrowRight', {}, fams()[0]); await settle(300);
        const moved = fams()[1]?.closest('[data-testid=family-slot]')?.dataset.selected === 'true' && chosen() === 1;
        key('ArrowRight', { shiftKey: true }, fams()[1]); await settle(300); const grown = chosen();
        await log('multiselect-shift', range === 3 && all >= 3 && none === 0 && moved && grown === 2, { range, all, allText, none, moved, grown });

        key('Escape'); await settle(200); hit(fams()[0]); await settle(200); hit(fams()[1], { metaKey: true });
        const peek = await wait(() => document.querySelector('[data-testid=selection-peek]'), 5000);
        const bar = !!document.querySelector('[data-testid=family-selbar]');
        const act = id => document.querySelector('[data-testid=selection-peek] [data-testid=group-' + id + ']');
        const offered = ['activate', 'fav', 'project', 'compare', 'pair-these', 'tag'].filter(id => !!act(id));
        await snap('multiselect-peek');
        const favBefore = await favTotal();
        act('fav')?.click(); const favOn = !!(await wait(() => favNav() && chosen() === 2 && fams().slice(0, 2).every(c => c.querySelector('[data-testid=family-favorite]')?.getAttribute('aria-pressed') === 'true'), 8000));
        await settle(800); const favAfter = await favTotal();
        act('fav')?.click(); const favOff = !!(await wait(() => fams().slice(0, 2).every(c => c.querySelector('[data-testid=family-favorite]')?.getAttribute('aria-pressed') === 'false'), 8000));
        const pj = act('project'); const pjInfo = pj && { dis: pj.disabled, aria: pj.getAttribute('aria-disabled'), txt: pj.textContent.trim().slice(0, 30) }; pj?.click(); const menu = await wait(() => document.querySelector('[role=menu]'), 8000); const roles = [...document.querySelectorAll('[role=menu],[role=dialog],[role=listbox],.fa-toast')].map(e => e.getAttribute('role') + ':' + e.textContent.slice(0, 60));
        if (menu) key('Escape', {}, menu); await settle(300);
        await dropTips('multiselect-actions'); key('Escape'); const cleared = !!(await wait(() => chosen() === 0 && !document.querySelector('[data-testid=selection-peek]'), 5000));
        await log('multiselect-actions', !!peek && bar && offered.length === 6 && favOn && favAfter > favBefore && favOff && !!menu && cleared, { bar, offered, favOn, favBefore, favAfter, favOff, menu: !!menu, cleared, pjInfo, roles });
      }
      altG(); await wait(() => !document.querySelector('[data-testid=family-grid]') && cells().length > 0, 10000);
      await settle(800);
      {
        const star = () => cells()[0]?.querySelector('.fa-star');
        const before = favN(), selected = cells()[0]?.getAttribute('aria-selected');
        const t0 = performance.now(), on = pressStar(star()); await sleep(30); const pressed = star()?.getAttribute('aria-pressed');
        const counted = !!(await wait(() => favN() === before + 1, 8000)), countMs = Math.round(performance.now() - t0), untouched = cells()[0]?.getAttribute('aria-selected') === selected;
        await log('favorite-face', on.hit && on.w >= 24 && on.h >= 24 && pressed === 'true' && counted && untouched && (await favTotal()) === before + 1, { on, pressed, counted, countMs, before, after: favN(), untouched });
        // Mục Yêu thích: đúng thẻ vừa đánh dấu; bỏ sao ngay trong mục thì thẻ, tiêu đề và số ở thanh bên cùng giảm.
        const title = () => Number((document.querySelector('[data-testid=view-count]')?.textContent ?? '').replace(/\D/g, ''));
        favNav()?.click();
        const opened = !!(await wait(() => cells().length === before + 1 && title() === before + 1 && cells().every(c => c.querySelector('.fa-star')?.getAttribute('aria-pressed') === 'true'), 8000)); // mục này đọc mới từ DB
        await settle(300);
        const off = pressStar(star());
        const dropped = !!(await wait(() => favN() === before && title() === before && cells().length === before, 8000));
        await log('favorite-sidebar-count', opened && off.hit && dropped, { opened, off, dropped, nav: favN(), title: title(), cells: cells().length, before });
        document.querySelector('[data-nav-id=all]')?.click(); await wait(() => cells().length > 0, 8000);
      }
      for (const th of ['light', 'dark']) { root.dataset.theme = th; await settle(500); await snap('card-face-' + th); }
      if (was === undefined) delete root.dataset.theme; else root.dataset.theme = was;
    } catch (e) { await log('khối-lỗi: Lưới Theo họ xem trước', false, String(e && e.stack || e).slice(0, 400)); }
    // Gỡ nguồn: menu chuột phải → hộp xem trước có số liệu khớp remove_source_preview; Huỷ không gỡ gì
    try {
      const srcs2 = await inv('list_sources', {});
      const target = srcs2.find(x => x.available && x.kind !== 'library') ?? srcs2.find(x => x.kind !== 'library'); // hàng Library không gỡ được
      // đúng mục nguồn: theo title (đường dẫn) hoặc tên đứng đầu rồi tới số đếm — KHÔNG dùng includes (tên nguồn có thể chỉ một chữ cái)
      // Chỉ các hàng Thư mục theo dõi: bỏ Google Fonts / Adobe Fonts (nhóm Nguồn trực tuyến, data-nav-id) — tên nguồn một chữ cái như "A" khớp nhầm "Adobe Fonts".
      const srcBtns = [...document.querySelectorAll('[aria-label="Thanh bên"] button')].filter(b => !['gf', 'adobe'].includes(b.dataset.navId ?? ''));
      const item = target && (srcBtns.find(b => target.path && b.getAttribute('title') === target.path) ?? srcBtns.find(b => b.textContent.startsWith(target.name) && /^\d*$/.test(b.textContent.slice(target.name.length).replace(/\D.*$/, ''))));
      if (item) {
        const prev = await inv('remove_source_preview', { sourceId: target.id });
        const r = item.getBoundingClientRect();
        item.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 5 }));
        const mi = await waitA(() => [...document.querySelectorAll('[role=menuitem]')].find(x => /Gỡ nguồn/.test(x.textContent)), 5000);
        mi?.click();
        const facts = await waitA(() => document.querySelector('[data-testid=rmsrc-facts]'), 8000);
        await settle(300); await snap('remove-source-preview');
        const locText = facts?.querySelector('[data-fact=locations]')?.textContent ?? '';
        const locOk = locText.includes(`${prev.removedLocations} vị trí`);
        const noDelete = /không xoá file font nào/.test(document.querySelector('[data-testid=rmsrc]')?.textContent ?? '');
        document.querySelector('[data-testid=rmsrc-cancel]')?.click();
        document.querySelector('[role=menu]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // không để menu mở chặn ⌘A của bước sau
        const closed = await waitA(() => !document.querySelector('[data-testid=rmsrc]'), 5000);
        const after = await inv('list_sources', {});
        await log('remove-source-preview', !!facts && locOk && noDelete && !!closed && after.length === srcs2.length && after.some(x => x.id === target.id), { target: target.name, prev, locText, locOk, noDelete, closed: !!closed, before: srcs2.length, after: after.length });
      } else {
        await log('remove-source-preview', true, 'không có nguồn trong fixture QA');
      }
    } catch (e) { await log('khối-lỗi: Gỡ nguồn menu chuột phải  hộp xem tr', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    // XUNG ĐỘT KÍCH HOẠT (2c-A) + TAG NỔI (2c-B). Thêm nguồn E: 12 bản sửa 2 byte của font đã có (cùng tên PostScript, khác nội dung).
    // Chọn tất cả → Activate: một nửa mỗi cặp xung đột thật (engine CoreText thật, chỉ font fixture trong thư mục QA).
    try {
      const actOn = async () => (await inv('activation_state', {})).filter(x => x.state === 'active');
      const countNow2 = () => Number((document.querySelector('[data-testid=view-count]')?.textContent ?? '').replace(/\D/g, '')) || 0;
      [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => b.textContent.includes('Tất cả'))?.click();
      { let prevC = -1; await wait(() => { const c = countNow2(); const ok = c > 0 && c === prevC; prevC = c; return ok; }, 15000); } // số font ổn định qua hai lần đọc
      const base = countNow2();
      await inv('add_source', { path: '__QA_DIR__/E' });
      await wait(() => countNow2() >= base + 12, 120000);
      { let prevC = -1; await wait(() => { const c = countNow2(); const ok = c >= base + 12 && c === prevC; prevC = c; return ok; }, 15000); } // lắng xuống: hai lần đọc bằng nhau
      const total = countNow2();
      // Hộp thoại Gỡ nguồn (bước trước) trả focus về nút nguồn ở thanh bên: ⌘A chỉ chạy khi focus ở thư viện hoặc ngoài mọi vùng, nên bỏ focus như người dùng bấm ra vùng trống.
      (document.activeElement instanceof HTMLElement) && document.activeElement.blur();
      const gridTop = () => document.querySelector('[role=grid]')?.getBoundingClientRect().top;
      // chọn 3 font (cmd-click) để đo vị trí lưới; sau đó chọn tất cả: tag nổi hiện mà lưới KHÔNG đổi chỗ.
      const c3 = cells(); c3[0].click(); c3[1].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })); c3[2].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }));
      await wait(() => /^3 đã chọn$/.test(document.querySelector('[data-testid=selection-count]')?.textContent ?? ''), 8000);
      const top3 = gridTop(); const noTag3 = !document.querySelector('[data-testid=narrow-tag]');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true, cancelable: true }));
      await wait(() => Number((document.querySelector('[data-testid=selection-count]')?.textContent ?? '').replace(/\D/g, '')) >= total, 15000);
      await wait(() => document.querySelector('[data-testid=narrow-tag]'), 5000);
      const topAll = gridTop(); const tag = document.querySelector('[data-testid=narrow-tag]');
      const tagBox = tag?.getBoundingClientRect(); const wrapBox = tag?.closest('.fa-selpill')?.getBoundingClientRect(); const gb = document.querySelector('[role=grid]')?.getBoundingClientRect();
      await snap('narrow-tag');
      await log('narrow-tag-no-layout-shift', noTag3 && !!tag && /^\d+ · nên ≤ 4$/.test(tag.textContent.replace('!', '')) && Math.abs(topAll - top3) <= 1 && !!wrapBox && !document.querySelector('.fa-act-hint'), { top3, topAll, noTag3, total, sel: document.querySelector('[data-testid=selection-count]')?.textContent, blockers: [...document.querySelectorAll('[role=menu],[role=dialog],[role=alertdialog]')].map(e => e.getAttribute('role') + ':' + (e.getAttribute('aria-label') ?? e.className)), active: document.activeElement?.tagName + '.' + document.activeElement?.className, text: tag?.textContent, tagBottom: tagBox && Math.round(tagBox.bottom), gridTop: gb && Math.round(gb.top) });
      tag?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); tag?.focus();
      const pop = await wait(() => document.querySelector('[data-testid=narrow-pop]'), 4000);
      await log('narrow-pop-has-action', !!pop && !!btn('Chỉ lấy 4 đầu', pop) && Math.abs(gridTop() - top3) <= 1, { pop: pop?.textContent });
      // Không chèn await giữa blur và Esc (kể cả dropTips): React đóng popover trước, Esc rơi xuống app và bỏ vùng chọn.
      tag?.blur?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      // Chọn tất cả rồi Activate.
      await wait(() => !document.querySelector('[data-testid=narrow-pop]'), 3000);
      const selBtn = document.querySelector('[data-testid=selbar-activate]'); selBtn?.focus(); selBtn?.click();
      const dlg = await wait(() => document.querySelector('[role=dialog].fa-conf'), 30000);
      await wait(() => document.querySelectorAll('[role=dialog].fa-conf [data-testid=conflict-list] > li').length > 0, 8000);
      const rowsN = dlg ? dlg.querySelectorAll('[data-testid=conflict-list] > li').length : 0;
      const h = dlg?.getBoundingClientRect().height ?? 0;
      // Hộp thoại phải NẰM TRÊN CÙNG thật (không kẹt dưới stacking context của Top Bar/lưới): điểm giữa và 4 góc trong hộp trỏ vào chính nó.
      const dr = dlg?.getBoundingClientRect();
      const probes = dr ? [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].map(([fx, fy]) => dlg.contains(document.elementFromPoint(dr.left + dr.width * fx, dr.top + dr.height * fy))) : [];
      const scrimTop = !!dlg && document.elementFromPoint(20, window.innerHeight - 20)?.classList.contains('fa-modal-scrim');
      await log('conflict-dialog-on-top', probes.length === 5 && probes.every(Boolean) && scrimTop && dlg.parentElement?.parentElement === document.body, { probes, scrimTop, parent: dlg?.parentElement?.parentElement?.tagName });
      await settle(400); await snap('conflict-dialog');
      const themeC = document.documentElement.dataset.theme; document.documentElement.dataset.theme = 'dark'; await settle(400); await snap('conflict-dialog-dark');
      if (themeC) document.documentElement.dataset.theme = themeC; else document.documentElement.removeAttribute('data-theme');
      const title = dlg?.querySelector('h2')?.textContent ?? '';
      await log('conflict-dialog-compact', !!dlg && rowsN >= 6 && h <= window.innerHeight * 0.7 + 1 && /^\d+ font đã có trên máy$/.test(title) && !/\/Users\/|\/var\//.test(dlg.textContent ?? '') && !!dlg.querySelector('[role=img][aria-label*="· /"]'), { rowsN, h: Math.round(h), win: window.innerHeight, title, text: (dlg?.textContent ?? '').slice(0, 200) });
      const radios = [...(dlg?.querySelectorAll('input[type=radio]') ?? [])];
      const rs = radios.map(r => { const cs = getComputedStyle(r), af = getComputedStyle(r, '::after'); return { appearance: cs.appearance, w: cs.width, bw: cs.borderTopWidth, br: cs.borderTopLeftRadius, dot: af.width, checked: r.checked }; });
      await log('conflict-radio-ring-and-dot', (rs.length === 2 || rs.length === 3) && rs.every(x => x.appearance === 'none' && x.w === '16px' && parseFloat(x.bw) >= 1 && x.dot === '8px'), { rs });
      const exp = dlg?.querySelector('button[aria-expanded=false]'); exp?.click();
      const styles = await wait(() => dlg?.querySelector('.fa-conf-styles'), 5000);
      await log('conflict-dialog-expand', !!exp && !!styles && exp.getAttribute('aria-expanded') === 'true', { expanded: exp?.getAttribute('aria-expanded') });
      // Mặc định mới có thể là "Thay bằng bản này" (khi chỉ có app đã nhận diện): bước này kiểm "Bỏ qua" nên chọn nó rõ ràng.
      const skipRadio = radios.find(r => r.closest('label')?.textContent?.includes('Bỏ qua'));
      const activeBeforeGo = (await actOn()).length;
      skipRadio?.click(); await wait(() => skipRadio?.checked, 3000);
      const goBtn = btn('Tiếp tục', dlg); goBtn?.click();
      await wait(() => !document.querySelector('[role=dialog].fa-conf'), 30000);
      await log('conflict-dialog-returns-focus', document.activeElement === selBtn || document.activeElement?.closest('[data-testid=selbar-activate]') === selBtn, { active: document.activeElement?.tagName + '.' + (document.activeElement?.getAttribute('data-testid') ?? '') });
      let st2 = await actOn();
      for (let i = 0; i < 40 && st2.length < 12; i++) { await sleep(500); st2 = await actOn(); } // máy tải nặng: kích hoạt xong chậm hơn 800 ms
      await log('conflict-skip-activates-rest', st2.length >= 12 && st2.length <= total - 6, { active: st2.length, total, activeBeforeGo, skipChosen: !!skipRadio });
      { let prev = -1; for (let i = 0; i < 40; i++) { const c = (await actOn()).length; if (c === prev) break; prev = c; await sleep(700); } } // đợi hàng đợi kích hoạt lắng xuống (số font bật ổn định) trước khi dọn, kẻo tắt hết chạy đua với font còn đang bật dở
      // Dọn: tắt mọi font đã bật (command thật, không động tới thứ gì ngoài các font QA vừa bật).
      try { await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) }); } catch (e) { await log('conflict-clean-error', false, String(e && e.message || e)); }
      st2 = await actOn();
      for (let i = 0; i < 40 && st2.length > 0; i++) { await sleep(500); st2 = await actOn(); } // tắt hết xong chậm hơn 800 ms khi máy tải: chờ về 0 thay vì đo cố định (các bước 'available-*' sau đó đòi 0 font bật)
      await log('conflict-clean', st2.length === 0, { left: st2.length });
    } catch (e) { await log('khối-lỗi: Chọn tất cả  Activate một nửa mỗi cặ', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA

    // "CÓ SẴN TRÊN MÁY": một bản font hệ thống chép vào nguồn G (giống hệt từng byte) → Font Atlas không bật gì, chỉ báo ai cung cấp.
    // (Chỉ là phép thử trong thư mục QA tạm; không ảnh nào của bước này được đưa vào tài liệu.)
    try {
      const actOn = async () => (await inv('activation_state', {})).filter(x => x.state === 'active');
      const dqa = { text: 'Academy', vi: null, license: [], variable: null, italic: null, sourceIds: [], favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 10, axisFilters: [], rawAxisRanges: [], hard: [], faceKeys: null, classes: [], subclasses: [], traits: [] };
      await inv('add_source', { path: '__QA_DIR__/G' });
      let gf = null; const t0 = Date.now();
      while (!gf && Date.now() - t0 < 60000) { const p = await inv('query_faces', { q: dqa }); gf = (p.items || [])[0] || null; if (!gf) await sleep(500); }
      if (!gf) { await log('available-outcome', true, 'máy không có font hệ thống mẫu: bỏ qua'); }
      else {
        const key = { hashHex: gf.hashHex ?? gf.hash_hex, faceIndex: gf.faceIndex ?? gf.face_index ?? 0 };
        const rep = await inv('activation_activate', { faces: [key], scope: null, proceed: false, onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
        const o = rep.results[0].outcome; const stA = await actOn();
        await log('available-outcome', o.kind === 'already_available' && o.owner === 'system' && stA.length === 0 && rep.changed === 0, { outcome: o.kind, owner: o.owner, active: stA.length });
        let again = await inv('activation_availability', { faces: [] });
        for (let i = 0; i < 20 && again.length !== 1; i++) { await sleep(500); again = await inv('activation_availability', { faces: [] }); }
        await log('available-recomputed', again.length === 1 && again[0].hashHex === key.hashHex, { n: again.length });
        window.dispatchEvent(new Event('focus'));
        [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => /^G\d*$/.test(b.textContent.trim()))?.click();
        await wait(() => cells().length > 0 && cells().length < 5, 10000); // đã sang nguồn G (ít font), không còn là lưới thư viện
        const cell = await wait(() => cells()[0], 10000); cell?.click();
        const rowA = await wait(() => document.querySelector('aside.fa-panel [data-testid=active-row][data-available=true]'), 10000);
        const swA = rowA?.querySelector('[data-testid=active-switch]');
        const dotA = cells()[0]?.querySelector('[data-testid=active-dot][data-scope=available]');
        await settle(300); await snap('available-peek');
        await log('available-peek-and-card', !!rowA && swA.getAttribute('aria-disabled') === 'true' && /^Có sẵn · /.test(rowA.querySelector('[data-testid=active-status]').textContent) && !!dotA && !cells()[0].querySelector('[data-testid=cell-active]') && (await actOn()).length === 0, { status: rowA?.querySelector('[data-testid=active-status]')?.textContent, dot: !!dotA, ncells: cells().length, cell0: cells()[0]?.textContent?.slice(0, 40), anyRow: !!document.querySelector('aside.fa-panel [data-testid=active-row]'), rowStatus: document.querySelector('aside.fa-panel [data-testid=active-status]')?.textContent, rowAvailAttr: document.querySelector('aside.fa-panel [data-testid=active-row]')?.getAttribute('data-available'), dotAny: cells()[0]?.querySelector('[data-testid=active-dot]')?.getAttribute('data-scope'), side: [...document.querySelectorAll('[aria-label="Thanh bên"] button')].map(b => b.textContent.trim()).slice(-8) });
      }
    } catch (e) { await log('khối-lỗi: Chỉ là phép thử trong thư mục QA tạm', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    // PAIRING DESK (2b lát 1–3): Pair từ peek → Desk; ↓ thử, Enter đặt; dải chi tiết có Δ; Combo stepper; Esc về Thư viện
    try {
      const deskEl = () => document.querySelector('[data-testid=pairing-desk]');
      const pressOn = (el, key, extra = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }));
      [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => /^Tất cả/.test(b.textContent.trim()))?.click();
      await wait(() => cells().length >= 10, 15000);
      const cell0 = await wait(() => cells().find(c => /Playfair Display/.test(c.textContent)), 10000);
      cell0?.click();
      const pairTab = await wait(() => document.querySelector('aside.fa-panel [role=tab][aria-label="Ghép cặp"]'), 8000);
      pairTab?.click();
      const openBtn = await wait(() => document.querySelector('[data-testid=open-desk]'), 15000);
      openBtn?.click();
      const desk = await wait(() => deskEl(), 15000);
      await wait(() => document.querySelectorAll('[data-testid=desk-cand]').length > 0 || document.querySelector('[data-testid=desk-noanchor]'), 15000);
      await wait(() => document.querySelectorAll('[data-testid=desk-role]').length >= 2, 8000);
      await log('desk-opens', !!desk && document.querySelectorAll('[data-testid=desk-role]').length >= 2 && !!document.querySelector('[data-testid=desk-heading]'), { roles: document.querySelectorAll('[data-testid=desk-role]').length, cands: document.querySelectorAll('[data-testid=desk-cand]').length });
      {
        // Bố cục theo ngữ cảnh: thanh Combo nằm trên danh sách vai và thấy ngay; xem trước có đủ mọi vai của Combo.
        const bar = document.querySelector('[data-testid=desk-combobar]'); const r0 = document.querySelector('[data-testid=desk-role]');
        const above = !!bar && !!r0 && !!(bar.compareDocumentPosition(r0) & Node.DOCUMENT_POSITION_FOLLOWING) && bar.offsetParent !== null && !!document.querySelector('[data-testid=desk-rail] [data-testid=desk-combo-suggest]'); // Auto Suggest nằm ở thanh bên phải (rail) từ 0.9.2
        const listed = [...document.querySelectorAll('[data-testid=desk-role]')].map(x => x.dataset.role).join('|');
        const previewed = [...document.querySelectorAll('[data-testid=desk-prev-role]')].map(x => x.dataset.role).join('|');
        await log('desk-combobar-above-roles', above, { above });
        await log('desk-preview-all-roles', !!listed && listed === previewed, { listed, previewed });
        // Bấm vai (ở xem trước; đúng vai đang chọn nên không đổi vai) → cột giữa là "Gợi ý cho: <vai>", chỉ một trạng thái chọn.
        const selPrev = document.querySelector('[data-testid=desk-prev-role][data-selected=true] [data-testid=desk-role]') ?? document.querySelector('[data-testid=desk-role]');
        selPrev?.click(); await settle(200);
        const h2 = [...document.querySelectorAll('.fa-desk-picker h2')].map(x => x.getAttribute('aria-label') ?? '').join('|');
        await log('desk-role-scope-title', /(Gợi ý cho|Suggestions for): /.test(h2) && document.querySelector('[data-testid=desk-combobar]')?.dataset.selected !== 'true', { h2 });
      }
      const tb = document.querySelector('header.fa-topbar');
      await log('desk-is-the-only-page', !!desk && (!tb || tb.offsetParent === null) && !document.querySelector('.cmp-tbl, .pr') && !document.querySelector('[data-testid=duplicates-page]')?.offsetParent, { topbarHidden: !tb || tb.offsetParent === null });
      if (desk) {
        document.documentElement.dataset.theme = 'light'; await settle(250); await snap('font-desk-light');
        // ↑↓ trỏ thẻ (không xem thử), Enter đặt vào vai đang chọn: thẻ đó thành "đang dùng".
        await wait(() => document.querySelectorAll('[data-testid=desk-cand]').length > 0 || document.querySelector('[data-testid=pick-empty]'), 20000); // máy tải: danh sách ứng viên về muộn
        const cardsN = () => [...document.querySelectorAll('[data-testid=desk-cand]')];
        const target = () => cardsN().findIndex(li => li.getAttribute('aria-selected') === 'true');
        for (let k = 0; k < 4 && (target() < 0 || cardsN()[target()]?.querySelector('[data-testid=cand-inuse]')); k++) { pressOn(desk, 'ArrowDown'); await settle(200); }
        const wanted = cardsN()[target()]?.querySelector('.fa-desk-cand-name')?.firstChild?.textContent ?? '';
        pressOn(desk, 'Enter');
        const used = await wait(() => cardsN().find(li => li.querySelector('.fa-desk-cand-name')?.firstChild?.textContent === wanted && li.querySelector('[data-testid=cand-inuse]')), 20000);
        const filled = [...document.querySelectorAll('[data-testid=desk-role]')].filter(r => !r.querySelector('.fa-desk-role-empty')).length;
        await log('desk-enter-places', !!wanted && !!used && filled >= 2, { wanted, used: !!used, filled });
        const heads = document.querySelectorAll('[data-testid=strip-metrics] thead th').length;
        await log('desk-strip-one-column', heads === 2 && !document.querySelector('[data-testid=strip-delta]'), { heads });
        // Dải thông số một hàng (SpecDock): phím I mở bảng số đo đầy đủ rồi đóng lại.
        const dockFull = () => document.querySelector('[data-testid=dock-full]');
        pressOn(desk, 'i'); await wait(() => dockFull() && !dockFull().hidden, 8000);
        const opened = !!dockFull() && !dockFull().hidden && !!dockFull().querySelector('[data-testid=strip-metrics]');
        pressOn(desk, 'i'); await wait(() => dockFull()?.hidden === true, 8000);
        const closed = dockFull()?.hidden === true;
        await log('desk-strip-collapses', opened && closed, { opened, closed });
        // Máy tải: menu mở chậm thì bấm lại; đã bấm "Combo mới" thì KHÔNG bấm lại (tránh tạo hai), chỉ chờ nhãn đổi.
        let newCombo = null;
        for (let k = 0; k < 3 && !newCombo; k++) {
          document.querySelector('[data-testid=combo-label]')?.click();
          newCombo = await wait(() => [...document.querySelectorAll('[role=menuitem]')].find(i => /Combo mới/.test(i.textContent)), 8000);
        }
        newCombo?.click();
        await wait(() => /Combo 2\/2/.test(document.querySelector('[data-testid=combo-label]')?.textContent ?? ''), 25000);
        const l2 = document.querySelector('[data-testid=combo-label]')?.textContent ?? '';
        pressOn(deskEl(), '[');
        await wait(() => /Combo 1\/2/.test(document.querySelector('[data-testid=combo-label]')?.textContent ?? ''), 25000);
        const l1 = document.querySelector('[data-testid=combo-label]')?.textContent ?? '';
        await log('desk-combo-stepper', /Combo 2\/2/.test(l2) && /Combo 1\/2/.test(l1), { l2, l1 });
        document.querySelector('[data-testid=mode-combos]')?.click();
        await wait(() => document.querySelectorAll('[data-testid=cc-col]').length >= 2, 10000);
        const ccCols = document.querySelectorAll('[data-testid=cc-col]').length;
        await log('desk-compare-combos', ccCols === 2 && document.querySelectorAll('[data-testid=cc-col][data-base]').length === 1 && document.querySelectorAll('[data-testid=cc-rel]').length === 2, { ccCols });
        for (const th of ['dark', 'light']) { document.documentElement.dataset.theme = th; await settle(250); await snap('font-desk-compare-combos-' + th); }
        document.querySelector('[data-testid=cc-save-list]')?.click();
        await log('desk-compare-save-list', !!(await wait(() => [...document.querySelectorAll('.fa-toast')].some(x => /Font Set/.test(x.textContent)), 8000)), {});
        // Nút So sánh Font nằm ở khay, chỉ có trong chế độ Edit: rời Compare trước.
        document.querySelector('[data-testid=mode-pairing]')?.click();
        (await wait(() => document.querySelector('[data-testid=mode-fonts]'), 10000))?.click();
        await wait(() => document.querySelectorAll('[data-testid=fc-col]').length > 0, 20000); // cột nạp sau khi khung hiện
        await wait(() => document.querySelectorAll('tr[data-metric]').length >= 4, 10000);
        await log('desk-compare-fonts', !!document.querySelector('[data-testid=font-compare]') && document.querySelectorAll('tr[data-metric]').length >= 4 && !!document.querySelector('[data-testid=fc-sort]'), { cols: document.querySelectorAll('[data-testid=fc-col]').length });
        for (const th of ['dark', 'light']) { document.documentElement.dataset.theme = th; await settle(250); await snap('font-desk-compare-fonts-' + th); }
        document.querySelector('[data-testid=fc-view-pages]')?.click(); await wait(() => !document.querySelector('tr[data-metric]'), 8000);
        await log('desk-compare-fonts-pages', !document.querySelector('tr[data-metric]'), {});
        // Đặt vào vai từ Compare Font: ứng viên đầu thành MỐC (cột đầu), không còn lặp ở cột khác.
        {
          // Cần ít nhất một cột ứng viên: chờ gợi ý (≤5s); không có thì thêm từ thư viện bằng ô "Thêm cột" (font fixture khác mốc).
          await wait(() => document.querySelectorAll('[data-testid=fc-col]').length >= 2, 5000);
          if (document.querySelectorAll('[data-testid=fc-col]').length < 2) {
            const sel = document.querySelector('[data-testid=fc-add]');
            await wait(() => sel && sel.options.length > 1 && !sel.disabled, 8000);
            if (sel && sel.options.length > 1) { sel.value = sel.options[1].value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
            await wait(() => document.querySelectorAll('[data-testid=fc-col]').length >= 2, 5000);
          }
          const placeBtn = await wait(() => { const b = document.querySelector('[data-testid=fc-place]'); return b && (b.closest('th')?.querySelector('.fa-cc-title')?.textContent ?? '').trim() ? b : null; }, 10000); // nút "Đặt" và tên cột vẽ xong
          const titleOf = (th) => { const el = th?.querySelector('.fa-cc-title')?.cloneNode(true); el?.querySelectorAll('[data-testid=dupe-line]').forEach(x => x.remove()); return (el?.textContent ?? '').trim(); }; // bỏ dòng phụ phân biệt tên trùng
          const pname = titleOf(placeBtn?.closest('th'));
          const pkey = placeBtn?.closest('th')?.dataset.faceKey ?? ''; // so theo KHOÁ font (hash+face), không theo tên: thư viện QA có nhiều font cùng tên hiển thị (nguồn E là bản sửa 2 byte của font đã có), gợi ý có thể chứa cả hai
          {
          const isPlaced = () => { const f = document.querySelector('[data-testid=fc-col]'); return f?.dataset.base === 'true' && f.dataset.faceKey === pkey; };
          for (let k = 0; k < 3 && !isPlaced(); k++) { (document.querySelector('[data-testid=fc-place]') ?? placeBtn)?.click(); await wait(isPlaced, 6000); } // bấm lại nếu lượt vẽ lại nuốt cú bấm
          const titles = [...document.querySelectorAll('[data-testid=fc-col]')].map(th => titleOf(th).replace(/\s*·\s*mốc$/, '').trim());
          const keys = [...document.querySelectorAll('[data-testid=fc-col]')].map(x => x.dataset.faceKey ?? '');
          // Đặt xong: font thành mốc (cột đầu) và KHÔNG còn lặp thành cột ứng viên (khoá duy nhất); tên trùng giữa hai font KHÁC nhau là hợp lệ.
          await log('desk-compare-fonts-place', !!placeBtn && pname.length > 0 && pkey !== '' && keys[0] === pkey && new Set(keys).size === keys.length && titles[0] === pname, { pname, pkey: pkey.slice(0, 12), cols: keys.length, first: titles[0], sameNameOtherFace: titles.length - new Set(titles).size });
          }
        }
        document.querySelector('[data-testid=mode-pairing]')?.click(); await wait(() => deskEl() && !document.querySelector('[data-testid=font-compare], [data-testid=cc-col]'), 8000);
        for (const th of ['dark', 'light']) { document.documentElement.dataset.theme = th; await settle(250); await snap('font-desk-' + th); }
        const dbg = () => ({ tip: [...document.querySelectorAll('[role=tooltip]')].map(e => e.textContent), overlays: [...document.querySelectorAll('[role=dialog],[role=alertdialog],[aria-modal=true],[role=menu]')].map(e => e.getAttribute('aria-label') ?? e.className), active: document.activeElement?.outerHTML?.slice(0, 140), fixed: [...document.body.children].map(e => e.tagName + '.' + e.className).slice(0, 12) });
        // Lần đầu vào Studio có coach-mark: Esc đầu tiên chỉ đóng tip (ở lại Desk), Esc kế tiếp mới về Thư viện.
        // Tip nhường Esc cho lớp nằm trên nó, nên tooltip còn hiện thì đóng tooltip trước.
        const coach = () => document.querySelector('[data-testid=pairing-tip]');
        const hadTip = !!coach();
        if (hadTip && document.querySelector('[role=tooltip]')) { pressOn(deskEl(), 'Escape'); await wait(() => !document.querySelector('[role=tooltip]'), 4000); }
        if (hadTip) { pressOn(deskEl(), 'Escape'); await wait(() => !coach(), 5000); await settle(300); }
        await log('desk-esc-closes-tip-first', hadTip && !coach() && !!deskEl(), { hadTip, tip: !!coach(), desk: !!deskEl() });
        const dbg0 = dbg();
        pressOn(deskEl(), 'Escape');
        await wait(() => !deskEl(), 8000);
        await log('desk-esc-leaves', !deskEl() && !!cells().length > 0, { dbg0, dbg1: dbg(), desk: !!deskEl(), cells: cells().length });
        // Font Lists: view riêng — hàng của danh sách vừa lưu từ Compare; xoá ở menu ⋯ rồi Hoàn tác.
        document.querySelector('[data-nav-id=fontlists]')?.click();
        const flRows = () => [...document.querySelectorAll('[data-testid=fl-row]')];
        const saved = () => flRows().find(r => /· /.test(r.querySelector('[data-testid=fl-open]')?.textContent ?? ''));
        await wait(() => !!saved(), 10000);
        const flName = saved()?.querySelector('[data-testid=fl-open]')?.textContent ?? '';
        await log('fontlists-view', !!flName, { rows: flRows().length, flName });
        for (const th of ['dark', 'light']) { document.documentElement.dataset.theme = th; await settle(250); await snap('fontlists-' + th); }
        saved()?.querySelector('[data-testid=fl-more]')?.click();
        (await wait(() => [...document.querySelectorAll('[role=menuitem]')].pop(), 5000))?.click();
        (await wait(() => document.querySelector('[data-testid=fl-delete-confirm]'), 5000))?.click();
        await log('fontlists-delete-confirm', !!flName && !!(await wait(() => !saved(), 8000)), { flName });
        const flUndo = await wait(() => [...document.querySelectorAll('.fa-toast')].filter(x => x.textContent.includes(flName)).flatMap(x => [...x.querySelectorAll('button')]).find(b => b.textContent.trim() === 'Hoàn tác'), 8000);
        flUndo?.click();
        await log('fontlists-delete-undo', !!flUndo && !!(await wait(() => !!saved(), 10000)), { flName, undo: !!flUndo });
        document.querySelector('[data-nav-id=all]')?.click(); await wait(() => cells().length > 0, 8000);
      }
    } catch (e) { await log('khối-lỗi: PAIRING DESK 2b lát 13 Pair từ peek', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA

    // Pairing Studio mở từ thanh bên ở 1400: ảnh dark + light khi đang chọn vai Display và vai Body (không toast).
    try {
      await inv('glass_probe', { resize: [1400, 900] }); await settle(400);
      await inv('set_setting', { key: 'ui.tips.pairing_done', value: '1' }); // tip tuần tự không che các bước QA bên dưới (Esc thoát desk); bước tip kiểm riêng bằng nút ? bên dưới
      document.querySelector('[data-nav-id=studio]')?.click();
      const desk = await wait(() => document.querySelector('[data-testid=pairing-desk]'), 15000);
      const roleBtns = () => [...document.querySelectorAll('[data-testid=desk-role]')];
      await wait(() => roleBtns().length >= 2, 10000);
      const prevTheme = document.documentElement.dataset.theme;
      // Mỗi trạng thái chụp ở 1400 và 1100, dark + light; trả cửa sổ về 1400.
      const win = async r => { try { return await inv('glass_probe', { resize: r }); } catch (e) { return {}; } };
      const studioShots = async name => {
        for (const w of [1100, 1400]) {
          await win([w, 900]); for (let k = 0; k < 24 && Math.abs(window.innerWidth - w) > 2; k++) await sleep(250);
          for (const th of ['dark', 'light']) { document.documentElement.dataset.theme = th; await settle(400); await snap('studio-' + name + (w === 1100 ? '-1100' : '') + '-' + th); }
        }
      };
      for (const role of ['display', 'body']) {
        const btn = () => roleBtns().find(b => b.dataset.role.toLowerCase() === role);
        const filledNow = () => !!btn() && !btn().querySelector('.fa-desk-role-empty');
        btn()?.click();
        const candsReady = await wait(() => btn()?.getAttribute('aria-pressed') === 'true' && document.querySelector('[data-testid=desk-cand]'), 20000);
        if (!filledNow()) { desk?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await wait(filledNow, 15000); }
        await fontsReady();
        document.querySelectorAll('.fa-toast > button:last-child').forEach(b => b.click());
        await wait(() => !document.querySelector('.fa-toast'), 5000);
        await log('studio-sidebar-' + role, !!desk && !!candsReady && filledNow() && !document.querySelector('.fa-toast'), { roles: roleBtns().map(b => b.dataset.role), width: window.innerWidth, desk: !!desk, candsReady: !!candsReady, filled: !!filledNow(), toasts: [...document.querySelectorAll('.fa-toast')].map(x => x.textContent.slice(0, 60)), frames: await frames() });
        await studioShots(role);
      }
      // Khay thẻ ở chân Studio: trải theo vùng nội dung, tràn thì cuộn bánh xe tới được thẻ cuối, thẻ cuối nhìn trọn, chân thẻ không bị cắt.
      for (const w of [1100, 1344]) {
        await win([w, 756]); for (let k = 0; k < 24 && Math.abs(window.innerWidth - w) > 2; k++) await sleep(250);
        await settle(500);
        const picker = document.querySelector('.fa-desk-picker'), ul = picker?.querySelector('ul.fa-desk-cands');
        const cards = () => [...(ul?.querySelectorAll('[data-testid=desk-cand]') ?? [])];
        const overflow = !!ul && ul.scrollWidth > ul.clientWidth + 1;
        if (ul) { ul.scrollLeft = 0; ul.dispatchEvent(new WheelEvent('wheel', { deltaY: 100000, bubbles: true, cancelable: true })); await settle(500); }
        const u = ul?.getBoundingClientRect(), last = cards().at(-1)?.getBoundingClientRect(), p = picker?.getBoundingClientRect();
        const lastIn = !!u && !!last && last.left >= u.left - 1 && last.right <= u.right + 1;
        const bottomClear = u && p && last ? Math.round(Math.min(u.bottom, p.bottom, window.innerHeight) - last.bottom) : null;
        const sideGap = u && p ? Math.round(u.left - p.left) : null;
        await snap('studio-tray-' + w);
        await log('studio-tray-scroll-' + w, lastIn && bottomClear >= 0 && sideGap >= 0 && sideGap <= 56, { overflow, lastIn, bottomClear, sideGap, n: cards().length, scroll: ul && [ul.scrollWidth, ul.clientWidth, Math.round(ul.scrollLeft)], width: window.innerWidth });
        if (ul) ul.scrollLeft = 0;
      }
      await win([1400, 900]); await settle(500);
      // Bản nháp Smart Suggest thật: lý do dưới từng ô.
      document.querySelector('[data-testid=desk-combo-suggest]')?.click();
      const draftSave = await wait(() => document.querySelector('[data-testid=draft-save]:not([aria-disabled=true])'), 25000);
      const whys = () => [...document.querySelectorAll('[data-testid=zone-why]')];
      await wait(() => whys().length >= 2, 15000);
      await fontsReady();
      document.querySelectorAll('.fa-toast > button:last-child').forEach(b => b.click());
      await wait(() => !document.querySelector('.fa-toast'), 5000);
      await log('studio-smart-draft', !!draftSave && whys().length >= 2, { whys: whys().map(w => w.textContent).slice(0, 4), cards: [...document.querySelectorAll('[data-testid=desk-cand] .fa-desk-cand-name')].map(x => x.textContent) });
      await studioShots('draft');
      document.querySelector('[data-testid=draft-discard]')?.click();
      await wait(() => !document.querySelector('[data-testid=draft-bar]'), 8000);
      // Thẻ gợi ý cùng một cỡ; Pairing mới chưa có font → zero state có hướng dẫn và cặp khởi đầu.
      const sizes = [...new Set([...document.querySelectorAll('[data-testid=desk-cand]')].map(li => li.offsetWidth + 'x' + li.offsetHeight))];
      await log('studio-cards-same-size', sizes.length === 1, { sizes });
      // In chi tiết phần tử che (tick/pin) và phần tử bị che (tên font) cho 5 ca đầu để 06 sửa đúng chỗ.
      const rc = e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
      const sel = e => `${e.tagName.toLowerCase()}${e.dataset.testid ? '[data-testid=' + e.dataset.testid + ']' : ''}.${String(e.className).trim().replace(/\s+/g, '.')}`;
      const coverList = [];
      for (const [ci, li] of [...document.querySelectorAll('[data-testid=desk-cand]')].entries()) {
        const nameEl = li.querySelector('.fa-desk-cand-name'); const n = nameEl?.getBoundingClientRect(); if (!n) continue;
        for (const b of li.querySelectorAll('[data-testid=desk-cand-tick],[data-testid=desk-cand-pin]')) {
          const r = b.getBoundingClientRect();
          if (r.left < n.right && r.right > n.left && r.top < n.bottom && r.bottom > n.top) coverList.push({ card: ci, cardRect: rc(li), cardText: (nameEl.textContent || '').slice(0, 24), covered: { sel: sel(nameEl), rect: rc(nameEl), display: getComputedStyle(nameEl).display, visibility: getComputedStyle(nameEl).visibility }, cover: { sel: sel(b), rect: rc(b), opacity: getComputedStyle(b).opacity, pos: getComputedStyle(b).position, aria: b.getAttribute('aria-label') }, hovered: li.matches(':hover') });
      }
      }
      const covered = new Set(coverList.map(c => c.card)).size;
      await log('studio-cards-no-overlap', covered === 0, { covered, cards: document.querySelectorAll('[data-testid=desk-cand]').length, win: [innerWidth, innerHeight], first5: coverList.slice(0, 5) });
      const blank = await inv('create_case', { name: 'QA trống', brief: null, settings: null });
      window.dispatchEvent(new Event('focus'));
      (await wait(() => document.querySelector(`[data-drop-case="${blank.id}"] button`), 10000))?.click();
      await wait(() => document.querySelector('[data-testid=desk-combobar]') && document.querySelector('[data-testid=desk-prev-role]'), 25000);
      await fontsReady(); await settle(400);
      document.querySelectorAll('.fa-toast > button:last-child').forEach(b => b.click());
      await wait(() => !document.querySelector('.fa-toast'), 5000);
      const sheetBox = document.querySelector('.fa-desk-sheet')?.getBoundingClientRect(), zoneBox = document.querySelector('[data-testid=desk-prev-role]')?.getBoundingClientRect();
      await log('studio-zero-fits', !!sheetBox && !!zoneBox && zoneBox.bottom <= sheetBox.bottom + 1, { zone: zoneBox && Math.round(zoneBox.bottom), sheet: sheetBox && Math.round(sheetBox.bottom), h: innerHeight });
      // Hướng dẫn là tip tuần tự đóng được, không còn khối cố định; đã đóng (setting = 1) thì không hiện; nút ? mở lại từ bước 1.
      await log('studio-zero-state', !document.querySelector('[data-testid=studio-guide]') && !document.querySelector('[data-testid=pairing-tip]') && !!document.querySelector('[data-testid=desk-help]'), {});
      document.querySelector('[data-testid=desk-help]')?.click();
      (await wait(() => [...document.querySelectorAll('[role=menuitem]')].find(b => /replay|xem lại/i.test(b.textContent)), 5000))?.click();
      const tip = await wait(() => document.querySelector('[data-testid=pairing-tip]'), 8000);
      const tipBox = tip?.getBoundingClientRect();
      await log('studio-tip-replay', !!tip && document.querySelector('[data-testid=pairing-tip-count]')?.textContent === '1/3', { count: document.querySelector('[data-testid=pairing-tip-count]')?.textContent });
      await log('studio-tip-no-cover', !!tipBox && !!zoneBox && (tipBox.bottom <= zoneBox.top || tipBox.top >= zoneBox.bottom || tipBox.right <= zoneBox.left || tipBox.left >= zoneBox.right), { tip: tipBox && [tipBox.left, tipBox.top, tipBox.right, tipBox.bottom].map(Math.round), zone: zoneBox && [zoneBox.left, zoneBox.top, zoneBox.right, zoneBox.bottom].map(Math.round) });
      await studioShots('tip1');
      document.querySelector('[data-testid=pairing-tip-next]')?.click(); await settle(300);
      await log('studio-tip-next', document.querySelector('[data-testid=pairing-tip-count]')?.textContent === '2/3', {});
      await studioShots('tip2');
      document.querySelector('[data-testid=pairing-tip-skip]')?.click(); await settle(300);
      await log('studio-tip-dismiss', !document.querySelector('[data-testid=pairing-tip]') && (await inv('get_setting', { key: 'ui.tips.pairing_done' })) === '1', {});
      await studioShots('zero');
      await inv('delete_case', { id: blank.id }); window.dispatchEvent(new Event('focus'));
      document.querySelector('[data-nav-id=studio]')?.click(); await settle(400);
      document.documentElement.dataset.theme = prevTheme;
      desk?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      document.querySelector('[data-nav-id=all]')?.click(); await wait(() => cells().length > 0, 8000);
    } catch (e) { await log('studio-sidebar-error', false, String(e && e.stack || e).slice(0, 400)); }

    // 0.4.0 — G1: kéo font từ lưới vào Dự án và Case ở Sidebar, rồi Hoàn tác. Chỉ chờ theo điều kiện (có hạn).
    try {
      const setVal = (el, v) => { try { if (!el) return false; const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); return true; } catch (e) { return false; } };
      const toastUndo = name => [...document.querySelectorAll('.fa-toast button')].filter(b => /^(Hoàn tác|Undo)$/.test(b.textContent.trim()) && (b.closest('.fa-toast')?.textContent ?? '').includes(name))[0]; // mới nhất đứng đầu
      [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => /^Tất cả/.test(b.textContent.trim()))?.click();
      await wait(() => cells().length >= 2, 15000);
      const proj = await inv('create_collection', { name: 'QA kéo thả', color: null });
      const cse = await inv('create_case', { name: 'QA Case kéo', brief: null, settings: null });
      window.dispatchEvent(new Event('focus'));
      const navCol = await wait(() => document.querySelector(`[data-drop-col="${proj.id}"]`), 15000);
      const navCase = await wait(() => document.querySelector(`[data-drop-case="${cse.id}"]`), 15000);
      const pick2 = async () => { const cs2 = cells(); cs2[0]?.click(); await wait(() => cells()[0]?.getAttribute('aria-selected') === 'true', 5000); cs2[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })); return !!(await wait(() => /^2 đã chọn$/.test(document.querySelector('[data-testid=selection-count]')?.textContent ?? ''), 5000)); };
      const ptr = (type, x, y, extra = {}) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...extra });
      const dragTo = async target => {
        await reveal(target);
        await ensureActive('drag');
        const m0 = realMoves;
        target.scrollIntoView({ block: 'nearest' }); // cửa sổ thấp (viewport 700): đích có thể khuất sau .fa-side-foot, thả sẽ hụt
        const cr = cells()[0].getBoundingClientRect(), tr = target.getBoundingClientRect();
        const sx = cr.left + cr.width / 2, sy = cr.top + cr.height / 2, tx = tr.left + tr.width / 2, ty = tr.top + tr.height / 2;
        cells()[0].dispatchEvent(ptr('pointerdown', sx, sy));
        window.dispatchEvent(ptr('pointermove', sx + 12, sy + 12));
        window.dispatchEvent(ptr('pointermove', tx, ty));
        const layer = await wait(() => document.querySelector('[data-testid=drag-layer]'), 5000);
        const info = { layer: !!layer, count: layer?.querySelector('[data-testid=drag-count]')?.textContent ?? null, over: layer?.dataset.over ?? null };
        if (info.over !== 'ok') { info.at = dropHit(tx, ty, target); info.realMoves = realMoves - m0; info.layerAt = layer?.style.transform ?? null; info.wantAt = [Math.round(tx + 14), Math.round(ty + 14)]; }
        window.dispatchEvent(ptr('pointerup', tx, ty));
        return info;
      };
      const two = await pick2();
      if (!navCol || !two) await log('drag-to-project', false, { navCol: !!navCol, two });
      else {
        const colCount = async () => (await inv('list_collections', {})).find(c => c.id === proj.id)?.itemCount ?? -1;
        const info = await dragTo(navCol);
        let n1 = -1; for (let i = 0; i < 40 && n1 !== 2; i++) { n1 = await colCount(); if (n1 !== 2) await sleep(250); }
        const u = await wait(() => toastUndo('QA kéo thả'), 8000);
        await log('drag-to-project', n1 === 2 && info.layer && info.count === '2' && info.over === 'ok' && !document.querySelector('[data-testid=drag-layer]') && !!u, { n1, info, undo: !!u });
        u?.click();
        let n2 = -1; for (let i = 0; i < 40 && n2 !== 0; i++) { n2 = await colCount(); if (n2 !== 0) await sleep(250); }
        await log('drag-to-project-undo', n2 === 0, { n2 });
      }
      const two2 = await pick2();
      if (!navCase || !two2) await log('drag-to-case', false, { navCase: !!navCase, two2 });
      else {
        const caseFaces = async () => (await inv('get_case', { id: cse.id })).faces.length;
        const info = await dragTo(navCase);
        let n1 = -1; for (let i = 0; i < 40 && n1 !== 2; i++) { n1 = await caseFaces(); if (n1 !== 2) await sleep(250); }
        const u = await wait(() => toastUndo('QA Case kéo'), 8000);
        await log('drag-to-case', n1 === 2 && info.layer && info.count === '2' && info.over === 'ok' && !!u, { n1, info, undo: !!u });
        u?.click();
        let n2 = -1; for (let i = 0; i < 40 && n2 !== 0; i++) { n2 = await caseFaces(); if (n2 !== 0) await sleep(250); }
        await log('drag-to-case-undo', n2 === 0, { n2 });
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    } catch (e) { await log('khối-lỗi: 040  G1 kéo font từ lưới vào Dự án v', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA

    // 0.5.0 — G8: kéo font từ lưới vào "Đang bật" và vào thẻ; Dự án → Dự án (thêm; giữ ⌘ = chuyển); mỗi bước có Hoàn tác. Chỉ chờ theo điều kiện (có hạn).
    {
      const toastUndo = name => [...document.querySelectorAll('.fa-toast button')].filter(b => /^(Hoàn tác|Undo)$/.test(b.textContent.trim()) && (b.closest('.fa-toast')?.textContent ?? '').includes(name))[0]; // mới nhất đứng đầu
      const ptr = (type, x, y, extra = {}) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...extra });
      const side = () => [...document.querySelectorAll('[aria-label="Thanh bên"] button')];
      const drag = async (cell, target, meta = false) => {
        await reveal(target);
        await ensureActive('drag');
        const m0 = realMoves;
        const cr = cell.getBoundingClientRect(), tr = target.getBoundingClientRect();
        const sx = cr.left + cr.width / 2, sy = cr.top + cr.height / 2, tx = tr.left + tr.width / 2, ty = tr.top + tr.height / 2;
        cell.dispatchEvent(ptr('pointerdown', sx, sy));
        window.dispatchEvent(ptr('pointermove', sx + 12, sy + 12));
        window.dispatchEvent(ptr('pointermove', tx, ty, { metaKey: meta }));
        const layer = await wait(() => document.querySelector('[data-testid=drag-layer]'), 5000);
        const info = { layer: !!layer, over: layer?.dataset.over ?? null, label: layer?.querySelector('small')?.textContent ?? null };
        if (info.over !== 'ok') { info.at = dropHit(tx, ty, target); info.realMoves = realMoves - m0; info.layerAt = layer?.style.transform ?? null; info.wantAt = [Math.round(tx + 14), Math.round(ty + 14)]; }
        window.dispatchEvent(ptr('pointerup', tx, ty, { metaKey: meta }));
        await wait(() => !document.querySelector('[data-testid=drag-layer]'), 5000);
        return info;
      };
      const until = async (fn, want, ms = 15000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await fn(); if (v === want) return v; await sleep(250); } return v; };
      try {
        await forceWin();
        side().find(b => /^Tất cả/.test(b.textContent.trim()))?.click();
        await wait(() => cells().length >= 4, 15000);
        // Đang bật
        const actOn = async () => (await inv('activation_state', {})).filter(x => x.state === 'active').length;
        const a0 = await actOn();
        const navAct = await wait(() => document.querySelector('[data-drop-active]'), 15000);
        const cAct = cells().find(c => /Miltonian/.test(c.textContent)) ?? cells()[0];
        const infoA = navAct ? await drag(cAct, navAct) : null;
        let a1 = a0; for (let i = 0; i < 60 && a1 <= a0; i++) { a1 = await actOn(); if (a1 <= a0) await sleep(250); }
        const uA = await wait(() => toastUndo('Đã bật') ?? toastUndo('Activated'), 8000);
        await log('drag-to-active', !!navAct && a1 > a0 && infoA?.over === 'ok' && !!uA, { a0, a1, infoA, undo: !!uA });
        uA?.click();
        await log('drag-to-active-undo', (await until(actOn, a0, 20000)) === a0, { a0, now: await actOn() });
        // Thẻ
        const tag = await inv('create_tag', { name: 'QA kéo thẻ' });
        window.dispatchEvent(new Event('focus'));
        let navTag = await wait(() => document.querySelector(`[data-drop-tag="${tag.id}"]`), 6000);
        if (!navTag) { side().find(b => /^(Thẻ|Tags)$/.test(b.textContent.trim()))?.click(); navTag = await wait(() => document.querySelector(`[data-drop-tag="${tag.id}"]`), 8000); }
        const tagN = async () => (await inv('list_tags', {})).find(x => x.id === tag.id)?.faceCount ?? -1;
        // Nhóm Nguồn trực tuyến làm thanh bên dài hơn: kéo thẻ vào Tag phải cuộn tới Tag trước (toạ độ ngoài khung nhìn thì không có vùng thả).
        navTag?.scrollIntoView({ block: 'center' }); await sleep(150);
        const infoT = navTag ? await drag(cells()[0], navTag) : null;
        const t1 = await until(tagN, 1, 15000);
        const uT = await wait(() => toastUndo('QA kéo thẻ'), 8000);
        await log('drag-to-tag', !!navTag && t1 === 1 && infoT?.over === 'ok' && !!uT, { t1, infoT, undo: !!uT });
        uT?.click();
        await log('drag-to-tag-undo', (await until(tagN, 0, 15000)) === 0, { now: await tagN() });
        // Dự án A → B: mặc định thêm (A giữ nguyên); giữ ⌘ thì chuyển; Hoàn tác đưa về.
        const pa = await inv('create_collection', { name: 'QA nguồn', color: null });
        const pb = await inv('create_collection', { name: 'QA đích', color: null });
        const faces = (await inv('query_faces', { q: { ...dq, limit: 2 } })).items.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex }));
        await inv('add_to_collection', { id: pa.id, faces });
        window.dispatchEvent(new Event('focus'));
        const navA = await wait(() => document.querySelector(`[data-drop-col="${pa.id}"] button`), 15000);
        const navB = await wait(() => document.querySelector(`[data-drop-col="${pb.id}"]`), 15000);
        const count = async id => (await inv('list_collections', {})).find(c => c.id === id)?.itemCount ?? -1;
        navA?.click();
        await wait(() => cells().length === 2, 15000);
        if (!navA || !navB || cells().length !== 2) await log('drag-project-add', false, { navA: !!navA, navB: !!navB, cells: cells().length });
        else {
          const info1 = await drag(cells()[0], navB);
          const b1 = await until(() => count(pb.id), 1, 15000);
          await log('drag-project-add', b1 === 1 && (await count(pa.id)) === 2 && info1.over === 'ok' && !/chuyển|move/i.test(info1.label ?? ''), { b1, a: await count(pa.id), info1 });
          // Lần THÊM và lần CHUYỂN cùng nhắc «QA đích» và đều có "Hoàn tác"; toast chỉ dựng ở khung hình sau, nên phải nhận đúng toast "Đã chuyển"
          // (nhận theo "mới nhất" hay "chưa có trước lần kéo" đều có lúc bấm nhầm Hoàn tác của lần thêm: a=1, b=1).
          const toastText = b => b?.closest('.fa-toast')?.querySelector('.fa-toast-text')?.textContent ?? null;
          const movedUndo = () => [...document.querySelectorAll('.fa-toast button')].find(b => /^(Hoàn tác|Undo)$/.test(b.textContent.trim()) && /^(Đã chuyển|Moved) .*QA đích/.test(toastText(b) ?? '')) ?? null;
          const info2 = await drag(cells()[1], navB, true);
          const a2 = await until(() => count(pa.id), 1, 15000);
          const firstSeen = toastText(toastUndo('QA đích')); // toast mà cách chọn theo tên sẽ bấm lúc này (để đối chiếu)
          const uM = await wait(movedUndo, 8000);
          await log('drag-project-move', a2 === 1 && (await count(pb.id)) === 2 && /chuyển|move/i.test(info2.label ?? '') && !!uM, { a2, b: await count(pb.id), info2, undo: !!uM, firstSeen, toasts: [...document.querySelectorAll('.fa-toast-text')].map(x => x.textContent) });
          const clicked = toastText(uM);
          uM?.click();
          await log('drag-project-move-undo', (await until(() => count(pa.id), 2, 15000)) === 2 && (await count(pb.id)) === 1, { a: await count(pa.id), b: await count(pb.id), clicked, firstSeen });
        }
      } catch (e) { await log('drag-g8-error', false, String(e && e.message || e)); }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      side().find(b => /^Tất cả/.test(b.textContent.trim()))?.click();
    }

    // 0.4.0 — Desk: "+" ở ứng viên (G2), + Role / đổi tên / bỏ vai / Hoàn tác (G3), Picker 5 nguồn bằng phím 1–5 và phong cách pair (G4/G5),
    // gợi ý combo "Nhận cả combo" rồi Hoàn tác (G6). Mọi chờ đều theo điều kiện.
    try {
      const deskEl = () => document.querySelector('[data-testid=pairing-desk]');
      const pressOn = (el, k, extra = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));
      const setVal = (el, v) => { try { if (!el) return false; const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); return true; } catch (e) { return false; } };
      const toastUndo = name => [...document.querySelectorAll('.fa-toast button')].filter(b => /^(Hoàn tác|Undo)$/.test(b.textContent.trim()) && (b.closest('.fa-toast')?.textContent ?? '').includes(name))[0]; // mới nhất đứng đầu
      const roleNames = () => [...document.querySelectorAll('[data-testid=desk-role]')].map(r => r.dataset.role);
      const filled = () => [...document.querySelectorAll('[data-testid=desk-role]')].filter(r => !r.querySelector('.fa-desk-role-empty')).length;
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(() => !document.querySelector('[data-testid=drag-layer]'), 5000);
      [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => /^Tất cả/.test(b.textContent.trim()))?.click();
      const cellP = await wait(() => cells().find(c => /Playfair Display/.test(c.textContent)), 15000); cellP?.click();
      const pairTab = await wait(() => document.querySelector('aside.fa-panel [role=tab][aria-label="Ghép cặp"]'), 8000); pairTab?.click();
      const openBtn = await wait(() => document.querySelector('[data-testid=open-desk]'), 15000); openBtn?.click();
      const desk = await wait(() => deskEl(), 15000);
      await wait(() => document.querySelectorAll('[data-testid=desk-cand]').length > 0 || document.querySelector('[data-testid=desk-noanchor]'), 20000);
      if (!desk) await log('desk-040-opens', false, { why: 'không mở được Desk', cellP: !!cellP, pairTab: !!pairTab, openBtn: !!openBtn, dragLayer: !!document.querySelector('[data-testid=drag-layer]'), sel: document.querySelector('[data-testid=selection-count]')?.textContent ?? null });
      else {
        // Bấm thẻ là đặt ngay vào vai đang chọn (không nút phụ), có Hoàn tác.
        {
          try {
            const rowOf = () => [...document.querySelectorAll('[data-testid=desk-cand]')].find(li => !li.querySelector('[data-testid=cand-inuse]') && li.querySelector('.fa-desk-cand-name')?.firstChild?.textContent);
            const row = await wait(rowOf, 15000);
            const name = row?.querySelector('.fa-desk-cand-name')?.firstChild?.textContent ?? '';
            const labelled = (row?.getAttribute('aria-label') ?? '').length > 0;
            row?.click();
            const find = () => [...document.querySelectorAll('[data-testid=desk-cand]')].find(li => li.querySelector('.fa-desk-cand-name')?.firstChild?.textContent === name);
            const inUse = await wait(() => find()?.querySelector('[data-testid=cand-inuse]'), 15000);
            const undo = await wait(() => [...document.querySelectorAll('button')].find(b => /^(Hoàn tác|Undo)$/.test(b.textContent.trim())), 8000);
            await log('desk-cand-click-places', !!row && labelled && !!inUse && !!undo, { name, labelled, inUse: !!inUse, undo: !!undo });
          } catch (e) { await log('desk-cand-click-places', false, { error: String(e && e.message || e) }); }
        }
        // G8: kéo ứng viên thả lên một vai (đặt font, Hoàn tác trả lại) rồi kéo vai này sang vai kia (đổi chỗ, Hoàn tác).
        {
          try {
            const ptr = (type, x, y, extra = {}) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...extra });
            const drag = async (src, target) => {
              const sr = src.getBoundingClientRect(), tr = target.getBoundingClientRect();
              const sx = sr.left + 20, sy = sr.top + sr.height / 2, tx = tr.left + tr.width / 2, ty = tr.top + tr.height / 2;
              src.dispatchEvent(ptr('pointerdown', sx, sy)); window.dispatchEvent(ptr('pointermove', sx + 12, sy + 12)); window.dispatchEvent(ptr('pointermove', tx, ty));
              const layer = await wait(() => document.querySelector('[data-testid=drag-layer]'), 5000); const over = layer?.dataset.over ?? null;
              if (over !== 'ok') await log('desk-drag-hit', true, dropHit(tx, ty, target));
              window.dispatchEvent(ptr('pointerup', tx, ty)); await wait(() => !document.querySelector('[data-testid=drag-layer]'), 5000); return over;
            };
            const roleBtn = r => [...document.querySelectorAll('[data-testid=desk-role]')].find(b => b.dataset.role === r);
            const fontOf = r => roleBtn(r)?.querySelector('.fa-desk-role-font')?.textContent ?? '';
            const roles = roleNames(); const target = roles[0];
            const was = fontOf(target);
            const freeCand = () => [...document.querySelectorAll('[data-testid=desk-cand]')].find(li => !li.querySelector('[data-testid=cand-inuse]') && li.querySelector('.fa-desk-cand-name')?.firstChild?.textContent);
            // Nguồn "Ghép" có thể chỉ còn đúng font vừa đặt ở bước "+": chuyển sang nguồn "Hợp vai" (nhiều font hơn) nếu không còn ứng viên khác.
            let cand = await wait(freeCand, 6000);
            const candsBefore = document.querySelectorAll('[data-testid=desk-cand]').length;
            if (!cand) { document.querySelector('[data-testid=pick-src-role]')?.click(); cand = await wait(freeCand, 15000); }
            const name = cand?.querySelector('.fa-desk-cand-name')?.firstChild?.textContent ?? '';
            const over1 = cand && roleBtn(target) ? await drag(cand, roleBtn(target).closest('li')) : null;
            const placed = await wait(() => fontOf(target) === name && name !== was, 15000);
            const uP = await wait(() => toastUndo(name), 8000);
            await log('desk-drag-cand-to-role', !!placed && over1 === 'ok' && !!uP, { target, was, name, now: fontOf(target), over1, undo: !!uP, candsBefore, candsNow: document.querySelectorAll('[data-testid=desk-cand]').length, src: document.querySelector('[data-testid=pick-src-role]')?.getAttribute('aria-checked') });
            uP?.click();
            await log('desk-drag-cand-to-role-undo', !!(await wait(() => fontOf(target) === was, 15000)), { was, now: fontOf(target) });
            // đổi chỗ: cần hai vai đều có font
            const second = roles.find(r => r !== target && fontOf(r));
            if (!second) await log('desk-drag-swap-roles', false, { why: 'không có hai vai cùng có font', roles, fonts: roles.map(fontOf) });
            else {
              const fa = fontOf(target), fb = fontOf(second);
              const over2 = await drag(roleBtn(target), roleBtn(second).closest('li'));
              const swapped = await wait(() => fontOf(target) === fb && fontOf(second) === fa, 15000);
              const uS = await wait(() => [...document.querySelectorAll('.fa-toast')].find(x => /Đã đổi chỗ|Swapped/.test(x.textContent))?.querySelector('button'), 8000);
              await log('desk-drag-swap-roles', !!swapped && over2 === 'ok' && !!uS, { fa, fb, now: [fontOf(target), fontOf(second)], over2, undo: !!uS });
              uS?.click();
              await log('desk-drag-swap-roles-undo', !!(await wait(() => fontOf(target) === fa && fontOf(second) === fb, 15000)), { now: [fontOf(target), fontOf(second)] });
            }
          } catch (e) { await log('desk-drag-g8-error', false, String(e && e.message || e)); }
        }
        // B5: "Mở cùng app…" ở đầu Desk: hộp thoại liệt kê app đã cài (quét thật), không có trình duyệt, có ghi chú app web; Esc đóng. Chỉ chờ theo điều kiện.
        {
          try {
            document.querySelector('[data-testid=desk-open-with]')?.click();
            const list = await wait(() => document.querySelector('[data-testid=app-list]'), 10000);
            const rows = await wait(() => { const r = [...document.querySelectorAll('[data-testid=app-row]')]; return r.length ? r : null; }, 30000);
            // Cùng luật PREFIX với AppPicker.isBrowserApp (components/desk/AppPicker.tsx; có test giữ hai bản khớp): "Eagle for Safari" không phải trình duyệt.
            const browsers = (rows ?? []).filter(r => /^(com\.apple\.safari|com\.google\.chrome|org\.mozilla\.firefox|com\.microsoft\.edgemac|company\.thebrowser\.browser|com\.brave\.browser|com\.operasoftware\.opera|com\.vivaldi\.vivaldi|win:exe:(chrome|msedge|firefox|brave|opera|vivaldi|iexplore)\.exe$|win:pfn:thebrowsercompany\.arc_)/i.test(r.dataset.bundle ?? '')).length;
            const web = !!document.querySelector('[data-testid=app-web-note]');
            const save = document.querySelector('[data-testid=app-save]');
            await dropTips('desk-open-with-apps');
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            const closed = await wait(() => !document.querySelector('[data-testid=app-list]'), 8000);
            await log('desk-open-with-apps', !!list && !!rows && browsers === 0 && web && !!save && save.disabled && !!closed, { rows: rows?.length ?? 0, browsers, web, saveDisabled: save?.disabled, closed: !!closed });
          } catch (e) { await log('desk-open-with-apps', false, String(e && e.message || e)); }
        }
        // G3: + Role (gợi ý tên + tên tự do), đổi tên, bỏ vai, Hoàn tác.
        {
          const before = roleNames();
          const addBtn = document.querySelector('[data-testid=role-add]'); addBtn?.click();
          const inp = await wait(() => document.querySelector('[data-testid=role-add-input]'), 8000);
          const sugN = document.querySelectorAll('[data-testid=role-suggest]').length;
          if (inp) { setVal(inp, 'Nhãn QA'); pressOn(inp, 'Enter'); }
          const made = await wait(() => roleNames().find(r => r === 'Nhãn QA'), 15000);
          await log('desk-role-add', !!inp && sugN > 0 && !!made, { before: before.length, after: roleNames().length, sugN });
          const li = r => [...document.querySelectorAll('li.fa-desk-roleitem')].find(x => x.querySelector(`[data-testid=desk-role][data-role="${r}"]`));
          li('Nhãn QA')?.querySelector('[data-testid=role-rename-btn]')?.click();
          const ren = await wait(() => document.querySelector('[data-testid=role-rename]'), 8000);
          if (ren) { setVal(ren, 'Nhãn QA 2'); pressOn(ren, 'Enter'); }
          const renamed = await wait(() => roleNames().includes('Nhãn QA 2') && !roleNames().includes('Nhãn QA'), 15000);
          await log('desk-role-rename', !!ren && !!renamed, { roles: roleNames() });
          const posBefore = roleNames().indexOf('Nhãn QA 2');
          li('Nhãn QA 2')?.querySelector('[data-testid=role-remove]')?.click();
          const gone = await wait(() => !roleNames().includes('Nhãn QA 2'), 15000);
          const u = await wait(() => toastUndo('Nhãn QA 2'), 8000);
          await log('desk-role-remove', !!gone && !!u, { gone: !!gone, undo: !!u });
          u?.click();
          const back = await wait(() => roleNames().includes('Nhãn QA 2'), 15000);
          await log('desk-role-remove-undo', !!back && roleNames().indexOf('Nhãn QA 2') === posBefore, { posBefore, pos: roleNames().indexOf('Nhãn QA 2') });
          // G8: đổi thứ tự vai bằng tay nắm. Chạy SAU desk-role-add (lúc này Combo đã lưu ≥ 3 vai) nên luôn có tay nắm; thiếu tay nắm là FAIL.
          const ptr = (type, x, y, extra = {}) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...extra });
          {
            const lis = () => [...document.querySelectorAll('[data-reorder-index]')];
            const before = roleNames(); const first = lis()[0]; const lastLi = lis().at(-1);
            const grip = first?.querySelector('[data-testid=role-grip]');
            if (!grip || !lastLi || lis().length < 2) await log('desk-drag-reorder-roles', false, { why: 'không có tay nắm hoặc < 2 vai đã lưu (sau bước desk-role-add phải có)', n: lis().length });
            else {
              const gr = grip.getBoundingClientRect(), lr = lastLi.getBoundingClientRect();
              const gx = gr.left + gr.width / 2, gy = gr.top + gr.height / 2, ty = lr.bottom - 2;
              grip.dispatchEvent(ptr('pointerdown', gx, gy)); window.dispatchEvent(ptr('pointermove', gx + 6, gy + 10)); window.dispatchEvent(ptr('pointermove', gx, ty));
              const line = await wait(() => document.querySelector('[data-insert]'), 5000);
              window.dispatchEvent(ptr('pointerup', gx, ty));
              const moved = await wait(() => { const now = roleNames(); return now[now.length - 1] === before[0] && now[0] !== before[0]; }, 15000);
              const uR = await wait(() => [...document.querySelectorAll('.fa-toast')].find(x => /Đã đổi thứ tự|Reordered/.test(x.textContent))?.querySelector('button'), 8000);
              await log('desk-drag-reorder-roles', !!line && !!moved && !!uR, { before, now: roleNames(), line: !!line, undo: !!uR });
              uR?.click();
              await log('desk-drag-reorder-roles-undo', !!(await wait(() => roleNames().join('|') === before.join('|'), 15000)), { before, now: roleNames() });
            }
          }
        }
        // G4/G5: Picker 5 nguồn, đổi bằng phím 1–5; chọn phong cách pair; KHÔNG có số điểm nào hiện ra.
        {
          // Studio mới (0.9.3): Picker còn 3 nguồn (Đã thêm / Giống / Phong cách) bấm trực tiếp, không còn phím 1–5, role/recent đã bỏ.
          const SRC = ['pin', 'sim', 'pair'];
          const results = {};
          for (const k of SRC) {
            const b = document.querySelector(`[data-testid=pick-src-${k}]`);
            if (!b) { results[k] = 'missing'; continue; }
            if (b.getAttribute('aria-disabled') === 'true') { results[k] = 'disabled'; continue; }
            b.click();
            const ok = await wait(() => document.querySelector(`[data-testid=pick-src-${k}]`)?.getAttribute('aria-checked') === 'true', 8000);
            const checked = [...document.querySelectorAll('[data-testid^=pick-src-]')].filter(x => x.getAttribute('aria-checked') === 'true').length;
            results[k] = ok && checked === 1 ? 'ok' : `fail(checked=${checked})`;
            await wait(() => !document.querySelector('[data-testid=pick-loading]'), 15000);
          }
          await log('picker-sources-keys', Object.keys(results).length === 3 && Object.values(results).every(v => v === 'ok' || v === 'disabled') && Object.values(results).filter(v => v === 'ok').length >= 2, results);
          document.querySelector('[data-testid=pick-src-pair]')?.click(); await wait(() => document.querySelector('[data-testid=pick-src-pair]')?.getAttribute('aria-checked') === 'true', 8000);
          try {
            const candsN = () => document.querySelectorAll('[data-testid=desk-cand]').length;
            const tagsNow = () => [...document.querySelectorAll('[data-testid=cand-style]')].map(x => x.textContent);
            const settled = () => !document.querySelector('[data-testid=pick-loading]') && (candsN() > 0 || true);
            const chip = document.querySelector('[data-testid=method-contrast]');
            chip?.click();
            const set = !!(await wait(() => document.querySelector('[data-testid=method-contrast]')?.getAttribute('aria-pressed') === 'true', 10000));
            await wait(() => !document.querySelector('[data-testid=pick-loading]'), 20000); await settle(500);
            const tags = tagsNow(), n = candsN();
            // Có ứng viên thì mọi nhãn phải là "Serif + Sans"; rỗng là hợp lệ khi fixture không có cặp tương phản.
            await log('picker-pair-style', !!chip && set && settled() && (n === 0 || tags.every(x => x === 'Serif + Sans')), { set, pressed: document.querySelector('[data-testid=method-contrast]')?.getAttribute('aria-pressed') ?? null, tags: tags.slice(0, 6), n });
          } catch (e) { await log('picker-pair-style', false, { error: String(e && e.message || e) }); }
          const candText = [...document.querySelectorAll('[data-testid=desk-cand]')].map(li => li.textContent).join(' | ');
          const scoreLike = /(\d{1,3}\s*(%|\/\s*100|điểm|pts?|points?)\b)|\b(score|điểm)\b/i.test(candText) || !!document.querySelector('[data-testid=desk-cand] meter, [data-testid=desk-cand] progress, [data-testid*=score]');
          await log('picker-no-scores', !scoreLike, { scoreLike, sample: candText.slice(0, 160) });
          document.querySelector('[data-testid=method-contrast][aria-pressed=true]')?.click(); await settle(200); // bỏ chọn phong cách để các bước sau về mặc định
        }
        // G6: gợi ý combo từ tên combo; "Nhận cả combo" rồi Hoàn tác.
        {
          const snapDesk = () => ({ label: document.querySelector('[data-testid=combo-label]')?.textContent ?? '', filled: filled(), roles: roleNames().join('|') });
          const before = snapDesk();
          document.querySelector('[data-testid=desk-combo-suggest]')?.click();
          const bar = await wait(() => document.querySelector('[data-testid=draft-bar]'), 8000);
          const save = await wait(() => document.querySelector('[data-testid=draft-save]:not([aria-disabled=true])'), 25000);
          await log('desk-draft-opens', !!bar, { text: document.querySelector('[data-testid=draft-count]')?.textContent });
          if (!save) await log('combo-suggest-take-all', !!bar, { note: 'thư viện fixture chưa đủ để gợi ý combo', text: document.querySelector('[data-testid=draft-count]')?.textContent });
          else {
            save.click();
            const u = await wait(() => toastUndo('Combo'), 15000);
            await wait(() => { const s = snapDesk(); return s.label !== before.label || s.filled !== before.filled || s.roles !== before.roles; }, 15000);
            const after = snapDesk();
            await log('combo-suggest-take-all', !!u && (after.label !== before.label || after.filled !== before.filled || after.roles !== before.roles), { before, after, undo: !!u });
            u?.click();
            await wait(() => { const s = snapDesk(); return s.label === before.label && s.filled === before.filled; }, 15000);
            const undone = snapDesk();
            await log('combo-suggest-undo', undone.label === before.label && undone.filled === before.filled, { before, undone });
          }
          document.querySelector('[data-testid=draft-discard]')?.click();
        }
        // Esc ở Desk đóng theo tầng (bỏ nháp → bỏ xem trước → rời Desk): một lần Esc có thể chưa rời. Desk còn mở thì Thư viện bị ẩn và các bước sau đỏ lạc đề.
        let escs = 0;
        while (escs < 3 && deskEl()) { pressOn(deskEl(), 'Escape'); escs++; await wait(() => !deskEl(), 2000); }
        await log('desk-leaves-after-combo', !deskEl(), { escs });
      }
    } catch (e) { await log('khối-lỗi: gợi ý combo Nhận cả combo rồi Hoàn t', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    await unforceWin();

    // Hiển thị (A3): mở bằng nút, tắt Định dạng → nhãn trên thẻ mất mà thẻ không đổi chiều cao, Đặt lại, Esc trả focus về nút.
    try {
      const vb = () => document.querySelector('[data-testid=view-open]');
      if (vb()) {
        let focusBack = null;
        const attempt = async () => {
          vb().click();
          await wait(() => !!document.querySelector('[data-testid=view-pop]'), 5000);
          const cellH = () => document.querySelector('[role=gridcell][data-face-id]')?.getBoundingClientRect().height ?? 0;
          const h0 = cellH();
          const before = document.querySelectorAll('[data-testid=face-format]').length;
          document.querySelector('[data-field=format] input')?.click();
          await wait(() => document.querySelectorAll('[data-testid=face-format]').length === 0, 8000);
          const after = document.querySelectorAll('[data-testid=face-format]').length;
          await settle(300); // layout lưới sau khi tắt Định dạng xong trước khi đo chiều cao hàng
          const h1 = cellH();
          for (const th of ['dark', 'light']) { document.documentElement.dataset.theme = th; await settle(250); await snap('view-options-' + th); }
          document.querySelector('[data-testid=view-reset]')?.click();
          await wait(() => document.querySelectorAll('[data-testid=face-format]').length > 0, 8000);
          const tipsBefore = await dropTips('view-options');
          (document.activeElement && document.querySelector('[data-testid=view-pop]')?.contains(document.activeElement) ? document.activeElement : document.querySelector('[data-testid=view-pop]') ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          await wait(() => !document.querySelector('[data-testid=view-pop]'), 3000); // Esc đóng popover; chờ commit React khi máy tải nặng
          const ok = before > 0 && after === 0 && Math.abs(h1 - h0) < 1 && !document.querySelector('[data-testid=view-pop]'), detail = { before, after, h0, h1, popOpen: !!document.querySelector('[data-testid=view-pop]'), tipsBefore, tip: [...document.querySelectorAll('[role=tooltip]')].map(e => e.textContent), overlays: [...document.querySelectorAll('[role=dialog],[role=alertdialog],[aria-modal=true]')].map(e => (e.getAttribute('aria-label') ?? e.className)), active: document.activeElement?.outerHTML?.slice(0, 120) };
          await wait(() => document.activeElement === vb(), 1000);
          focusBack = [document.activeElement === vb(), { active: document.activeElement?.tagName + '.' + (document.activeElement?.getAttribute('data-testid') ?? '') }];
          return [ok && focusBack[0], { ...detail, focusBack: focusBack[1], viewOk: ok }];
        };
        const reset = async () => { document.querySelector('[data-testid=view-reset]')?.click(); if (document.querySelector('[data-testid=view-pop]')) vb().click(); await wait(() => !document.querySelector('[data-testid=view-pop]'), 3000); };
        const [, d] = await focusStep('view-options', attempt, reset);
        await log('view-options', d.viewOk, d);
        await log('view-options-focus-returns', focusBack[0], focusBack[1]);
      } else await log('view-options', false, 'no view-open button');
    } catch (e) { await log('khối-lỗi: Hiển thị A3 mở bằng nút bật Giấy phé', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA

    // Lưới face: hàng cuối thiếu thẻ phải cùng bề rộng và thẳng cột với hàng đủ (lỗi 0.8.1). Ép số cột đến khi có hàng thiếu.
    try {
      const grid = () => document.querySelector('[role=grid]');
      const scroller = () => document.querySelector('[data-testid=library-grid-scroller]');
      const rows = () => [...grid().querySelectorAll('[role=row]')]
        .map(r => [...r.querySelectorAll('[role=gridcell][data-face-id]')].map(c => { const b = c.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.width * 10) / 10]; }))
        .filter(r => r.length);
      let found = null; const tried = [];
      const resize = async r => { try { return await inv('glass_probe', { resize: r }); } catch (e) { return {}; } };
      const size0 = (await resize(null)).contentBounds;
      if (grid() && scroller()) {
        widths: for (const win of [null, [1400, 900], [1700, 1000]]) {
          if (win) { await resize(win); await settle(700); }
          for (const max of ['', '1000px', '820px', '640px', '1160px']) {
            grid().style.maxWidth = max; await settle(600);
            for (let i = 0; i < 3; i++) { scroller().scrollTop = scroller().scrollHeight; await settle(500); }
            const cols = Number(grid().getAttribute('aria-colcount')); const rs = rows(); const last = rs.at(-1) ?? [];
            const full = rs.filter(r => r.length === cols).at(-1);
            tried.push({ win, max, cols, last: last.length });
            if (full && last.length && last.length < cols) { found = { cols, full: full.slice(0, last.length), last }; await snap('grid-last-row'); break widths; }
          }
        }
        grid().style.maxWidth = ''; scroller().scrollTop = 0; await settle(400);
      }
      if (size0) { await resize([size0[0], size0[1]]); await settle(500); }
      await log('grid-last-row-aligned', !!found && found.last.every((c, i) => Math.abs(c[0] - found.full[i][0]) <= 1 && Math.abs(c[1] - found.full[i][1]) < 1), found ?? { tried });
    } catch (e) { await log('khối-lỗi: lưới face hàng cuối', false, String(e && e.stack || e).slice(0, 400)); }

    // Top Bar một hàng ở 1344 và 1000: tiêu đề, bộ lọc, ô tìm, Hiển thị, đổi lưới/danh sách cùng hàng, không tràn; ⌘F mở ô tìm, Esc khi trống thu lại.
    try {
      const size = [window.innerWidth, window.innerHeight];
      const win = async r => { try { await inv('glass_probe', { resize: r }); } catch (e) {} for (let k = 0; k < 24 && Math.abs(window.innerWidth - r[0]) > 2; k++) await sleep(250); await settle(500); };
      const hdr = () => document.querySelector('header.fa-topbar');
      const q = s => hdr().querySelector(s);
      const measure = () => {
        const h = hdr().getBoundingClientRect();
        const parts = ['.fa-ttl', '.fa-search', '.fa-fgroups', '[data-testid=view-open]', '.fa-seg'].map(s => q(s).getBoundingClientRect());
        const mid = r => (r.top + r.bottom) / 2;
        const shown = [...q('.fa-fgroups').querySelectorAll('button')].filter(b => !b.closest('[data-out]'));
        const fg = parts[2];
        const lastRight = Math.max(...shown.map(b => b.getBoundingClientRect().right));
        return { width: window.innerWidth, height: Math.round(h.height), oneRow: parts.every(r => Math.abs(mid(r) - mid(parts[0])) < 6), inside: parts[4].right <= h.right + 1,
          barFits: shown.every(b => b.getBoundingClientRect().right <= fg.right + 1), shown: shown.map(b => b.dataset.group ?? b.dataset.testid), search: Math.round(parts[1].width),
          // Cụm tìm + lọc dồn sang phải: sát vạch trước View, xa tiêu đề; thứ tự tìm rồi mới tới nhóm lọc.
          toView: Math.round(parts[3].left - lastRight), fromTitle: Math.round(parts[1].left - parts[0].right), compact: !!q('.fa-tools').dataset.compact,
          ordered: parts[1].right <= shown[0].getBoundingClientRect().left + 1 };
      };
      document.querySelector('[data-nav-id=all]')?.click(); await wait(() => cells().length > 0, 8000);
      await clearChips();
      // Đóng khung chi tiết còn mở từ bước trước: ở 1000 nó chiếm nửa cột chính và thanh lọc gộp (đúng thiết kế, không phải thứ đang kiểm).
      document.querySelector('.fa-panel-close')?.click();
      document.activeElement?.blur?.(); await settle(300);
      await addFilter('class');
      (await wait(() => pop()?.querySelector('[data-testid^=class-facet-]'), 8000))?.click();
      await wait(() => !!chipOf('class'), 8000); await closePop(); document.activeElement?.blur?.();
      for (const w of [1344, 1000]) {
        await win([w, 756]);
        const m = measure();
        await fontsReady(); await snap('topbar-one-row-' + w);
        await log('topbar-one-row-' + w, Math.abs(m.width - w) <= 2 && m.height <= 56 && m.oneRow && m.inside && m.barFits && m.ordered && m.toView <= 40 && m.search <= 80 && (w < 1344 || !m.compact) && m.shown.includes('filter-clear-all'), m);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', metaKey: true, bubbles: true, cancelable: true }));
        const opened = !!(await wait(() => document.activeElement === q('.fa-search input') && q('.fa-search').getBoundingClientRect().width > 100, 5000));
        const focus = { active: document.activeElement === q('.fa-search input'), open: q('.fa-search').dataset.open, windowFocused: document.hasFocus() };
        await settle(300);
        const o = measure();
        await snap('topbar-search-' + w);
        await dropTips('topbar-search');
        q('.fa-search input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        const collapsed = !!(await wait(() => q('.fa-search').getBoundingClientRect().width <= 80, 5000));
        await log('topbar-search-shortcut-' + w, opened && collapsed && o.oneRow && o.inside && o.barFits, { opened, collapsed, focus, ...o });
      }
      await clearChips();
      // Popover Giải phẫu (nhóm riêng): khối chip không được tràn mép phải ở cả hai cỡ.
      for (const w of [1344, 1000]) {
        await win([w, 756]);
        q('[data-group=anatomy]').click(); // Giải phẫu là nhóm riêng từ 0.9.2 (không còn trong Properties)
        const chips = await wait(() => { const c = [...document.querySelectorAll('[data-testid=group-popover] .fa-anat-chip')]; return c.length >= 30 ? c : null; }, 8000);
        await settle(600);
        const p = document.querySelector('[data-testid=group-popover]'); const right = p?.getBoundingClientRect().right ?? 0;
        const over = chips ? Math.round(Math.max(...chips.map(c => c.getBoundingClientRect().right)) - right) : null;
        await fontsReady(); await snap('properties-anatomy-' + w);
        await log('properties-anatomy-not-clipped-' + w, !!chips && over <= 0 && p.scrollWidth <= p.clientWidth + 1 && right <= window.innerWidth, { over, scroll: p?.scrollWidth, client: p?.clientWidth, right: Math.round(right), width: window.innerWidth });
        await closePop();
      }
      await win(size);
    } catch (e) { await log('khối-lỗi: Top Bar một hàng', false, String(e && e.stack || e).slice(0, 400)); }

    // Menu chuột phải Sidebar (C6): mở trên "Gần đây" không đổi view; Esc đóng và trả focus.
    try {
      await forceWin();
      const nav = [...document.querySelectorAll('[data-testid=sidebar] .fa-nav')].find(b => /Gần đây/.test(b.textContent));
      if (nav) {
        await reveal(nav);
        const viewBefore = document.querySelector('[data-testid=sidebar] .fa-nav[aria-current=true]')?.textContent;
        const r = nav.getBoundingClientRect();
        nav.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 }));
        await wait(() => !!document.querySelector('[role=menu]'), 5000);
        await wait(() => nav.dataset.context === 'true', 3000);
        const opened = !!document.querySelector('[role=menu]') && nav.dataset.context === 'true';
        const menuLabel = document.querySelector('[role=menu]')?.getAttribute('aria-label') ?? null;
        await snap('sidebar-context-menu');
        // Tooltip còn hiện (sót từ bước trước) bắt Esc ở pha capture và chặn luôn: đúng thiết kế "Esc đầu tiên chỉ đóng tooltip". Đóng nó trước, rồi mới thử Esc của menu.
        const tipsBefore = [...document.querySelectorAll('[role=tooltip]')].map(t => t.textContent.trim().slice(0, 40));
        if (tipsBefore.length) {
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          await wait(() => !document.querySelector('[role=tooltip]'), 3000);
        }
        await log('sidebar-context-menu-tooltips', true, { tipsBefore, menuStillOpen: !!document.querySelector('[role=menu]') });
        (document.querySelector('[role=menu]') ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        // Đóng menu và trả focus xảy ra bất đồng bộ (máy tải nặng có thể trễ): chờ điều kiện, không đọc ngay.
        const closed = !!(await wait(() => !document.querySelector('[role=menu]'), 3000)); const menusAfter = [...document.querySelectorAll('[role=menu]')].map(m => (m.getAttribute('aria-label') ?? '') + '|' + String(m.className).slice(0, 30));
        const focused = !!(await wait(() => document.activeElement === nav, 3000));
        const sameView = !!(await wait(() => document.querySelector('[data-testid=sidebar] .fa-nav[aria-current=true]')?.textContent === viewBefore, 3000));
        const viewAfter = document.querySelector('[data-testid=sidebar] .fa-nav[aria-current=true]')?.textContent;
        await log('sidebar-context-menu', opened && closed && sameView && focused, { opened, closed, focused, sameView, menusAfter, tipsBefore, hasFocus: document.hasFocus(), menuLabel, viewBefore, viewAfter, context: nav.dataset.context ?? null, active: document.activeElement?.tagName + '.' + (document.activeElement?.className ?? '') });
      } else await log('sidebar-context-menu', false, 'no Gần đây item');
    } catch (e) { await log('khối-lỗi: Menu chuột phải Sidebar C6 mở trên G', false, String(e && e.stack || e).slice(0, 400)); } // một khối lỗi không làm dừng cả lượt QA
    await unforceWin();

    // Library (thay B7 Organized Library): Cài đặt ▸ Library hiện đường dẫn + số font khớp library_status; sao chép/di chuyển không chạy ở đây.
    try {
      const st = await inv('library_status', {});
      document.querySelector('button[aria-label="Cài đặt"]')?.click();
      await wait(() => document.querySelector('.fa-set-nav button'), 8000);
      [...document.querySelectorAll('.fa-set-nav button')].find(b => /(Thư viện|Library)/.test(b.textContent))?.click();
      const panel = await wait(() => document.querySelector('[data-testid=library-settings]'), 10000);
      const pathEl = await wait(() => document.querySelector('[data-testid=lib-path]'), 10000);
      const pathOk = !!pathEl && !!st.path && pathEl.textContent.trim() === st.path;
      const noB7 = !document.querySelector('[data-testid=organized-panel]');
      await settle(200); await snap('library-settings');
      await log('organized-library', !!st && !!st.path && st.writable !== false && !!panel && pathOk && noB7 && !!document.querySelector('[data-testid=lib-move]'), { path: st.path, writable: st.writable, fontCount: st.fontCount, panel: !!panel, pathOk, noB7 });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    } catch (e) { await log('organized-library', false, String(e && e.stack || e).slice(0, 400)); }

    // G7/G7b — «Giữ cả hai» cho cặp variable↔static trùng PostScript (fixture OFL thật: roboto.ttf static ở A + roboto_vf.ttf ở H, cùng "RobotoFAQA-Regular" (tên đã đổi, xem patch_font_names.py)).
    // Bật static trước → bật VF qua giao diện → hộp thoại cặp VF↔static → "Giữ cả hai" → bản sao "Roboto FAQA VF" bật cùng static, VF gốc không bật và không bị sửa.
    // Dọn: tắt hết, gỡ nguồn H. Bản sao đổi tên nằm trong thư mục dữ liệu QA tạm (nguồn ẩn 'derived'); chưa có lệnh xoá bản sao nên nó bị bỏ cùng thư mục tạm.
    try {
      const actOn = async () => (await inv('activation_state', {})).filter(x => x.state === 'active');
      const mkq = (text, variable, sourceIds) => ({ text, vi: null, license: [], variable, italic: null, sourceIds, favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 50, axisFilters: [], rawAxisRanges: [], hard: [], faceKeys: null, classes: [], subclasses: [], traits: [] });
      const keyOf = r => ({ hashHex: r.hashHex ?? r.hash_hex, faceIndex: r.faceIndex ?? r.face_index ?? 0 });
      const prog = '__CHANNEL__:' + T.transformCallback(() => {});
      const srcByDir = async d => (await inv('list_sources', {})).find(x => (x.path ?? '').replace(/\/+$/, '').endsWith('/' + d));
      let srcA = null; for (let i = 0; i < 40 && !srcA; i++) { srcA = await srcByDir('A'); if (!srcA) await sleep(250); }
      await inv('add_source', { path: '__QA_DIR__/H' });
      let srcH = null; for (let i = 0; i < 60 && !srcH; i++) { srcH = await srcByDir('H'); if (!srcH) await sleep(250); }
      const findRow = async (q, pred) => { for (let i = 0; i < 80; i++) { const r = ((await inv('query_faces', { q })).items || []).find(pred); if (r) return r; await sleep(250); } return null; };
      const stRow = await findRow(mkq('Roboto', false, srcA ? [srcA.id] : []), r => !r.isVariable && r.family === 'Roboto FAQA' && /Regular/.test(r.subfamily ?? 'Regular'));
      const vfRow = srcH ? await findRow(mkq('Roboto', true, [srcH.id]), r => r.isVariable) : null;
      await log('keep-both-fixtures', !!stRow && !!vfRow && stRow.hashHex !== vfRow.hashHex, { static: !!stRow, vf: !!vfRow });
      if (stRow && vfRow) {
        const base = (await actOn()).length;
        await inv('activation_activate', { faces: [keyOf(stRow)], scope: null, proceed: false, onProgress: prog });
        for (let i = 0; i < 60 && !(await actOn()).some(x => x.hashHex === stRow.hashHex); i++) await sleep(250);
        // Mở nguồn H, chọn VF, bật bằng công tắc ở panel Active (đường thật của người dùng).
        [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => /^H\d*$/.test(b.textContent.trim()))?.click();
        await wait(() => cells().length > 0 && cells().length < 5, 15000);
        (await wait(() => cells()[0], 10000))?.click();
        // Chờ công tắc dùng được (hết aria-disabled: panel đã tải face) như người dùng chờ panel; ghi lúc nó sẵn sàng. Điều kiện đạt không đổi.
        const tSel = performance.now();
        const swSel = '[data-testid=active-row] [data-testid=active-switch]';
        let sw = await wait(() => document.querySelector('aside.fa-panel ' + swSel), 10000);
        const swEnabled = await wait(() => { const n = document.querySelector('aside.fa-panel ' + swSel); if (n && n.isConnected && n.getAttribute('aria-disabled') !== 'true') { sw = n; return n; } return null; }, 15000);
        const enabledMs = swEnabled ? Math.round(performance.now() - tSel) : null;
        const swState = n => n ? { connected: n.isConnected, disabled: n.getAttribute('aria-disabled'), on: n.getAttribute('aria-checked'), avail: n.closest('[data-testid=active-row]')?.getAttribute('data-available') ?? null, status: (document.querySelector('aside.fa-panel [data-testid=active-status]')?.textContent ?? '').trim().slice(0, 80) } : null;
        const pre = swState(sw);
        const tClick = performance.now();
        sw?.click();
        const dlg = await wait(() => document.querySelector('[role=dialog].fa-conf'), 20000);
        const dlgMs = dlg ? Math.round(performance.now() - tClick) : null;
        const opts = await wait(() => dlg?.querySelector('[data-testid=vf-pair-options]'), 8000);
        const radios = opts ? [...opts.querySelectorAll('input[type=radio]')] : [];
        const bothR = radios.find(r => /Giữ cả hai|Keep both/.test(r.closest('label')?.textContent ?? ''));
        await log('keep-both-dialog', !!dlg && !!opts && radios.length >= 2 && !!bothR && !bothR.disabled && /Giữ cả hai|Keep both/.test(opts.textContent), { radios: radios.length, both: !!bothR, disabled: bothR?.disabled ?? null, sw: !!sw, swOn: sw?.getAttribute('aria-checked') ?? null, dlg: !!dlg, dlgMs, cells: cells().length, anyDialog: document.querySelector('[role=dialog]')?.getAttribute('aria-label') ?? null, at: Math.round(Date.now() / 1000) });
        if (!dlg) {
          // Chẩn đoán (không đổi điều kiện đạt): công tắc bị tắt/thay nút/đã có sẵn do bên khác? Font VF đang ở trạng thái nào?
          const swNow = document.querySelector('aside.fa-panel [data-testid=active-row] [data-testid=active-switch]');
          let vfAct = null; try { vfAct = (await actOn()).filter(x => x.hashHex === vfRow.hashHex || x.hashHex === stRow.hashHex).map(x => x.hashHex === vfRow.hashHex ? 'vf' : 'static'); } catch (e) { vfAct = String(e && e.message || e); }
          await log('keep-both-diag', false, { appBug: !!pre && pre.disabled !== 'true' && pre.connected && pre.avail === null && swEnabled ? 'công tắc đã bật được mà bấm không ra hộp thoại: lỗi app' : 'công tắc chưa dùng được lúc bấm: kịch bản/tải', enabledMs, pre, now: swState(swNow), sameNode: swNow === sw, vfAct, selected: document.querySelectorAll('[aria-selected=true], [data-selected=true]').length, cells: cells().length, panel: !!document.querySelector('aside.fa-panel'), at: Math.round(Date.now() / 1000) });
        } else await log('env-timing', true, { step: 'keep-both-pre', pre, at: Math.round(Date.now() / 1000) });
        // Ghi cả khi đạt: thời gian từ lúc bấm tới khi có hộp thoại, để so giữa các lượt.
        await log('env-timing', true, { step: 'keep-both-dialog', enabledMs, dlgMs, at: Math.round(Date.now() / 1000) });
        bothR?.click();
        await wait(() => document.querySelector('[data-testid=vf-both-warning]'), 5000);
        btn('Tiếp tục', dlg)?.click();
        await wait(() => !document.querySelector('[role=dialog].fa-conf'), 20000);
        // Bản sao bật cùng static: đúng hai font bật hơn lúc đầu (static + bản sao), VF gốc không bật.
        let two = await actOn(); for (let i = 0; i < 80 && two.length < base + 2; i++) { await sleep(250); two = await actOn(); }
        const copyRow = await findRow(mkq('Roboto FAQA VF', null, []), r => r.family === 'Roboto FAQA VF');
        const actNow = await actOn();
        const copyOn = !!copyRow && actNow.some(x => x.hashHex === copyRow.hashHex);
        const staticOn = actNow.some(x => x.hashHex === stRow.hashHex);
        const vfOn = actNow.some(x => x.hashHex === vfRow.hashHex);
        await log('keep-both-copy-on-with-static', copyOn && staticOn && !vfOn && actNow.length === base + 2, { copy: !!copyRow, copyOn, staticOn, vfOn, active: actNow.length, base, two: two.length });
        // VF gốc không đổi: vẫn là font Variable thường (không phải bản sao), cùng hash, vẫn nằm ở nguồn H; bản sao truy được về gốc.
        const dv = await inv('get_face', { face: keyOf(vfRow), lang: 'vi' });
        const dc = copyRow ? await inv('get_face', { face: keyOf(copyRow), lang: 'vi' }) : null;
        const inH = ((await inv('query_faces', { q: mkq('Roboto', true, srcH ? [srcH.id] : []) })).items || []).filter(r => r.hashHex === vfRow.hashHex).length;
        await log('keep-both-original-untouched', dv.row.hashHex === vfRow.hashHex && dv.row.isVariable && dv.row.family === 'Roboto FAQA' && dv.derivedFrom === null && inH === 1 && !!dc && !!dc.derivedFrom && /Roboto/.test(dc.derivedFrom.name) && dc.derivedFrom.faceKey.hashHex === vfRow.hashHex, { origFamily: dv.row.family, derived: dv.derivedFrom, inH, copyFrom: dc?.derivedFrom?.name ?? null });
      }
      // Dọn: tắt hết (không để font bật cho các bước sau) và gỡ nguồn H.
      await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
      let left = -1; for (let i = 0; i < 60 && left !== 0; i++) { left = (await actOn()).length; if (left !== 0) await sleep(250); }
      if (srcH) { try { await inv('remove_source', { sourceId: srcH.id }); } catch (e) { await log('keep-both-teardown-source', false, String(e && e.message || e)); } }
      await log('keep-both-clean', left === 0, { left });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    } catch (e) { await log('khối-lỗi: Giữ cả hai G7b', false, (e && e.stack) ? String(e.stack).slice(0, 400) : (() => { try { return JSON.stringify(e).slice(0, 400); } catch { return String(e); } })()); }

    // LÝ DO BẬT (L5): Desk "Bật tất cả font" → màn "Đang bật" có huy hiệu «Case …» trên thẻ → Desk "Tắt cả Case" → hết lý do Case.
    try {
      const actOnR = async () => (await inv('activation_state', {})).filter(x => x.state === 'active');
      const sidebarBtn = re => [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => re.test(b.textContent.trim()));
      const openDeskR = async () => {
        sidebarBtn(/^Tất cả/)?.click();
        await wait(() => cells().length >= 10, 15000);
        (await wait(() => cells().find(c => /Playfair Display/.test(c.textContent)), 10000))?.click();
        (await wait(() => document.querySelector('aside.fa-panel [role=tab][aria-label="Ghép cặp"]'), 8000))?.click();
        (await wait(() => document.querySelector('[data-testid=open-desk]'), 15000))?.click();
        return wait(() => document.querySelector('[data-testid=pairing-desk]'), 15000);
      };
      const leaveDeskR = async () => { document.querySelector('[data-testid=desk-back]')?.click(); await wait(() => !document.querySelector('[data-testid=pairing-desk]'), 8000); };
      const baseR = (await actOnR()).length;
      let deskR = await openDeskR();
      await wait(() => document.querySelector('[data-testid=desk-activate-all]'), 10000);
      document.querySelector('[data-testid=desk-activate-all]')?.click();
      let stR = await actOnR(); for (let i = 0; i < 60 && stR.length <= baseR; i++) { await sleep(250); stR = await actOnR(); }
      const caseOn = stR.filter(x => (x.reasons || []).some(r => r.kind === 'case'));
      await log('reason-case-activated', !!deskR && caseOn.length > 0 && caseOn.every(x => (x.reasonNames || []).length === (x.reasons || []).length), { n: caseOn.length, base: baseR });
      await leaveDeskR();
      sidebarBtn(/^Đang bật/)?.click();
      await wait(() => cells().length > 0 && document.querySelector('[data-testid=cell-reason]'), 15000);
      const badges = [...document.querySelectorAll('[data-testid=cell-reason]')].map(x => x.textContent.trim());
      await settle(200); await snap('active-reason-badge');
      await log('reason-badge-case', badges.some(x => /^Pairing /.test(x)) && badges.length === cells().length, { badges: badges.slice(0, 4), cells: cells().length });
      deskR = await openDeskR();
      await wait(() => document.querySelector('[data-testid=desk-deactivate-all]'), 10000);
      document.querySelector('[data-testid=desk-deactivate-all]')?.click();
      let st2 = await actOnR(); for (let i = 0; i < 60 && st2.some(x => (x.reasons || []).some(r => r.kind === 'case')); i++) { await sleep(250); st2 = await actOnR(); }
      const caseLeft = st2.filter(x => (x.reasons || []).some(r => r.kind === 'case')).length;
      const keptNote = !!document.querySelector('[data-testid=desk-kept-other]');
      await log('reason-deactivate-case', !!deskR && caseLeft === 0 && (st2.length === baseR || keptNote), { caseLeft, active: st2.length, base: baseR, keptNote });
      await leaveDeskR();
      await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
      let l2 = -1; for (let i = 0; i < 60 && l2 !== 0; i++) { l2 = (await actOnR()).length; if (l2 !== 0) await sleep(250); }
      sidebarBtn(/^Tất cả/)?.click();
    } catch (e) { await log('khối-lỗi: Lý do bật L5', false, String(e && e.stack || e).slice(0, 400)); }

    // Beta.3: quét lại nguồn đang theo dõi (giống font cloud vừa tải xong) → lưới làm tươi tại chỗ: không về 0 thẻ, không dựng lại.
    try {
      const sideAll = [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => /^Tất cả/.test(b.textContent.trim()));
      sideAll?.click();
      await wait(() => cells().length > 0, 15000);
      const scrollerBefore = document.querySelector('[data-testid=library-grid-scroller]');
      const before = cells().length; let minCells = before, sampled = 0;
      const sampler = setInterval(() => { const c = cells().length; sampled++; if (c < minCells) minCells = c; }, 25);
      await inv('rescan_sources', { sourceIds: null });
      await sleep(600); // cho sự kiện queued/progress/finished/idle chạy qua các lần bump
      for (let i = 0; i < 120 && (await inv('scan_status', {})).running; i++) await sleep(250);
      await sleep(1800); // quá một nhịp throttle của bump cuối
      clearInterval(sampler);
      const scrollerAfter = document.querySelector('[data-testid=library-grid-scroller]');
      await log('scan-bump-no-blank', before > 0 && minCells > 0 && cells().length > 0 && scrollerBefore === scrollerAfter, { before, minCells, after: cells().length, sampled, sameScroller: scrollerBefore === scrollerAfter });
    } catch (e) { await log('khối-lỗi: scan-bump', false, String(e && e.stack || e).slice(0, 400)); }

    // AI BẬT/TẮT FONT (MCP v2 M2): công tắc ai_mcp_activate (mặc định BẬT), toast Hoàn tác 30 s, nhật ký. Lệnh AI đi qua socket mcp.sock của app QA bằng
    // client thử (ai_client.py, chạy bởi cầu nối ai_watch.py trong run.sh: trang không mở được socket Unix). Chỉ dữ liệu QA tạm + fixture A, không ~/Library/Fonts, không cấu hình AI thật.
    try {
      const aiDir = '__QA_DIR__';
      let aiSeq = 0;
      const aiReq = async spec => { const id = String(++aiSeq); await inv('set_setting', { key: 'ui.qareq.ai.' + id, value: JSON.stringify(spec) }); let r = null; for (let i = 0; i < 160 && !r; i++) { r = await inv('get_setting', { key: 'ui.qaack.ai.' + id }); if (!r) await sleep(250); } return r ? JSON.parse(r) : { ok: false, code: 'no-ack (ai_watch không chạy?)' }; };
      const activeHashes = async () => new Set((await inv('activation_state', {})).filter(x => x.state === 'active').map(x => x.hashHex));
      const logTotal = async () => (await inv('list_ai_log', { offset: 0, limit: 50 })).total;
      const toastOf = re => [...document.querySelectorAll('.fa-toast')].find(x => re.test(x.textContent));
      const goAi = async () => { document.querySelector('button[aria-label="Cài đặt"]')?.click(); await wait(() => document.querySelector('[data-testid=settings]')); [...document.querySelectorAll('.fa-set-nav button')].find(b => b.textContent.trim().startsWith('Kết nối AI'))?.click(); return await wait(() => document.querySelector('[data-testid=ai-activate]'), 10000); };
      const FILES = [aiDir + '/A/roboto.ttf', aiDir + '/A/open_sans.ttf'];
      await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
      for (let i = 0; i < 60 && (await activeHashes()).size; i++) await sleep(250);
      await inv('clear_ai_log', {});

      // 1. Mặc định BẬT.
      const box = await goAi(); const sw = () => document.querySelector('[data-testid=ai-activate-switch]');
      await wait(() => sw(), 5000);
      const s0 = await inv('get_settings', {});
      await log('ai-act-default-on', !!box && sw()?.getAttribute('aria-checked') === 'true' && s0.aiMcpActivate !== false && (await logTotal()) === 0, { checked: sw()?.getAttribute('aria-checked'), setting: s0.aiMcpActivate });
      await snap('ai-act-settings');

      // 2. AI bật 2 font → toast + Hoàn tác, font thật sự bật, nhật ký +1.
      const r1 = await aiReq({ action: 'activate', app: 'QA AI', files: FILES, scope: 'session' });
      const t1 = await wait(() => toastOf(/QA AI vừa bật 2 font/), 12000);
      const undoBtn = t1 && [...t1.querySelectorAll('button')].find(b => b.textContent.trim() === 'Hoàn tác');
      const act1 = await activeHashes(); const hashes = (r1.outcome?.done ?? []).map(f => f.hashHex);
      await snap('ai-act-toast');
      await log('ai-act-activate-toast', r1.ok === true && hashes.length === 2 && !!t1 && !!undoBtn && hashes.every(h => act1.has(h)) && (await logTotal()) === 1, { r1: { ok: r1.ok, code: r1.code, done: hashes.length }, toast: t1?.textContent, undoBtn: !!undoBtn, active: act1.size });
      const secs = r1.outcome ? r1.outcome.undoUntil - Math.floor(Date.now() / 1000) : -1;
      await log('ai-act-undo-window-30s', secs > 20 && secs <= 30, { secs });

      // 3. Nhật ký trong Cài đặt có dòng đó; Hoàn tác trên toast → font tắt, dòng thành "đã hoàn tác".
      // Nhật ký đang mở phải tự làm mới khi AI vừa bật font (sự kiện ai-activation); nếu không, các bước sau mở lại bảng để vẫn kiểm được phần còn lại.
      const reopenAi = async () => { [...document.querySelectorAll('.fa-set-nav button')].find(b => b.textContent.trim() === 'Dữ liệu')?.click(); await sleep(300); [...document.querySelectorAll('.fa-set-nav button')].find(b => b.textContent.trim().startsWith('Kết nối AI'))?.click(); return await wait(() => document.querySelector('[data-testid=ai-activate]'), 10000); };
      let row1 = await wait(() => document.querySelector('[data-testid=ai-log-row]'), 5000);
      await log('ai-act-log-live-refresh', !!row1, { note: 'Nhật ký đang mở không tự cập nhật khi có lần bật mới (chỉ nạp khi mở bảng)' });
      if (!row1) { await reopenAi(); row1 = await wait(() => document.querySelector('[data-testid=ai-log-row]'), 8000); }
      await snap('ai-act-log');
      undoBtn?.click();
      let act2 = act1; for (let i = 0; i < 60 && hashes.some(h => act2.has(h)); i++) { await sleep(250); act2 = await activeHashes(); }
      const e1 = (await inv('list_ai_log', { offset: 0, limit: 5 })).entries[0];
      await log('ai-act-undo-toast', !!row1 && /QA AI/.test(row1.textContent) && hashes.every(h => !act2.has(h)) && e1?.undone === true && e1?.canUndo === false, { row: row1?.textContent.slice(0, 80), stillActive: hashes.filter(h => act2.has(h)).length, undone: e1?.undone });
      let again = null; try { await inv('undo_ai_activation', { logId: e1.id }); } catch (e) { again = e && (e.code || e.message || String(e)); }
      await log('ai-act-undo-twice-refused', again === 'already_undone', { again });

      // 4. AI tắt 1 font (đã bật trước) → toast "vừa tắt 1 font"; Hoàn tác từ Nhật ký (không từ toast) bật lại.
      const one = [FILES[0]];
      const ra = await aiReq({ action: 'activate', app: 'QA AI', files: one, scope: 'session' });
      await wait(() => toastOf(/vừa bật 1 font/), 12000);
      const rd = await aiReq({ action: 'deactivate', app: 'QA AI', files: one });
      const t2 = await wait(() => toastOf(/QA AI vừa tắt 1 font/), 12000);
      const actD = await activeHashes();
      await log('ai-act-deactivate-toast', ra.ok === true && rd.ok === true && !!t2 && (rd.outcome?.done ?? []).length === 1 && !actD.has(rd.outcome.done[0].hashHex), { ra: ra.code, rd: rd.code, toast: t2?.textContent });
      await reopenAi(); await wait(() => document.querySelector('[data-testid=ai-log-row]'), 8000);
      const rows = [...document.querySelectorAll('[data-testid=ai-log-row] [data-testid=ai-log-undo]')];
      rows[0]?.click();   // hàng mới nhất = lần tắt
      let actU = actD; for (let i = 0; i < 60 && !actU.has(rd.outcome?.done?.[0]?.hashHex); i++) { await sleep(250); actU = await activeHashes(); }
      await log('ai-act-undo-from-log', rows.length > 0 && actU.has(rd.outcome?.done?.[0]?.hashHex), { undoButtons: rows.length });

      // 5. Tắt công tắc trên giao diện: AI bị từ chối (mã ai_activate_disabled), không đổi font, không thêm dòng nhật ký.
      await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
      for (let i = 0; i < 60 && (await activeHashes()).size; i++) await sleep(250);
      for (const x of [...document.querySelectorAll('.fa-toast button[aria-label]')]) x.click();   // toast cũ (cửa sổ hoàn tác 30 s) không được lẫn vào phép kiểm 'không có toast mới'
      await sleep(300);
      const totalBefore = await logTotal();
      sw()?.click();
      let s1 = s0; for (let i = 0; i < 40 && s1.aiMcpActivate !== false; i++) { await sleep(250); s1 = await inv('get_settings', {}); }
      const rOff = await aiReq({ action: 'activate', app: 'QA AI', files: FILES, scope: 'session' });
      await sleep(600);
      await snap('ai-act-switch-off');
      await log('ai-act-switch-off-refuses', sw()?.getAttribute('aria-checked') === 'false' && s1.aiMcpActivate === false && rOff.ok === false && rOff.code === 'ai_activate_disabled' && (await activeHashes()).size === 0 && (await logTotal()) === totalBefore && !toastOf(/QA AI vừa bật/), { aria: sw()?.getAttribute('aria-checked'), setting: s1.aiMcpActivate, code: rOff.code, active: (await activeHashes()).size, logBefore: totalBefore, logAfter: await logTotal(), toast: toastOf(/QA AI vừa bật/)?.textContent.slice(0, 80) ?? null, frames: await frames() });
      sw()?.click();
      let s2 = s1; for (let i = 0; i < 40 && s2.aiMcpActivate === false; i++) { await sleep(250); s2 = await inv('get_settings', {}); }
      const rOn = await aiReq({ action: 'activate', app: 'QA AI', files: one, scope: 'session' });
      await log('ai-act-switch-back-on', s2.aiMcpActivate !== false && rOn.ok === true && (rOn.outcome?.done ?? []).length === 1, { setting: s2.aiMcpActivate, code: rOn.code });

      // 6. Tham số xấu: file lạ → client báo trước khi gửi; lệnh thật vẫn đúng. Dọn: tắt hết, xoá nhật ký, không để font bật cho bước sau.
      const rBad = await aiReq({ action: 'activate', app: 'QA AI', files: [aiDir + '/A/không-có.ttf'], scope: 'session' });
      await log('ai-act-unknown-file', rBad.ok === false && rBad.code === 'client_unknown_file', { rBad });
      await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
      let left = -1; for (let i = 0; i < 60 && left !== 0; i++) { left = (await activeHashes()).size; if (left !== 0) await sleep(250); }
      await inv('clear_ai_log', {});
      await log('ai-act-clean', left === 0, { left });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    } catch (e) { await log('khối-lỗi: AI bật/tắt font', false, String(e && e.stack || e).slice(0, 400)); }

    // AI NHẬN ĐƯỜNG DẪN / FILE FONT (MCP v2 feat/mcp-share): hai công tắc ai_mcp_paths / ai_mcp_files (mặc định TẮT), cảnh báo giấy phép một lần, nhật ký gửi,
    // font nguồn Adobe không bao giờ gửi, hộp xác nhận xoá nhật ký. AI thật = `app --mcp` (stdio) của chính bản debug QA, chạy bởi cầu nối ai_watch.py → ai_mcp.py.
    // Font "Adobe" là nguồn adobe_fonts GIẢ gắn tạm vào dòng vị trí của fixture trong dữ liệu QA (trả lại ngay sau lệnh). Chỉ dữ liệu QA tạm + fixture A.
    try {
      const sfDir = '__QA_DIR__';
      let sfSeq = 0;
      const sfReq = async spec => { const id = 'sf' + (++sfSeq); await inv('set_setting', { key: 'ui.qareq.ai.' + id, value: JSON.stringify(spec) }); let r = null; for (let i = 0; i < 480 && !r; i++) { r = await inv('get_setting', { key: 'ui.qaack.ai.' + id }); if (!r) await sleep(250); } return r ? JSON.parse(r) : { ok: false, code: 'no-ack (ai_watch không chạy?)' }; };
      const shareLog = async () => await inv('list_ai_share_log', { limit: 50 });
      const sfGo = async () => { document.querySelector('[data-testid=settings]') || document.querySelector('button[aria-label="Cài đặt"]')?.click(); await wait(() => document.querySelector('[data-testid=settings]')); [...document.querySelectorAll('.fa-set-nav button')].find(b => b.textContent.trim() === 'Dữ liệu')?.click(); await sleep(300); [...document.querySelectorAll('.fa-set-nav button')].find(b => b.textContent.trim().startsWith('Kết nối AI'))?.click(); return await wait(() => document.querySelector('[data-testid=ai-sharefiles]'), 10000); };
      const swP = () => document.querySelector('[data-testid=ai-sf-paths-switch]'), swF = () => document.querySelector('[data-testid=ai-sf-files-switch]');
      const aria = el => el?.getAttribute('aria-checked');
      const waitSet = async (k, v) => { let s = await inv('get_settings', {}); for (let i = 0; i < 40 && s[k] !== v; i++) { await sleep(250); s = await inv('get_settings', {}); } return s; };
      const FIX = sfDir + '/A/roboto.ttf', FIX2 = sfDir + '/A/open_sans.ttf';
      await inv('set_setting', { key: 'ui.ai.share_notice_ack', value: '0' });
      await inv('clear_ai_log', {});
      await sfGo();

      // 1. Mặc định TẮT cả hai; có ghi chú Adobe, mục giới hạn, nhật ký gửi trống.
      const s0 = await inv('get_settings', {});
      await log('ai-sf-default-off', aria(swP()) === 'false' && aria(swF()) === 'false' && s0.aiMcpPaths === false && s0.aiMcpFiles === false && !!document.querySelector('[data-testid=ai-sf-adobe]') && !!document.querySelector('[data-testid=ai-sf-limits]') && !!document.querySelector('[data-testid=ai-sf-log]') && (await shareLog()).length === 0, { paths: aria(swP()), files: aria(swF()), s: [s0.aiMcpPaths, s0.aiMcpFiles], adobeNote: !!document.querySelector('[data-testid=ai-sf-adobe]'), limits: !!document.querySelector('[data-testid=ai-sf-limits]') });
      await snap('ai-sf-settings');

      // 2. Đang tắt: AI gọi get_font_path / get_font_file đều bị từ chối, nhật ký không đổi.
      const o1 = await sfReq({ mcp: 'get_font_path', app: 'QA AI', file: FIX });
      const o2 = await sfReq({ mcp: 'get_font_file', app: 'QA AI', file: FIX });
      await log('ai-sf-refused-when-off', o1.ok === false && o1.code === 'font_path_disabled' && o2.ok === false && o2.code === 'font_file_disabled' && (await shareLog()).length === 0, { path: o1, file: o2 });

      // 3. Bật lần đầu: hộp cảnh báo giấy phép. Huỷ → vẫn tắt, chưa ghi "đã đọc". Bật lại + xác nhận → bật, ghi "đã đọc"; công tắc thứ hai bật không hỏi lại.
      swP().click();
      const warn1 = await wait(() => document.querySelector('[data-testid=ai-sf-warn]'), 5000);
      await snap('ai-sf-warn');
      document.querySelector('[data-testid=ai-sf-cancel]')?.click(); await sleep(400);
      const sCancel = await inv('get_settings', {}); const ackCancel = await inv('get_setting', { key: 'ui.ai.share_notice_ack' });
      swP().click();
      const warn2 = await wait(() => document.querySelector('[data-testid=ai-sf-warn]'), 5000);
      document.querySelector('[data-testid=ai-sf-confirm]')?.click();
      const sOn = await waitSet('aiMcpPaths', true); const ackOn = await inv('get_setting', { key: 'ui.ai.share_notice_ack' });
      swF().click(); await sleep(500);
      const warn3 = document.querySelector('[data-testid=ai-sf-warn]');
      const sBoth = await waitSet('aiMcpFiles', true);
      await log('ai-sf-warn-once', !!warn1 && !!warn2 && !warn3 && sCancel.aiMcpPaths === false && ackCancel !== '1' && sOn.aiMcpPaths === true && ackOn === '1' && sBoth.aiMcpFiles === true && aria(swP()) === 'true' && aria(swF()) === 'true', { warn1: !!warn1, warn2: !!warn2, warn3: !!warn3, afterCancel: sCancel.aiMcpPaths, ackCancel, ackOn, files: sBoth.aiMcpFiles });

      // 4. Gửi ĐƯỜNG DẪN fixture (roboto.ttf có bản sao cùng nội dung C/roboto_copy.ttf: AI nhận một trong hai vị trí): AI nhận đúng đường dẫn, nhật ký +1 (loại path).
      const p1 = await sfReq({ mcp: 'get_font_path', app: 'QA AI', file: FIX });
      const l1 = await shareLog();
      await log('ai-sf-path-send', p1.ok === true && typeof p1.path === 'string' && /\/(A\/roboto|C\/roboto_copy)\.ttf$/.test(p1.path) && l1.length === 1 && l1[0].kind === 'path' && l1[0].app === 'QA AI', { p1, log: l1.map(x => [x.kind, x.app, x.bytes, x.licenseClass]) });

      // 5. Gửi FILE fixture: nội dung nhận được đúng từng byte, nhật ký +1 (loại file, cỡ khớp). Bảng trong Cài đặt có hai dòng (mở lại bảng nếu không tự cập nhật).
      const f1 = await sfReq({ mcp: 'get_font_file', app: 'QA AI', file: FIX2 });
      const l2 = await shareLog();
      let rowsNow = document.querySelectorAll('[data-testid=ai-sf-row]').length;
      const liveRows = rowsNow;
      if (rowsNow < 2) { await sfGo(); rowsNow = (await wait(() => document.querySelectorAll('[data-testid=ai-sf-row]').length >= 2 && document.querySelectorAll('[data-testid=ai-sf-row]'), 8000) || []).length; }
      await snap('ai-sf-log');
      await log('ai-sf-file-send', f1.ok === true && f1.fileOk === true && f1.bytes > 0 && l2.length === 2 && l2[0].kind === 'file' && l2[0].bytes === f1.bytes && rowsNow === 2 && !!document.querySelector('[data-testid=ai-sf-row][data-kind=file]') && !!document.querySelector('[data-testid=ai-sf-row][data-kind=path]'), { f1, log: l2.map(x => [x.kind, x.bytes]), rows: rowsNow, rowsBeforeReopen: liveRows });

      // 6. Font nguồn Adobe Fonts (giả) → adobe_managed ở cả hai công cụ, nhật ký không đổi.
      const a1 = await sfReq({ mcp: 'get_font_path', app: 'QA AI', file: FIX, adobe: true });
      const a2 = await sfReq({ mcp: 'get_font_file', app: 'QA AI', file: FIX, adobe: true });
      await log('ai-sf-adobe-refused', a1.ok === false && a1.code === 'adobe_managed' && a2.ok === false && a2.code === 'adobe_managed' && (await shareLog()).length === 2, { a1, a2, total: (await shareLog()).length });

      // 7. Xoá nhật ký có xác nhận: lùi giờ dòng gửi CŨ NHẤT (>1 giờ) rồi xoá; Huỷ không đổi gì; Xác nhận xoá dòng cũ, giữ dòng <1 giờ (hạn mức).
      await sfReq({ action: 'activate', app: 'QA AI', files: [FIX], scope: 'session' }).catch(() => null);
      const age = await sfReq({ mcp: 'age_share_log', seconds: 7200 });
      await sfGo(); await wait(() => document.querySelectorAll('[data-testid=ai-sf-row]').length === 2, 8000);
      const clearBtn = document.querySelector('[data-testid=ai-log-clear]');
      const clearEnabled = !!clearBtn && clearBtn.getAttribute('aria-disabled') !== 'true';
      clearBtn?.click();
      const note = await wait(() => document.querySelector('[data-testid=ai-log-clear-note]'), 5000);
      await snap('ai-sf-clear-confirm');
      document.querySelector('[data-testid=ai-log-clear-cancel]')?.click(); await sleep(500);
      const afterCancel = await shareLog();
      document.querySelector('[data-testid=ai-log-clear]')?.click();
      await wait(() => document.querySelector('[data-testid=ai-log-clear-note]'), 5000);
      document.querySelector('[data-testid=ai-log-clear-confirm]')?.click();
      let afterClear = afterCancel; for (let i = 0; i < 40 && afterClear.length === afterCancel.length; i++) { await sleep(250); afterClear = await shareLog(); }
      await sleep(500);
      await log('ai-sf-clear-confirm', age.ok === true && clearEnabled && !!note && /1 giờ/.test(note.textContent) && afterCancel.length === 2 && afterClear.length === 1 && afterClear[0].kind === 'file' && document.querySelectorAll('[data-testid=ai-sf-row]').length === 1 && !document.querySelector('[data-testid=ai-log-clear-note]'), { aged: age, clearEnabled, note: note?.textContent.slice(0, 60), afterCancel: afterCancel.length, afterClear: afterClear.map(x => x.kind), rows: document.querySelectorAll('[data-testid=ai-sf-row]').length });

      // 8. Dọn: tắt hai công tắc (không cần xác nhận), bỏ cờ "đã đọc", tắt font, xoá nhật ký.
      swP()?.click(); swF()?.click();
      const sEnd = await (async () => { let s = await inv('get_settings', {}); for (let i = 0; i < 40 && (s.aiMcpPaths || s.aiMcpFiles); i++) { await sleep(250); s = await inv('get_settings', {}); } return s; })();
      await inv('set_setting', { key: 'ui.ai.share_notice_ack', value: '0' });
      await inv('activation_deactivate_all', { onProgress: '__CHANNEL__:' + T.transformCallback(() => {}) });
      await inv('clear_ai_log', {});
      await log('ai-sf-clean', sEnd.aiMcpPaths === false && sEnd.aiMcpFiles === false, { paths: sEnd.aiMcpPaths, files: sEnd.aiMcpFiles });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    } catch (e) { await log('khối-lỗi: AI nhận đường dẫn/file', false, String(e && e.stack || e).slice(0, 400)); }

    try { // Trung tâm thông báo: toast lỗi đóng rồi vẫn còn trong chuông, mở ra đọc được.
      const ns = () => window.__faNotices.getState();
      const nid = ns().push({ kind: 'error', text: 'QA lỗi giữ lại trong chuông' });
      ns().dismiss(nid);
      const bell = document.querySelector('[data-testid=notif-button]');
      const counted = !!(await wait(() => document.querySelector('[data-testid=notif-count]'), 5000));
      bell?.click();
      const pop = await wait(() => document.querySelector('[data-testid=notif-popover]'), 5000);
      await snap('notification-center');
      const r = pop?.getBoundingClientRect();
      await log('notification-center-keeps-error', counted && !!pop && pop.textContent.includes('QA lỗi giữ lại trong chuông') && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, { counted, rect: r && [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] });
      bell?.click();
    } catch (e) { await log('khối-lỗi: trung tâm thông báo', false, String(e && e.stack || e).slice(0, 400)); }

    try { // "Phân tích lại": bốn lối vào menu (font, family, nguồn, Library) → việc ở khay nền → thông báo → đặc trưng đo lại xong.
      const ns = () => window.__faNotices.getState();
      const clear = () => ns().notices.forEach(x => ns().dismiss(x.id));
      const cellsR = () => [...document.querySelectorAll('[role=gridcell][data-face-id]')];
      const fams = () => [...document.querySelectorAll('[data-testid=family-grid] .fa-fam')];
      const press = (k, mods = {}, on = document) => on.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods }));
      const rightClick = el => { const r = el.getBoundingClientRect(); return !el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 20, clientY: r.top + 10 })); };
      const toastText = re => [...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent).find(x => re.test(x));
      const anatomy = async q => { const f = await inv('anatomy_facets', { q }); return { traits: f.length, pending: Math.max(0, ...f.map(x => x.pending)), values: JSON.stringify(f.map(x => [x.traitId, x.unknown, x.values])) }; };
      const measured = async q => { let a = null; for (let i = 0; i < 240; i++) { a = await anatomy(q); if (a.traits && a.pending === 0) break; await sleep(250); } return a; };
      const baseQ = { text: null, vi: null, license: [], variable: null, italic: null, sourceIds: [], favoritesOnly: false, collectionId: null, tagIds: [], includeMissing: false, sort: 'family', descending: false, offset: 0, limit: 5000 };
      // Số đo của TỪNG face (mã của mỗi đặc trưng), để khi tổng đổi thì chỉ ra đúng file.
      const perFace = async () => { const m = new Map(); for (const r of (await inv('query_faces', { q: baseQ })).items) { const f = await inv('anatomy_facets', { q: { ...baseQ, faceKeys: [{ hashHex: r.hashHex, faceIndex: r.faceIndex }] } }); m.set(r.hashHex + ':' + r.faceIndex, { file: (r.path ?? r.fullName ?? r.family).split('/').pop(), v: Object.fromEntries(f.map(x => [x.traitId, x.values.filter(v => v.count).map(v => v.code).join('|') || (x.pending ? 'pending' : x.unknown ? 'unknown' : '-')])) }); } return m; };
      const faceDiff = (a, b) => [...a].flatMap(([k, x]) => { const y = b.get(k); return !y ? [{ file: x.file, gone: true }] : Object.keys({ ...x.v, ...y.v }).filter(t => x.v[t] !== y.v[t]).map(t => ({ file: x.file, trait: t, before: x.v[t], after: y.v[t] })); }).slice(0, 8);
      const jobs = async () => (await inv('list_tasks', {})).tasks?.map(x => `${x.kind}:${x.titleKey}:${x.state}`) ?? [];
      // Đóng mọi thứ đang mở, xoá thông báo và việc đã xong của lượt trước, rồi mở menu trên `target`, bấm "Phân tích lại".
      const run = async (step, target, lang) => {
        const word = lang === 'en' ? 'Re-analyze' : 'Phân tích lại';
        const done = lang === 'en' ? /Re-analyzed \d[\d.,]* files?/ : /Đã phân tích lại \d[\d.,]* file/;
        clear(); await wait(() => !toastText(done), 8000);
        const before = await measured(baseQ);
        const facesBefore = await perFace(), jobsBefore = await jobs();
        // Việc đã xong còn nằm trong khay vài giây: chờ khay trống để không đọc nhầm dòng của bước trước.
        const clean = !!(await wait(() => !document.querySelector('[data-testid=task-button]'), 30000));
        if (!target) { await log(step, false, { target: false }); return; }
        // Cuộn xong HẲN rồi mới bấm: menu tự đóng khi nhận sự kiện scroll đến muộn.
        target.scrollIntoView({ block: 'nearest' }); await settle(500);
        // Ghi thứ tự sự kiện quanh lúc mở menu (mốc ms từ lúc chuột phải): menu hiện/biến mất, và các sự kiện làm menu tự đóng.
        const t0 = performance.now(), evs = [];
        const mark = n => evs.push([n, Math.round(performance.now() - t0)]);
        const evNames = ['scroll', 'blur', 'resize', 'pointerdown', 'contextmenu', 'focusout'];
        const desc = n => n && n.nodeType === 1 ? (n.tagName.toLowerCase() + (n.dataset?.testid ? '[' + n.dataset.testid + ']' : '') + (typeof n.className === 'string' && n.className ? '.' + n.className.split(' ')[0] : '')) : (n === document ? 'document' : String(n && n.nodeName));
        const evFn = e => { if (evs.length < 40) { mark(e.type + (e.isTrusted ? '' : '*') + (e.type === 'scroll' ? ' ' + desc(e.target) + ' top=' + Math.round(e.target.scrollTop ?? 0) : '')); } };
        evNames.forEach(n => window.addEventListener(n, evFn, true));
        let menuUp = false; const mo = new MutationObserver(() => { const up = !!document.querySelector('[role=menu]'); if (up !== menuUp) { menuUp = up; mark(up ? 'menu+' : 'menu-'); } });
        mo.observe(document.body, { childList: true, subtree: true });
        const taken = rightClick(target); // true = app đã nhận contextmenu (preventDefault)
        const findItem = () => [...document.querySelectorAll('[role=menuitem]')].find(i => i.textContent.trim().startsWith(word));
        const item = await wait(findItem, 5000);
        const itemMs = item ? Math.round(performance.now() - t0) : null;
        // Mốc người dùng thật cũng thấy: từ chuột phải tới khi mục có mặt VÀ dùng được (không aria-disabled).
        const okItem = await wait(() => { const i = findItem(); return i && i.getAttribute('aria-disabled') !== 'true' && !i.disabled ? i : null; }, 5000);
        const enabledMs = okItem ? Math.round(performance.now() - t0) : null;
        mo.disconnect(); evNames.forEach(n => window.removeEventListener(n, evFn, true));
        await log('env-timing', true, { step: step + '-menu', itemMs, enabledMs, evs: evs.slice(0, 12), at: Math.round(Date.now() / 1000) });
        const enabled = !!okItem; // đã chờ mục hết aria-disabled (như người dùng chờ menu); không đạt nếu hết hạn vẫn xám
        const items = [...document.querySelectorAll('[role=menuitem]')].map(i => i.textContent.trim()).slice(0, 14);
        (okItem ?? item)?.click();
        const toast = await wait(() => toastText(done), 60000);
        // Việc nền: khay còn giữ việc đã xong; mở ra đọc đúng dòng phân tích lại.
        const btn = await wait(() => document.querySelector('[data-testid=task-button]'), 8000);
        btn?.click();
        const row = await wait(() => [...document.querySelectorAll('[data-testid=task-popover] [data-testid=task-row]')].find(r => /Phân tích lại|Re-analy[sz]/.test(r.textContent)), 8000);
        const task = row ? { kind: row.dataset.kind, state: row.dataset.state, text: row.textContent.trim().slice(0, 80) } : null;
        press('Escape'); await wait(() => !document.querySelector('[data-testid=task-popover]'), 3000);
        const after = await measured(baseQ);
        const same = !!before && !!after && before.values === after.values;
        // Số đo đổi sau khi phân tích lại cùng file là điều đáng ngờ: ghi file, đặc trưng, trước/sau, việc đang chạy; đọc lại sau 5 s để biết đổi thật hay chỉ chưa xong.
        let diff;
        if (before && after && !same) {
          const faces = faceDiff(facesBefore, await perFace()), jobsAfter = await jobs();
          await sleep(5000);
          const later = await anatomy(baseQ);
          diff = { faces, jobsBefore, jobsAfter, pendingBefore: before.pending, laterSameAsBefore: later.values === before.values, laterPending: later.pending, facesLater: faceDiff(facesBefore, await perFace()) };
        }
        await log(step, clean && enabled && !!toast && !!task && !!after && after.traits > 0 && after.pending === 0 && same,
          { items: item ? undefined : items, evs: item ? undefined : evs, menu: item ? undefined : { taken, connected: target.isConnected, label: target.getAttribute('aria-label'), inert: !!target.closest('[inert]'), open: !!document.querySelector('[role=menu]') }, clean, enabled, toast: toast?.slice(0, 120) ?? null, task, pending: after?.pending, traits: after?.traits, same, diff });
      };
      press('Escape');
      document.querySelector('[data-nav-id=all]')?.click();
      await wait(() => cellsR().length > 0 || fams().length > 0, 15000);
      if (fams().length) { press('g', { code: 'KeyG', altKey: true }); await wait(() => !fams().length && cellsR().length > 0, 10000); }
      await settle(600);
      await run('reanalyze-menu-font', cellsR()[0], '__QA_LANG__');
      // Như người dùng: chuột phải vào ô ở mép trên, ở giữa, ở mép dưới khung lưới (KHÔNG cuộn trước); menu phải ở lại ≥ 1 s.
      // Ghi dòng thời gian + phần tử phát scroll. Không đổi điều kiện đạt của các bước khác.
      try {
        const scroller = el => { for (let n = el?.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 4) return n; } return null; };
        const first = cellsR()[0]; const sc = scroller(first);
        const stay = async (step, pick) => {
          press('Escape'); await settle(300);
          const cs = cellsR(); const el = pick(cs, sc);
          if (!el) { await log(step, false, { target: false, cells: cs.length, scroller: !!sc }); return; }
          const rect = el.getBoundingClientRect(), box = sc ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight };
          const t0 = performance.now(), evs = []; const mark = n => evs.push([n, Math.round(performance.now() - t0)]);
          const desc = n => n && n.nodeType === 1 ? (n.tagName.toLowerCase() + (n.dataset?.testid ? '[' + n.dataset.testid + ']' : '') + (typeof n.className === 'string' && n.className ? '.' + n.className.split(' ')[0] : '')) : String(n && n.nodeName);
          const evNames = ['scroll', 'blur', 'resize', 'pointerdown', 'focusout'];
          const evFn = e => { if (evs.length < 40) mark(e.type + (e.type === 'scroll' ? ' ' + desc(e.target) + ' top=' + Math.round(e.target.scrollTop ?? 0) : '')); };
          evNames.forEach(n => window.addEventListener(n, evFn, true));
          let up = false; const mo = new MutationObserver(() => { const u = !!document.querySelector('[role=menu]'); if (u !== up) { up = u; mark(u ? 'menu+' : 'menu-'); } });
          mo.observe(document.body, { childList: true, subtree: true });
          const topBefore = sc?.scrollTop ?? null;
          const taken = rightClick(el);
          await wait(() => document.querySelector('[role=menu]'), 3000);
          await sleep(1000);
          const stillOpen = !!document.querySelector('[role=menu]');
          mo.disconnect(); evNames.forEach(n => window.removeEventListener(n, evFn, true));
          await log(step, stillOpen, { taken, stillOpen, pos: { cellTop: Math.round(rect.top - box.top), cellBottom: Math.round(box.bottom - rect.bottom), h: Math.round(rect.height) }, scrollTop: [topBefore, sc?.scrollTop ?? null], evs: evs.slice(0, 16) });
          press('Escape'); await settle(300);
        };
        if (sc) sc.scrollTop = 0; await settle(400);
        await stay('menu-stays-top', cs => cs[0]);
        await stay('menu-stays-middle', cs => cs[Math.floor(cs.length / 2)]);
        await stay('menu-stays-bottom', (cs, sc2) => { const b = sc2 ? sc2.getBoundingClientRect().bottom : innerHeight; return [...cs].reverse().find(c => c.getBoundingClientRect().top < b - 2) ?? cs[cs.length - 1]; });
        // Tái hiện tất định lỗi "menu nháy rồi tắt": ĐÓNG panel chi tiết, chuột phải vào ô (panel mở lại do chọn ô), menu phải ở lại ≥ 1 s
        // và mục «Phân tích lại» bấm được (ra thông báo xong). Lặp 3 lần; một lần menu tự đóng là đỏ.
        {
          const doneRe = '__QA_LANG__' === 'en' ? /Re-analyzed \d[\d.,]* files?/ : /Đã phân tích lại \d[\d.,]* file/;
          const wordF = '__QA_LANG__' === 'en' ? 'Re-analyze' : 'Phân tích lại';
          const cycles = [];
          for (let k = 0; k < 3; k++) {
            press('Escape'); await settle(200);
            document.querySelector('aside.fa-panel .fa-panel-close')?.click();
            const closed = !!(await wait(() => !document.querySelector('aside.fa-panel .fa-panel-close'), 4000));
            await settle(400);
            // Ô CHƯA TỪNG chọn (chi tiết font chưa nạp) = lần mở panel đầu của font đó; ô 0/giữa/dưới đã dùng ở các bước trên. Không cuộn trước.
            const csF = cellsR(); const mid = Math.floor(csF.length / 2);
            const idx = [1, 2, 3, 4, 5, 6].map(i => i + k * 0).filter(i => i < csF.length && i !== mid)[k];
            const el = csF[idx ?? Math.min(k + 1, csF.length - 1)];
            const t0 = performance.now(), evs = []; const mark = n => evs.push([n, Math.round(performance.now() - t0)]);
            const desc = n => n && n.nodeType === 1 ? (n.tagName.toLowerCase() + (n.dataset?.testid ? '[' + n.dataset.testid + ']' : '') + (typeof n.className === 'string' && n.className ? '.' + n.className.split(' ')[0] : '')) : String(n && n.nodeName);
            const evFn = e => { if (evs.length < 30) mark(e.type + (e.type === 'scroll' ? ' ' + desc(e.target) : '')); };
            ['scroll', 'blur', 'resize'].forEach(n => window.addEventListener(n, evFn, true));
            let up = false; const mo = new MutationObserver(() => { const u = !!document.querySelector('[role=menu]'); if (u !== up) { up = u; mark(u ? 'menu+' : 'menu-'); } });
            mo.observe(document.body, { childList: true, subtree: true });
            if (el) rightClick(el);
            await wait(() => document.querySelector('[role=menu]'), 3000);
            await sleep(1000);
            const open = !!document.querySelector('[role=menu]');
            const item = open ? [...document.querySelectorAll('[role=menuitem]')].find(i => i.textContent.trim().startsWith(wordF)) : null;
            const usable = !!item && item.getAttribute('aria-disabled') !== 'true';
            mo.disconnect(); ['scroll', 'blur', 'resize'].forEach(n => window.removeEventListener(n, evFn, true));
            let toast = null;
            if (k === 2 && usable) { clear(); item.click(); toast = await wait(() => toastText(doneRe), 60000); }
            else press('Escape');
            cycles.push({ closed, open, usable, toast: toast ? 'ok' : (k === 2 ? null : undefined), evs: evs.slice(0, 12) });
            await settle(300);
          }
          await log('menu-fresh-panel', cycles.every(c => c.closed && c.open && c.usable) && !!cycles[2].toast, { cycles });
        }
      } catch (e) { await log('menu-stays', false, String(e && e.stack || e).slice(0, 300)); }
      press('g', { code: 'KeyG', altKey: true }); await wait(() => fams().length > 0, 10000); await settle(600);
      await run('reanalyze-menu-family', fams()[0], '__QA_LANG__');
      press('g', { code: 'KeyG', altKey: true }); await wait(() => !fams().length, 10000); await settle(300);
      const srcs = await inv('list_sources', {});
      const folder = srcs.find(x => x.kind !== 'library' && x.available && x.path);
      // Hàng Thư mục theo dõi: theo title (đường dẫn) hoặc tên đứng đầu rồi tới số đếm (như bước gỡ nguồn); bỏ Google/Adobe.
      const srcBtns = [...document.querySelectorAll('[aria-label="Thanh bên"] button')].filter(b => !['gf', 'adobe'].includes(b.dataset.navId ?? ''));
      // Tên nguồn QA chỉ một chữ cái: so ĐÚNG nhãn, không so đầu chuỗi ("A" khớp mọi nút bắt đầu bằng A).
      const folderBtn = folder && srcBtns.find(b => b.querySelector('.fa-lbl')?.textContent.trim() === folder.name);
      if (!folderBtn) await log('reanalyze-source-row', true, { folder: folder && { name: folder.name, kind: folder.kind }, rows: srcBtns.map(b => b.textContent.trim().slice(0, 24)).slice(0, 30) });
      await run('reanalyze-menu-source', folderBtn, '__QA_LANG__');
      await run('reanalyze-menu-library', document.querySelector('[data-nav-id=library]'), '__QA_LANG__');
      // Cùng lối vào Library ở ngôn ngữ còn lại, rồi trả về ngôn ngữ của lượt QA.
      const other = '__QA_LANG__' === 'en' ? 'vi' : 'en';
      window.__faLocale?.(other); await wait(() => document.documentElement.lang === other, 8000); await settle(500);
      await run('reanalyze-menu-library-' + other, document.querySelector('[data-nav-id=library]'), other);
      window.__faLocale?.('__QA_LANG__'); await wait(() => document.documentElement.lang === '__QA_LANG__', 8000);
      document.querySelector('[data-nav-id=all]')?.click(); clear(); await settle(400);
    } catch (e) { window.__faLocale?.('__QA_LANG__'); await log('khối-lỗi: Phân tích lại', false, String(e && e.stack || e).slice(0, 400)); }

    try { // Toast (Sonner): ba thông báo xếp chồng, rê vào xoè ra, cùng việc thì cập nhật tại chỗ.
      const ns = () => window.__faNotices.getState();
      const clear = () => ns().notices.forEach(x => ns().dismiss(x.id));
      const items = () => [...document.querySelectorAll('[data-sonner-toast]')].filter(e => e.dataset.removed !== 'true');
      const boxes = () => items().map(e => e.querySelector('.fa-toast').getBoundingClientRect());
      clear(); await wait(() => items().length === 0, 8000);
      ns().push({ kind: 'info', key: 'qa-job', ttlMs: 120000, text: 'QA đang tải 1/3' });
      ns().push({ kind: 'error', text: 'QA chép không xong 2 file', detail: '__QA_DIR__/A' });
      ns().push({ kind: 'info', ttlMs: 120000, text: 'QA đã bật 3 font', action: { label: 'Hoàn tác', run() {} } });
      await wait(() => items().length === 3, 8000); await settle(600); settleAnims();
      const stacked = boxes();
      await snap('toast-stack');
      await log('toast-stack-3', items().length === 3 && items().every(e => e.dataset.visible === 'true' && e.dataset.expanded === 'false') && Math.abs(stacked[1].top - stacked[0].top) < 24 && stacked[1].width < stacked[0].width, stacked.map(r => [Math.round(r.top), Math.round(r.width), Math.round(r.height)]));
      { // Toast ở giữa-dưới vùng nội dung: không đè sidebar, không che nút chữ mẫu; thanh bên không còn khối thông báo riêng.
        const rs = items().map(e => e.getBoundingClientRect()), top = Math.min(...rs.map(r => r.top)), low = Math.max(...rs.map(r => r.bottom));
        const main = document.querySelector('.fa-main')?.getBoundingClientRect(), mid = (Math.min(...rs.map(r => r.left)) + Math.max(...rs.map(r => r.right))) / 2;
        const aa = document.querySelector('.fa-composer-btn')?.getBoundingClientRect(), right = Math.max(...rs.map(r => r.right));
        await log('toast-bottom-center', !!main && top > innerHeight / 2 && Math.abs(mid - (main.left + main.width / 2)) <= 4 && Math.min(...rs.map(r => r.left)) >= main.left && innerHeight - low >= 12 && (!aa || right <= aa.left || low <= aa.top) && !document.querySelector('.fa-notice'), { top: Math.round(top), bottom: Math.round(low), mid: Math.round(mid), main: main && [Math.round(main.left), Math.round(main.width)], aa: aa && [Math.round(aa.left), Math.round(aa.top)], vw: innerWidth, vh: innerHeight });
      }
      items()[0].dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      await wait(() => items().every(e => e.dataset.expanded === 'true'), 5000); await settle(600); settleAnims();
      const open = boxes();
      await snap('toast-expanded');
      // Toast neo ở đáy nên xoè ngược lên; chỉ cần các thẻ không đè nhau, không phụ thuộc chiều.
      const byTop = [...open].sort((x, y) => x.top - y.top);
      await log('toast-expand-on-hover', byTop[1].top >= byTop[0].bottom && byTop[2].top >= byTop[1].bottom && open.every(r => Math.abs(r.width - open[0].width) < 2), open.map(r => [Math.round(r.top), Math.round(r.width), Math.round(r.height)]));
      const job = items().find(e => e.textContent.includes('1/3'));
      ns().push({ kind: 'info', key: 'qa-job', ttlMs: 120000, text: 'QA đang tải 2/3' });
      await wait(() => job.textContent.includes('2/3'), 5000);
      await snap('toast-job-updated');
      await log('toast-job-updates-in-place', items().length === 3 && items().includes(job) && job.textContent.includes('2/3'), { count: items().length, text: job.textContent });
      clear();
      await log('toast-all-removed', !!(await wait(() => document.querySelectorAll('[data-sonner-toast]').length === 0, 8000)), { left: document.querySelectorAll('[data-sonner-toast]').length, frames: await frames() });
      // Giả lập cửa sổ không vẽ khung hình (rAF xếp hàng, không chạy), đẩy và đóng 20 thông báo, rồi cho khung hình chạy lại.
      const live = window.requestAnimationFrame; const held = [];
      window.requestAnimationFrame = cb => held.push(cb);
      for (let i = 0; i < 20; i++) { const id = ns().push({ kind: 'info', ttlMs: 120000, text: 'QA ẩn ' + i }); await sleep(40); ns().dismiss(id); await sleep(40); }
      ns().push({ kind: 'info', ttlMs: 120000, text: 'QA còn lại' }); await sleep(300);
      const whileHidden = document.querySelectorAll('[data-sonner-toast]').length;
      window.requestAnimationFrame = live; held.splice(0).forEach(cb => live(cb));
      await wait(() => items().length === 1, 8000); await settle(600);
      await log('toast-no-pileup-after-frames-stop', whileHidden === 0 && document.querySelectorAll('[data-sonner-toast]').length === 1 && items()[0]?.textContent.includes('QA còn lại'), { whileHidden, after: document.querySelectorAll('[data-sonner-toast]').length });
      clear();
    } catch (e) { await log('khối-lỗi: toast', false, String(e && e.stack || e).slice(0, 400)); }

    // ===== 0.9.3 (int/093): header Similar, skeleton, "Đi đến font", menu họ dùng chung =====
    try {
      const win93 = async (w, h) => { try { await inv('glass_probe', { resize: [w, h] }); } catch (e) {} for (let k = 0; k < 24 && Math.abs(window.innerWidth - w) > 2; k++) await sleep(250); await settle(700); };
      const root93 = document.documentElement, was93 = root93.dataset.theme;
      const side93 = () => [...document.querySelectorAll('[aria-label="Thanh bên"] button')];
      const cells93 = () => [...document.querySelectorAll('[role=gridcell][data-face-id]')];
      const toLib = async () => { document.querySelectorAll('[data-testid=similar-back]').forEach(b => b.click()); side93().find(b => /^Tất cả/.test(b.textContent.trim()))?.click(); await wait(() => cells93().length >= 4, 15000); };
      // Làm chậm similar_faces để chụp được skeleton (nếu app dùng T.invoke hiện tại).
      const oi = T.invoke; let delayed = 0;
      const slow = (c, a, o) => (/similar/.test(c) ? sleep(2500).then(() => { delayed++; return oi.call(T, c, a, o); }) : oi.call(T, c, a, o));
      try { Object.defineProperty(T, 'invoke', { value: slow, configurable: true, writable: true }); } catch (e) { T.invoke = slow; }
      const patched = T.invoke === slow;
      await toLib();
      const src = cells93()[0]; src.click(); await settle(500);
      document.querySelector('[role=tab][aria-label="Tương tự"]')?.click();
      const showAll = await wait(() => document.querySelector('[data-testid=similar-show-all]'), 60000);
      let skelAt = null; const t0 = Date.now(); const spin = () => !!document.querySelector('.fa-sim-skel [role=progressbar], .fa-sim-skel .fa-spin, [data-testid=similar-spinner]');
      const mo = new MutationObserver(() => { if (skelAt === null && document.querySelector('[data-testid=similar-skeleton]')) skelAt = Date.now() - t0; });
      mo.observe(document.body, { childList: true, subtree: true });
      showAll?.click();
      const hdr = await wait(() => document.querySelector('[data-testid=similar-header]'), 3000);
      const skel = await wait(() => document.querySelector('[data-testid=similar-skeleton]'), 1200);
      await settle(300); await snap('093-similar-skeleton');
      const skelInfo = { patched, skelAt, header: !!hdr, skeleton: !!skel, spinner: spin(), delayedYet: delayed, cells: skel?.children.length ?? 0 };
      await log('093-similar-skeleton-immediate', !!hdr && skelAt !== null && skelAt <= 400 && !spin(), skelInfo);
      await wait(() => !document.querySelector('[data-testid=similar-skeleton]') && cells93().length > 0, 30000);
      mo.disconnect(); try { Object.defineProperty(T, 'invoke', { value: oi, configurable: true, writable: true }); } catch (e) { T.invoke = oi; }
      await fontsReady(); await settle(600);
      // Header ở 1280/1600, sáng/tối
      for (const w of [1280, 1600]) {
        await win93(w, 900);
        for (const th of ['light', 'dark']) {
          root93.dataset.theme = th; await settle(700);
          const h = document.querySelector('[data-testid=similar-header]'), card = document.querySelector('[data-testid=similar-source-card]');
          const nameEl = document.querySelector('[data-testid=similar-source-name]'), badge = document.querySelector('[data-testid=source-badge-card]');
          const sample = card?.querySelector('[class*=sample], [data-testid*=sample], .fa-sim-src-sample, canvas, img, svg');
          const hr = h?.getBoundingClientRect(), cr = card?.getBoundingClientRect();
          const bgOf = el => el && getComputedStyle(el).color;
          const info = { w: window.innerWidth, th, headH: hr && Math.round(hr.height), cardH: cr && Math.round(cr.height), cardInside: !!(hr && cr && cr.top >= hr.top - 1 && cr.bottom <= hr.bottom + 1), nameFont: nameEl && getComputedStyle(nameEl).fontFamily.slice(0, 60), badgeColor: bgOf(badge), title: document.querySelector('.fa-ttl h1')?.textContent, count: document.querySelector('.fa-ttl .fa-cnt')?.textContent, sample: !!sample };
          await snap(`093-similar-header-${w}-${th}`);
          await log(`093-similar-header-${w}-${th}`, !!h && !!card && info.cardInside && info.headH <= 72 && /Giống với/.test(info.title ?? '') && !/Tất cả/.test(info.title ?? ''), info);
        }
      }
      // Mẫu chữ trong thẻ Gốc đúng font gốc: so font-family của phần mẫu với họ của font nguồn.
      const srcFam = document.querySelector('[data-testid=similar-source-name]')?.textContent?.trim();
      const cardEls = [...document.querySelectorAll('[data-testid=similar-source-card] *')].map(e => ({ cls: String(e.className?.baseVal ?? e.className), ff: getComputedStyle(e).fontFamily, txt: (e.children.length ? '' : e.textContent).trim().slice(0, 24) })).filter(x => x.txt);
      const sampleEl = cardEls.find(x => x.txt && x.txt !== srcFam && !/^Gốc$|^Source$/.test(x.txt));
      await log('093-similar-source-sample-font', !!sampleEl && !!srcFam && /fa-own-font/.test(sampleEl.cls) && !/^Inter\b/.test(sampleEl.ff), { srcFam, cardEls: cardEls.slice(0, 6) });
      // Chọn + menu chuột phải trên thẻ Gốc
      const card = document.querySelector('[data-testid=similar-source-card]');
      card.click(); await settle(400);
      const pressed = card.getAttribute('aria-pressed');
      const r = card.getBoundingClientRect();
      card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 }));
      const menu = await wait(() => document.querySelector('[role=menu]'), 4000);
      const items = menu ? [...menu.querySelectorAll('[role=menuitem]')].map(x => x.textContent.trim()) : [];
      await snap('093-similar-source-menu');
      await log('093-similar-source-select-menu', pressed === 'true' && items.length >= 8, { pressed, items });
      menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await wait(() => !document.querySelector('[role=menu]'), 3000);
      root93.dataset.theme = ''; if (was93 === undefined) delete root93.dataset.theme; else root93.dataset.theme = was93;
      await win93(1400, 900);

      // (c) Đi đến font: từ Similar (đang ở view Similar)
      const goBtn = () => document.querySelector('[data-testid=peek-goto-font]');
      const gcell = cells93().find(c => c.dataset.faceId && c !== null && !c.querySelector('[data-testid=similar-source-card]')) ?? cells93()[1];
      const gid = gcell?.dataset.faceId; gcell?.click(); await settle(500);
      const g1 = await wait(() => goBtn(), 8000);
      g1?.click();
      const inLib = await wait(() => !document.querySelector('[data-testid=similar-header]') && document.querySelector(`[data-face-id="${gid}"]`), 15000);
      await settle(900);
      const el1 = document.querySelector(`[data-face-id="${gid}"]`);
      await log('093-goto-from-similar', !!g1 && !!inLib && (el1?.getAttribute('aria-selected') === 'true' || el1?.dataset.selected === 'true' || el1?.matches('[aria-selected=true], [data-selected], .fa-sel, .fa-selected')), { gid, selected: el1 && [el1.getAttribute('aria-selected'), el1.dataset.selected, el1.className.slice(0, 60)], header: !!document.querySelector('[data-testid=similar-header]') });
      await snap('093-goto-from-similar');
      // Library đang lọc: gõ ô tìm không khớp → Đi đến font bỏ lọc + toast
      const search = document.querySelector('[data-testid=search] input, .fa-topbar input');
      if (search) {
        const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
        const selFam = document.querySelector('aside.fa-panel')?.textContent ?? '';
        setV(search, 'zzzqq'); await settle(900);
        const g2 = await wait(() => goBtn(), 6000);
        g2?.click();
        const toast2 = await wait(() => [...document.querySelectorAll('.fa-toast, [data-sonner-toast], [role=status]')].find(x => /bỏ bộ lọc|Đã bỏ/.test(x.textContent)), 8000);
        await settle(600);
        await log('093-goto-clears-filter-toast', !!g2 && !!toast2 && search.value === '', { hadBtn: !!g2, toast: toast2?.textContent.slice(0, 80), input: search.value });
        await snap('093-goto-filter-toast');
      } else await log('093-goto-clears-filter-toast', false, 'no search input');
      // Font Set: tạo + mở, chọn một ô, Đi đến font
      try {
        const fs = await inv('create_collection', { name: 'QA 093 Font Set', color: null });
        const first = cells93()[0]; const fk = { hashHex: first.dataset.hash ?? null, faceIndex: 0 };
        const q = (await inv('query_faces', { q: { ...dq, limit: 2 } })).items; const faces2 = q.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex }));
        try { await inv('add_to_collection', { id: fs.id, faces: faces2 }); } catch (e) { await log('093-fontset-setup', false, String(e).slice(0, 160)); }
        window.dispatchEvent(new Event('focus')); await settle(800);
        const nav = [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => /QA 093 Font Set/.test(b.textContent));
        nav?.click(); await wait(() => cells93().length > 0, 8000); await settle(500);
        const c3 = cells93()[0]; const id3 = c3?.dataset.faceId; c3?.click(); await settle(500);
        const g3 = await wait(() => goBtn(), 6000); g3?.click();
        await wait(() => document.querySelector('.fa-family-chip'), 8000); await settle(700);
        const el3 = document.querySelector(`[data-face-id="${id3}"]`);
        await log('093-goto-from-fontset', !!g3 && !!el3, { id3, found: !!el3, chip: document.querySelector('.fa-family-chip')?.textContent });
        await snap('093-goto-from-fontset');
      } catch (e) { await log('093-goto-from-fontset', false, String(e && e.stack || e).slice(0, 300)); }
    } catch (e) { await log('khối-lỗi: 093 similar/goto', false, String(e && e.stack || e).slice(0, 400)); }
    // Menu họ
    try {
      await (async () => { document.querySelectorAll('.fa-family-chip').forEach(b => b.click()); [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => /^Tất cả/.test(b.textContent.trim()))?.click(); await sleep(600); })();
      document.activeElement?.blur?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', altKey: true, bubbles: true, cancelable: true }));
      const slots = () => [...document.querySelectorAll('[data-testid=family-slot]')];
      await wait(() => slots().length > 0, 15000); await settle(600);
      const WANT = ['Mở chi tiết', 'Xem family', 'Tìm tương tự', 'Ghép cặp', 'Yêu thích', 'Thêm vào Font Set', 'Thêm vào Pairing', 'Gắn thẻ', 'Bật cả họ', 'Phân tích lại', 'Hiện trong Finder', 'Sao chép tên'];
      const openMenuOn = async el => { const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + 30 })); return await wait(() => document.querySelector('[role=menu]'), 4000); };
      const labels = m => [...m.querySelectorAll('[role=menuitem]')].map(x => x.textContent.trim());
      const slot = slots()[0]; const m1 = await openMenuOn(slot); const l1 = m1 ? labels(m1) : [];
      await snap('093-family-menu');
      const order = WANT.map(w => l1.findIndex(x => x.startsWith(w)));
      await log('093-family-menu-order', order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), { labels: l1, order });
      await log('093-family-menu-representative', l1.filter(x => /kiểu /.test(x)).length >= 3, { hits: l1.filter(x => /Regular|kiểu/.test(x)) });
      // Sao chép tên (1 họ)
      const famName = slot.textContent.replace(/\s+/g, ' ').trim().slice(0, 30);
      const copyItem = () => [...document.querySelectorAll('[role=menuitem]')].find(x => x.textContent.trim().startsWith('Sao chép tên'));
      let clip = null; const oc = navigator.clipboard?.writeText?.bind(navigator.clipboard);
      if (navigator.clipboard) navigator.clipboard.writeText = async s => { clip = s; return oc ? oc(s).catch(() => {}) : undefined; };
      copyItem()?.click(); await settle(500);
      await log('093-family-copy-name-one', typeof clip === 'string' && clip.length > 0 && !clip.includes('\n') && famName.startsWith(clip.slice(0, 5)), { clip, famName });
      // Nhiều họ
      slots()[0].click(); slots()[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true })); await settle(500);
      const m2 = await openMenuOn(slots()[1] ?? slots()[0]); const l2 = m2 ? labels(m2) : [];
      clip = null; copyItem()?.click(); await settle(500);
      await log('093-family-copy-name-many', typeof clip === 'string' && clip.split('\n').length >= 2, { clip, l2 });
      await snap('093-family-menu-multi');
      await log('093-family-menu-multi-pairing', l2.some(x => x.startsWith('Thêm vào Pairing')), { l2 });
      // Thêm vào Pairing (1 họ): mục tồn tại; ghi font Regular vào Pairing đã chọn
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(() => !document.querySelector('[role=menu]'), 2000);
      const pcs = await inv('list_cases', {}).catch(() => []);
      await log('093-family-menu-pairing-entry', l1.some(x => x.startsWith('Thêm vào Pairing')), { pairings: Array.isArray(pcs) ? pcs.length : 'n/a' });
    } catch (e) { await log('khối-lỗi: 093 menu họ', false, String(e && e.stack || e).slice(0, 400)); }
    // ===== 0.9.3: zip theo tên Font Set + "Thêm vào Pairing" ghi đúng font đại diện (Regular) =====
    try {
      const ids = (await inv('query_faces', { q: { ...dq, limit: 3 } })).items.map(r => ({ hashHex: r.hashHex, faceIndex: r.faceIndex }));
      const dest = '__QA_DIR__/zipout';
      const ex = name => inv('export_faces_to_folder', { faces: ids, dest, opts: { zip: true, zipName: name } });
      const r1 = await ex('QA Font/Set'), r2 = await ex('QA Font/Set'), r3 = await ex(''), r4 = await ex('..\\..:évil\u0001');
      const base = r => String(r.target).split('/').pop();
      const bs = [r1, r2, r3, r4].map(base);
      await log('093-zip-export', ids.length === 3 && r1.copied === 3 && new Set(bs).size === 4 && bs.every(b => b.endsWith('.zip') && !/[\\:\u0001]/.test(b)) && /\(2\)\.zip$/.test(bs[1]) && /^FontAtlas Fonts/.test(bs[2]) && [r1, r2, r3, r4].every(r => r.target.startsWith(dest + '/')), { bs, copied: [r1, r2, r3, r4].map(r => r.copied), skipped: r1.skipped.length });
    } catch (e) { await log('093-zip-export', false, String(e && e.stack || e).slice(0, 300)); }
    try {
      const pg = await inv('create_case', { name: 'QA Pairing Regular', brief: null, settings: null });
      window.dispatchEvent(new Event('focus')); await settle(800);
      document.querySelectorAll('.fa-family-chip').forEach(b => b.click());
      [...document.querySelectorAll('[aria-label="Thanh bên"] button')].find(b => /^Tất cả/.test(b.textContent.trim()))?.click(); await sleep(600);
      document.activeElement?.blur?.(); if (!document.querySelector('[data-testid=family-grid]')) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', altKey: true, bubbles: true, cancelable: true }));
      const slots = () => [...document.querySelectorAll('[data-testid=family-slot]')];
      await wait(() => slots().length > 0, 15000); await settle(600);
      const slot = slots().find(s => /Roboto FAQA/.test(s.textContent) && /Regular/.test(s.textContent)) ?? slots().find(s => /Regular/.test(s.textContent));
      // Pairing tạo ngoài giao diện (create_case) chỉ vào menu khi vùng chọn đổi (05): chọn một ô khác trước rồi mới mở menu trên ô đích.
      const other = slots().find(x => x !== slot); other?.click(); await settle(900);
      await wait(() => slots().some(x => /Roboto FAQA/.test(x.textContent) && /Regular/.test(x.textContent)), 8000);
      const slot2 = slots().find(x => /Roboto FAQA/.test(x.textContent) && /Regular/.test(x.textContent)) ?? slot;
      const r = slot2.getBoundingClientRect();
      slot2.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + 30 }));
      await wait(() => document.querySelector('[role=menu]'), 4000);
      const pitem = [...document.querySelectorAll('[role=menuitem]')].find(x => x.textContent.trim().startsWith('Thêm vào Pairing'));
      const itemsOf = () => [...document.querySelectorAll('[role=menuitem]')].map(x => x.textContent.trim().replace(/\d+$/, '').slice(0, 22));
      const menuItems0 = itemsOf();
      const subFind = () => [...document.querySelectorAll('[role=menuitem]')].find(x => x.textContent.trim().startsWith('QA Pairing Regular'));
      pitem?.focus?.(); pitem?.click();
      let sub = await wait(subFind, 2500);
      if (!sub && pitem) { for (const t of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'mousemove']) pitem.dispatchEvent(new MouseEvent(t, { bubbles: true })); sub = await wait(subFind, 2500); }
      if (!sub && pitem) { pitem.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); sub = await wait(subFind, 2500); }
      const menuItems1 = itemsOf(), pitemAria = pitem ? { exp: pitem.getAttribute('aria-expanded'), pop: pitem.getAttribute('aria-haspopup'), role: pitem.getAttribute('role') } : null;
      await snap('093-pairing-submenu');
      sub?.click(); await settle(1200);
      const cs = await inv('get_case', { id: pg.id });
      const js = JSON.stringify(cs);
      const fam = slot.textContent.replace(/\s+/g, ' ').trim();
      const pfs = (cs.faces || []).map(f => f.row || {}); await log('093-add-to-pairing-regular', !!sub && pfs.length >= 1 && pfs.every(x => x.isItalic === false && x.weightClass === 400), { pfs: pfs.map(x => ({ id: x.faceId, w: x.weightClass, it: x.isItalic })), fam: fam.slice(0, 50), hasSub: !!sub, hasPitem: !!pitem, pitemAria, menuItems0: menuItems0.length, menuItems1: menuItems1.slice(6), case: js.slice(0, 300) });
    } catch (e) { await log('093-add-to-pairing-regular', false, String(e && (e.message + ' | ' + e.stack) || e).slice(0, 400)); }
    // ===== 0.9.3 (cc83d168): Anatomy sáu số chính + Thấp/Vừa/Cao, bảng mở rộng, trùng tên TTF/OTF =====
    try {
      const win93 = async (w, h) => { try { await inv('glass_probe', { resize: [w, h] }); } catch (e) {} for (let k = 0; k < 24 && Math.abs(window.innerWidth - w) > 2; k++) await sleep(250); await settle(700); };
      const root93 = document.documentElement, was93 = root93.dataset.theme;
      const side93 = () => [...document.querySelectorAll('[aria-label="Thanh bên"] button')];
      const cells93 = () => [...document.querySelectorAll('[role=gridcell][data-face-id]')];
      const st93 = () => ({ cells: cells93().length, anyCell: document.querySelectorAll('[role=gridcell]').length, famGrid: !!document.querySelector('[data-testid=family-grid]'), desk: !!document.querySelector('[data-testid=pairing-desk]'), win: [innerWidth, innerHeight], filt: !!document.querySelector('[data-testid=filter-clear-all]'), side: side93().filter(b => /^Tất cả/.test(b.textContent.trim())).length, toasts: document.querySelectorAll('.fa-toast').length });
      const st93a = st93();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(300);
      if (document.querySelector('[data-testid=pairing-desk]')) { document.querySelector('[data-testid=desk-back]')?.click(); await wait(() => !document.querySelector('[data-testid=pairing-desk]'), 8000); }
      document.querySelectorAll('.fa-family-chip,[data-testid=similar-back]').forEach(b => b.click());
      document.querySelector('[data-testid=filter-clear-all]')?.click(); await sleep(300);
      side93().find(b => /^Tất cả/.test(b.textContent.trim()))?.click(); await wait(() => cells93().length >= 4, 15000);
      document.activeElement?.blur?.(); if (document.querySelector('[data-testid=family-grid]')) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', altKey: true, bubbles: true, cancelable: true }));
      await wait(() => cells93().length >= 4, 10000);
      await win93(1280, 900);
      // Thấp/Vừa/Cao dùng p33/p67 của chính thư viện và ẩn khi N < 30: thêm nguồn K (8 face đổi tên) để vượt ngưỡng.
      let kAdd = null; try { await inv('add_source', { path: '__QA_DIR__/K' }); kAdd = 'ok'; } catch (e) { kAdd = String(e && e.message || e).slice(0, 100); }
      await wait(() => cells93().length >= 34, 60000); await settle(1500);
      const order93 = () => [...cells93().filter(c => /FAQAK/.test(c.textContent)), ...cells93().filter(c => !/FAQAK/.test(c.textContent))];
      let keys = null, km = [], tried93 = [];
      for (const c of order93().slice(0, 12)) {
        c.click(); await settle(500);
        document.querySelector('[role=tab][aria-label="Giải phẫu"]')?.click();
        keys = await wait(() => document.querySelector('[data-testid=anat-keys]'), 20000); await settle(700);
        km = [...document.querySelectorAll('[data-testid=key-metric]')].map(li => ({ axis: li.dataset.axis, val: li.querySelector('.fa-key-value')?.textContent.trim(), lvl: li.querySelector('[data-testid=key-level]')?.textContent.trim() ?? null }));
        tried93.push(c.textContent.replace(/\s+/g, ' ').slice(0, 24) + ':' + km.filter(k => k.lvl).length);
        if (km.some(k => k.lvl)) break;
      }
      const unmeasured = km.filter(k => /chưa đo|Not measured|—/i.test(k.val ?? '') || !/\d/.test(k.val ?? ''));
      await snap('093-anat-keys');
      await log('093-anat-six-keys-levels', !!keys && km.length >= 1 && km.length <= 6 && km.every(k => k.lvl === null || ['Thấp', 'Vừa', 'Cao'].includes(k.lvl)) && unmeasured.every(k => k.lvl === null) && km.some(k => k.lvl), { km, tried93, kAdd, n: cells93().length, st93a, st93: st93() });
      // Xem tất cả
      { const sa = document.querySelector('[data-testid=anat-showall]'); if (sa && sa.getAttribute('aria-expanded') !== 'true') sa.click(); } await settle(700);
      const tables = [...document.querySelectorAll('.fa-group-table')];
      const groupTitles = [...document.querySelectorAll('.fa-group > h3, .fa-group h3')].map(h => h.textContent.trim());
      const bad2 = [], multi = [];
      for (const tb of tables) for (const li of tb.querySelectorAll('li')) {
        const v = li.querySelector('.fa-axis-value')?.textContent.trim() ?? '';
        const m = v.match(/\d+[.,](\d+)/); const degGroup = /°/.test(li.textContent) || /^slant/i.test(li.querySelector('.fa-axis-name')?.textContent.trim() ?? '') || /°/.test(tb.closest('.fa-group')?.querySelector('.fa-group-unit')?.textContent || tb.parentElement?.querySelector('.fa-group-unit')?.textContent || ''); if (m && m[1].length !== 2 && !(degGroup && m[1].length === 1)) bad2.push(v + ' @' + (li.querySelector('.fa-axis-name')?.textContent.trim().slice(0, 24) ?? '?') + ' [' + li.textContent.replace(/\s+/g, ' ').trim().slice(0, 50) + ']'); // góc: 1 chữ số thập phân là đúng (Lead)
        const nm = li.querySelector('.fa-axis-name'); const lh = parseFloat(getComputedStyle(li).lineHeight) || 16;
        if (nm && (nm.getClientRects().length > 1 || li.getBoundingClientRect().height > lh * 1.9)) multi.push({ name: nm.textContent.trim().slice(0, 30), h: Math.round(li.getBoundingClientRect().height) });
      }
      const units = [...document.querySelectorAll('.fa-group-unit')].map(u => u.textContent.trim());
      // Sentence case (Lead): chữ hoa đầu câu, còn lại thường; cấm Title Case ("Letter Structure") và ALL CAPS.
      const bareT = x => x.replace(/[^\p{L}\s]/gu, '').trim();
      const sentenceCase = groupTitles.length > 0 && groupTitles.every(x => { const t = bareT(x), w = t.split(/\s+/); const allCaps = t.length > 3 && t === t.toLocaleUpperCase('vi'); const titleCase = w.slice(1).some(y => y.length > 1 && y[0] === y[0].toLocaleUpperCase('vi') && y[0] !== y[0].toLocaleLowerCase('vi')); return !allCaps && !titleCase; });
      for (const th of ['light', 'dark']) { root93.dataset.theme = th; await settle(700); await snap('093-anat-table-1280-' + th); }
      if (was93 === undefined) delete root93.dataset.theme; else root93.dataset.theme = was93;
      await log('093-anat-table', tables.length >= 1 && bad2.length === 0 && multi.length === 0 && sentenceCase, { tables: tables.length, bad2: bad2.slice(0, 6), multi: multi.slice(0, 6), units, groupTitles, sentenceCase, rowUnits: [...document.querySelectorAll('.fa-group-table .fa-axis-value small')].length, w: window.innerWidth });
      await win93(1400, 900);
      // Trùng tên TTF/OTF
      const sn = () => [...document.querySelectorAll('[data-testid=face-format][data-samename]')];
      try { await inv('add_source', { path: '__QA_DIR__/J' }); } catch (e) {}
      side93().find(b => /^Tất cả/.test(b.textContent.trim()))?.click(); await sleep(400);
      await wait(() => cells93().some(c => /OTF/.test(c.textContent)), 40000); await settle(800);
      await wait(() => sn().length > 0, 10000);
      const pair = sn(); const plain = [...document.querySelectorAll('[data-testid=face-format]:not([data-samename])')][0];
      const note = document.querySelector('[data-testid=same-name-note]');
      const fw = el => el && getComputedStyle(el).fontWeight; const cl = el => el && getComputedStyle(el).color;
      await snap('093-same-name');
      const bolder = pair.length > 0 && plain && (Number(fw(pair[0])) > Number(fw(plain)) || cl(pair[0]) !== cl(plain));
      let dupOpen = false;
      if (note) { note.click(); dupOpen = !!(await wait(() => side93().find(b => /Trùng lặp/.test(b.textContent) && b.getAttribute('aria-current') === 'true') || document.querySelector('[data-testid=duplicates]'), 6000)); await snap('093-same-name-dups'); }
      await log('093-same-name-note', pair.length >= 1 && !!note && !!bolder && dupOpen, { chips: pair.length, samename: pair.slice(0, 3).map(p => p.dataset.samename), note: !!note, weights: [fw(pair[0]), fw(plain)], colors: [cl(pair[0]), cl(plain)], dupOpen });
    } catch (e) { await log('khối-lỗi: 093 anatomy/same-name', false, String(e && e.stack || e).slice(0, 400)); }
    // Sidebar rail + bảng (1.0): ảnh mở / thu gọn / bảng nổi, sáng + tối (chỉ nội dung webview; đèn giao thông không nằm trong ảnh snapshot).
    try {
      const rootS = document.documentElement, wasS = rootS.dataset.theme;
      const toggle = () => document.querySelector('.fa-rail button[aria-label="Thu gọn thanh bên"], .fa-rail button[aria-label="Mở rộng thanh bên"]');
      const collapsed = () => document.querySelector('.fa-side')?.dataset.collapsed === 'true';
      document.querySelector('[data-nav-id=all]')?.click(); await settle(400);
      document.querySelectorAll('.fa-toast > button:last-child').forEach(b => b.click());
      let okS = true;
      for (const th of ['light', 'dark']) {
        rootS.dataset.theme = th; await settle(500);
        if (collapsed()) { toggle()?.click(); await settle(600); }
        document.querySelector('[data-rail-area=library]')?.click(); await settle(300);
        await snap('sidebar-open-' + th);
        toggle()?.click(); await settle(600);
        okS = okS && collapsed();
        await snap('sidebar-collapsed-' + th);
        document.querySelector('[data-rail-area=sets]')?.click(); await settle(500);
        const fly = document.querySelector('[data-testid=side-panel]')?.dataset.fly === 'true';
        okS = okS && fly;
        await snap('sidebar-fly-' + th);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(300);
        okS = okS && document.querySelector('[data-testid=side-panel]')?.dataset.fly === 'false';
        toggle()?.click(); await settle(600);
      }
      if (wasS === undefined) delete rootS.dataset.theme; else rootS.dataset.theme = wasS;
      await log('sidebar-rail-states', okS && !collapsed(), { collapsedAtEnd: collapsed() });
    } catch (e) { await log('khối-lỗi: sidebar rail', false, String(e && e.stack || e).slice(0, 400)); }
    // Smart Set thật (create_smart_set trên dữ liệu tạm): dòng ở sidebar có icon riêng (không chấm màu), kéo thả không thả vào được, menu có Sửa điều kiện.
    try {
      const sm = await inv('create_smart_set', { name: 'QA Smart Serif', color: null, rules: { match: 'all', rules: [{ field: 'format', op: 'is', value: 'ttf' }] } });
      window.dispatchEvent(new Event('focus')); await settle(900);
      document.querySelector('[data-rail-area=sets]')?.click(); await settle(500);
      const rowS = () => [...document.querySelectorAll('[data-pane=sets] .fa-nav')].find(b => /QA Smart Serif/.test(b.getAttribute('aria-label') || ''));
      const gotRow = await wait(() => rowS(), 8000);
      const list = await inv('list_collections');
      const flag = list.find(c => c.id === sm.id)?.smart === true;
      const noSwatch = !!gotRow && !gotRow.querySelector('.fa-swatch') && !!gotRow.querySelector('svg');
      const noDrop = !!gotRow && !gotRow.closest('.fa-nav-wrap')?.hasAttribute('data-drop-col');
      const rootT = document.documentElement, wasT = rootT.dataset.theme;
      // Chờ mọi chuyển động hữu hạn (đổi theme, mở hộp, mờ dần) kết thúc trước khi chụp, để ảnh không dính nửa chừng.
      const calm = async () => { await settle(300); for (let k = 0; k < 30 && document.getAnimations().some(a => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity); k++) await sleep(100); await settle(300); };
      for (const th of ['light', 'dark']) { rootT.dataset.theme = th; await calm(); await snap('sidebar-smart-set-' + th); }
      if (wasT === undefined) delete rootT.dataset.theme; else rootT.dataset.theme = wasT;
      let items = [];
      for (const th of ['light', 'dark']) {
        rootT.dataset.theme = th; await calm();
        rowS()?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 140 })); await calm();
        items = [...document.querySelectorAll('[role=menuitem]')].map(x => x.textContent);
        await snap('sidebar-smart-set-menu-' + th);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await calm();
      }
      if (wasT === undefined) delete rootT.dataset.theme; else rootT.dataset.theme = wasT;
      const menuOk = items.some(x => /Sửa điều kiện/.test(x)) && items.some(x => /Xoá Smart Set/.test(x)) && !items.some(x => /Nhân bản/.test(x));
      await log('sidebar-smart-set-row', flag && noSwatch && noDrop && menuOk, { flag, noSwatch, noDrop, items });
      // Hộp soạn mở từ "Smart Set mới…" (cổng openSmartSetEditor) và trang Smart Set (chip luật, nút Bật N font).
      document.querySelector('[data-testid=side-add-set]')?.click(); await settle(400);
      [...document.querySelectorAll('[role=menuitem]')].find(x => /Smart Set mới/.test(x.textContent))?.click();
      const ed = await wait(() => document.querySelector('.fa-smart-editor'), 6000); await calm();
      let edBg = '';
      for (const th of ['light', 'dark']) { rootT.dataset.theme = th; await calm(); const cs = ed ? getComputedStyle(ed) : null; edBg = cs ? `${cs.opacity} ${cs.backgroundColor}` : ''; await snap('sidebar-smart-editor-' + th); }
      if (wasT === undefined) delete rootT.dataset.theme; else rootT.dataset.theme = wasT;
      [...document.querySelectorAll('.fa-smart-editor button')].find(b => /^(Huỷ|Hủy)$/.test(b.textContent.trim()))?.click(); await calm();
      rowS()?.click(); const page = await wait(() => document.querySelector('[data-testid=smart-bar]'), 10000); await calm();
      for (const th of ['light', 'dark']) { rootT.dataset.theme = th; await calm(); await snap('sidebar-smart-page-' + th); }
      if (wasT === undefined) delete rootT.dataset.theme; else rootT.dataset.theme = wasT;
      await log('sidebar-smart-editor-page', !!ed && !!page, { editor: !!ed, edBg, page: !!page, activate: document.querySelector('[data-testid=smart-activate]')?.textContent });
      try { await inv('delete_collection', { id: sm.id }); } catch (e) {}
    } catch (e) { await log('khối-lỗi: sidebar smart set', false, String(e && e.stack || e).slice(0, 400)); }
    await log('done', true, '');
  } catch (e) { await log('error', false, String(e && e.stack || e)); }
})();
