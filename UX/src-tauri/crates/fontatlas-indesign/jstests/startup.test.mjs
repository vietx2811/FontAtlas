// Chạy FontAtlas_Startup.jsx trong vm với ExtendScript giả: afterOpen gửi ensure; busy/fetching/failed/chưa trả lời → hỏi lại tối đa 6 lần
// bằng app.idleTasks (InDesign 2027 không có app.scheduleTask; xem ghi chú trong script).
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

const SRC = fs.readFileSync(new URL("../script/FontAtlas_Startup.jsx", import.meta.url), "utf8");
const TOKEN = "a".repeat(64);

function setup(replies) {
  const posts = [], listeners = [];
  let clock = 1000;
  const idle = { tasks: [] };
  let i = 0;
  class Document {}
  const doc = new Document();
  doc.name = "poster.indd";
  doc.fonts = { everyItem: () => ({ getElements: () => [{ status: "MISSING", postscriptName: "RobotoFAGF-Regular", fontFamily: "Roboto FAGF", fontStyleName: "Regular", name: "Roboto FAGF\tRegular" }] }) };
  const app = { name: "Adobe InDesign 2027", activeDocument: doc, addEventListener: (n, f) => { listeners.push(f); return { remove() {} }; }, idleTasks: Object.assign([], {
    add(o) { const t = { name: o.name, sleep: o.sleep, handlers: [], addEventListener(_t, f) { this.handlers.push(f); } }; this.push(t); idle.tasks.push(t); return t; },
  }) };
  function Socket() {
    let reply = "", conn = false;
    this.timeout = 0;
    this.open = () => { conn = true; return true; };
    this.write = (b) => { posts.push(b); const r = replies[Math.min(i++, replies.length - 1)]; reply = r === null ? "" : r; if (r === null) conn = false; };
    this.read = () => { const r = reply; reply = ""; if (!r) conn = false; return r; };
    Object.defineProperty(this, "connected", { get: () => conn });
    this.close = () => {};
  }
  function File(p) { return { exists: true, encoding: "", open() {}, close() {}, read: () => `{"port": 4567, "token": "${TOKEN}"}` }; }
  const FakeDate = function () { return { getTime: () => clock }; };
  const ctx = { app, Socket, File, $: { global: undefined, sleep() { clock += 30; } }, FontStatus: { INSTALLED: "INSTALLED" }, IdleEvent: { ON_IDLE: "onIdle" }, unescape, encodeURIComponent, Date: FakeDate, parseInt };
  vm.createContext(ctx);
  ctx.$.global = vm.runInContext("globalThis", ctx);
  vm.runInContext(SRC.replace(/^#targetengine.*$/m, "").replace("@VERSION@", "1").replace("@BROKER_JSON_PATH@", '"/x/broker.json"'), ctx);
  const open = () => listeners[0]({ parent: doc });
  // mô phỏng InDesign: mỗi `sleep` ms rảnh thì phát sự kiện idle, cho tới khi sleep = 0. Trả số lần idle đã phát.
  const runTasks = () => {
    let ran = 0;
    for (let guard = 0; guard < 100; guard++) {
      const t = idle.tasks[0];
      if (!t || !t.sleep) break;
      assert.equal(t.sleep, 5000);
      clock += t.sleep; ran++;
      t.handlers.forEach((h) => h({}));
    }
    return ran;
  };
  return { posts, idle, open, runTasks };
}
const http = (results) => `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ ok: true, results })}`;
const st = (s) => http([{ name: "RobotoFAGF-Regular", status: s }]);

test("trả activated: không hỏi lại", () => {
  const t = setup([st("activated")]);
  t.open();
  assert.equal(t.posts.length, 1);
  assert.match(t.posts[0], /"family":"Roboto FAGF"/);
  assert.equal((t.idle.tasks[0]?.sleep ? 1 : 0), 0);
});

for (const s of ["fetching", "busy", "not_downloaded", "failed"]) {
  test(`trả ${s}: hỏi lại sau 5 s, tối đa 6 lần`, () => {
    const t = setup([st(s)]);
    t.open();
    const rounds = t.runTasks();
    assert.equal(rounds, 6);
    assert.equal(t.posts.length, 7, "1 lần đầu + 6 lần hỏi lại");
    assert.ok(!/"retry"/.test(t.posts[0]), "lần đầu không có retry");
    t.posts.slice(1).forEach((b, i) => assert.match(b, new RegExp(`^POST[^{]*\\{"retry":${i + 1},"v":1`)));
  });
}

test("fetching rồi activated: dừng ngay khi xong", () => {
  const t = setup([st("fetching"), st("fetching"), st("activated")]);
  t.open();
  while (t.runTasks());
  assert.equal(t.posts.length, 3);
});

test("Font Atlas chưa trả lời (đang khởi động): hỏi lại như busy", () => {
  const t = setup([null, st("activated")]);
  t.open();
  while (t.runTasks());
  assert.equal(t.posts.length, 2);
});

test("missing thật (không có trên Google): không hỏi lại", () => {
  const t = setup([st("missing")]);
  t.open();
  assert.equal((t.idle.tasks[0]?.sleep ? 1 : 0), 0);
});

test("mỗi lần mở chỉ hẹn một việc hỏi lại", () => {
  const t = setup([st("fetching")]);
  t.open();
  assert.equal((t.idle.tasks[0]?.sleep ? 1 : 0), 1);
});
