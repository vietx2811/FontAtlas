// FontAtlas startup script @VERSION@ (do Font Atlas cài; gỡ từ Font Atlas → Cài đặt → Tự bật font).
// Nghe afterOpen; gửi MỌI font của tài liệu cho Font Atlas (broker localhost) kèm cờ miss (status != INSTALLED): danh sách font của app có thể còn
// giữ font Font Atlas đã tắt nên "INSTALLED" chưa chắc dùng được; broker so với thư viện + trạng thái thật và chỉ bật cái đang tắt.
// Không sửa tài liệu, không mở hộp thoại; lỗi thì im lặng.
#targetengine "fontatlas"

(function () {
  var CFG = @BROKER_JSON_PATH@;                // đường dẫn broker.json của Font Atlas
  var TIMEOUT_MS = 3000;                        // không giữ InDesign quá 3 s; Font Atlas tải file đám mây chạy nốt ở nền, lần mở sau có ngay

  function readCfg() {
    try {
      var f = File(CFG);
      if (!f.exists) return null;
      f.encoding = "UTF-8"; f.open("r"); var s = f.read(); f.close();
      // KHÔNG eval nội dung tệp: chỉ lấy hai trường đã kiểm dạng (cổng là số, token là 64 ký tự hex).
      var pm = /"port"\s*:\s*(\d{1,5})\b/.exec(s), tm = /"token"\s*:\s*"([0-9a-f]{64})"/.exec(s);
      if (!pm || !tm) return null;
      var port = parseInt(pm[1], 10);
      if (!(port >= 1 && port <= 65535)) return null;
      return { port: port, token: tm[1] };
    } catch (e) { return null; }
  }
  function esc(s) { return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\u0000-\u001f]/g, " "); }

  var MAX_FONTS = 256;                          // = MAX_FONTS của broker
  function docFonts(doc) {
    var out = [], seen = {};
    var fonts = doc.fonts.everyItem().getElements();
    for (var i = 0; i < fonts.length && out.length < MAX_FONTS; i++) {
      var f = fonts[i], st, miss = true;
      try { st = f.status; miss = (st != FontStatus.INSTALLED); } catch (e) { continue; }
      var ps = "", fam = "", sty = "", nm = "";
      try { ps = f.postscriptName; } catch (e) {}
      try { fam = f.fontFamily; } catch (e) {}
      try { sty = f.fontStyleName; } catch (e) {}
      try { nm = f.name; } catch (e) {}
      var key = ps || nm;
      if (!key || seen[key]) continue;
      seen[key] = 1;
      out.push({ ps: ps, family: fam, style: sty, miss: miss });
    }
    return out;
  }

  function post(cfg, body) {
    var s = new Socket(); s.timeout = 2;
    if (!s.open("127.0.0.1:" + cfg.port, "BINARY")) return null;
    var bytes = unescape(encodeURIComponent(body));            // UTF-8 thành chuỗi byte
    s.write("POST /v1/ensure HTTP/1.1\r\nHost: 127.0.0.1:" + cfg.port + "\r\nAuthorization: Bearer " + cfg.token +
      "\r\nContent-Type: application/json\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n" + bytes);
    var t0 = new Date().getTime(), reply = "";
    while (new Date().getTime() - t0 < TIMEOUT_MS) {
      var chunk = s.read(); if (chunk) reply += chunk;
      if (!s.connected && !chunk) break;
      $.sleep(30);
    }
    s.close();
    return reply;
  }

  // Font Atlas trả busy / not_downloaded / fetching (đang tải từ Google Fonts) / failed, hoặc chưa trả lời (đang khởi động): hỏi lại sau 5 s,
  // tối đa 6 lần (giống panel CEP). Không chặn InDesign: dùng app.idleTasks (InDesign 2027 KHÔNG có app.scheduleTask; đã đo: sự kiện idle chạy
  // đều mỗi `sleep` ms trong engine "fontatlas", chỉ khi không có hộp thoại modal, vd. "Missing Fonts"; sleep = 0 thì dừng).
  var MAX_RETRY = 6, RETRY_MS = 5000, IDLE_NAME = "FontAtlasRetry";
  var AGAIN = /"status"\s*:\s*"(?:busy|not_downloaded|fetching|failed)"/;
  function needsRetry(reply) {
    if (!reply || !/^HTTP\/1\.[01] 200/.test(reply)) return true;
    return AGAIN.test(reply);
  }

  var g = $.global;
  if (!g.__fontatlasJobs) { g.__fontatlasJobs = {}; g.__fontatlasJobSeq = 0; }

  function idleTask() {
    var ts = app.idleTasks, t = null;
    for (var i = 0; i < ts.length; i++) { if (ts[i].name == IDLE_NAME) { t = ts[i]; break; } }
    if (!t) {
      t = ts.add({ name: IDLE_NAME, sleep: 0 });
      t.addEventListener(IdleEvent.ON_IDLE, function () { try { g.__fontatlasIdle(); } catch (e) {} }, false);
    }
    return t;
  }

  function send(body, n) {
    var cfg = readCfg(); if (!cfg) return;
    // lần hỏi lại thứ n: thêm "retry":n để dòng nhật ký auto-activation của Font Atlas cho thấy việc hỏi lại có chạy thật
    var reply = post(cfg, n > 0 ? body.replace(/^\{/, '{"retry":' + n + ',') : body);
    if (!needsRetry(reply) || n >= MAX_RETRY) return;
    try {
      g.__fontatlasJobs[++g.__fontatlasJobSeq] = { body: body, n: n + 1, due: new Date().getTime() + RETRY_MS - 1000 };   // -1 s: lần idle kế (mỗi ~RETRY_MS) chắc chắn xử lý được, khỏi lỡ một nhịp
      idleTask().sleep = RETRY_MS;
    } catch (e) {}
  }
  g.__fontatlasSend = send;
  g.__fontatlasIdle = function () {
    var now = new Date().getTime(), any = false, ids = [], id;
    for (id in g.__fontatlasJobs) ids.push(id);
    for (var i = 0; i < ids.length; i++) {
      var job = g.__fontatlasJobs[ids[i]];
      if (job.due > now) { any = true; continue; }
      delete g.__fontatlasJobs[ids[i]];
      g.__fontatlasSend(job.body, job.n);
    }
    for (id in g.__fontatlasJobs) any = true;
    if (!any) { try { idleTask().sleep = 0; } catch (e) {} }
  };

  function onAfterOpen(ev) {
    try {
      var doc = (ev.parent && ev.parent.constructor.name == "Document") ? ev.parent : app.activeDocument;
      var miss = docFonts(doc);
      if (!miss.length) return;
      var items = [];
      for (var j = 0; j < miss.length; j++)
        items.push('{"ps":"' + esc(miss[j].ps) + '","family":"' + esc(miss[j].family) + '","style":"' + esc(miss[j].style) + '","miss":' + (miss[j].miss ? "true" : "false") + '}');
      send('{"v":1,"app":"' + esc(app.name) + '","doc":"' + esc(doc.name) + '","fonts":[' + items.join(",") + ']}', 0);
    } catch (e) {}
  }

  // targetengine bền: chạy lại script thì gỡ listener cũ trước.
  if (g.__fontatlasListeners) { for (var k = 0; k < g.__fontatlasListeners.length; k++) { try { g.__fontatlasListeners[k].remove(); } catch (e) {} } }
  g.__fontatlasListeners = [app.addEventListener("afterOpen", onAfterOpen, false)];
})();
