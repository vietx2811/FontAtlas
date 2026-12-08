import { describe, expect, it, vi } from 'vitest';
import type { FamilyCardDto } from '../../../bindings';
import { CmdError } from '../../../api/types';
import { createPreviewSource, PreviewDropped } from '../familyPreview';

const card = (family: string) => ({ key: { source: 'google', family }, styles: [{ face: null }, { face: null }] }) as unknown as FamilyCardDto;
const flush = () => new Promise(r => setTimeout(r, 0));
type Opts = { ticket: string; priority: string };

/** Backend giả: mỗi lời xin treo tới khi test trả lời. */
function fake() {
  const calls: Array<{ opts: Opts; reply(): void; fail(e: unknown): void }> = [];
  const log: string[] = [];
  const api = {
    previewFamilyStyle: vi.fn((key: { family: string }, _i: number, opts: Opts) => new Promise((res, rej) => {
      log.push(`ask:${key.family}:${opts.priority}`);
      calls.push({ opts, reply: () => res({ file: '', url: '', axes: [], weight: null, italic: false }), fail: rej });
    })),
    gfPreviewCancel: vi.fn(async (tickets: string[]) => { log.push(`cancel:${tickets.length}`); return tickets.length; }),
  };
  return { api, calls, log, source: createPreviewSource(api as never, null) };
}

describe('xem trước qua mạng: vé, ưu tiên, huỷ (hàng đợi nằm ở backend)', () => {
  it('mỗi lời xin một vé riêng; đang rê là urgent, còn lại visible; không nạp trước', async () => {
    const f = fake();
    void f.source(card('A'), 0);
    void f.source(card('A'), 0, { urgent: true });
    await expect(f.source(card('A'), 1, { idle: true })).resolves.toBeNull();
    expect(f.calls.map(c => c.opts.priority)).toEqual(['visible', 'urgent']);
    expect(new Set(f.calls.map(c => c.opts.ticket)).size).toBe(2);
  });

  it('thẻ rời màn hình: huỷ gộp một lần, và lỗi "cancelled" thành PreviewDropped', async () => {
    const f = fake();
    const gone = new AbortController();
    const a = f.source(card('A'), 0, { signal: gone.signal });
    const b = f.source(card('B'), 0, { signal: gone.signal });
    a.catch(() => {}); b.catch(() => {});
    gone.abort();
    await flush();
    expect(f.api.gfPreviewCancel).toHaveBeenCalledTimes(1);
    expect(f.api.gfPreviewCancel).toHaveBeenCalledWith(f.calls.map(c => c.opts.ticket));
    f.calls[0]!.fail(new CmdError('cancelled', 'x'));
    f.calls[1]!.fail(new CmdError('offline', 'x'));
    await expect(a).rejects.toBeInstanceOf(PreviewDropped);
    await expect(b).rejects.toMatchObject({ code: 'offline' });
  });

  it('xin lại ngay trong cùng lượt: lời xin urgent đi TRƯỚC lệnh huỷ vé cũ, để backend không dừng rồi tải lại', async () => {
    const f = fake();
    const first = new AbortController();
    void f.source(card('A'), 0, { signal: first.signal });
    first.abort(); // cleanup của effect
    void f.source(card('A'), 0, { urgent: true }); // effect chạy lại
    await flush();
    expect(f.log).toEqual(['ask:A:visible', 'ask:A:urgent', 'cancel:1']);
  });

  it('tín hiệu đã huỷ thì không xin; xin xong rồi mới huỷ thì không gọi lệnh huỷ', async () => {
    const f = fake();
    const off = new AbortController(); off.abort();
    await expect(f.source(card('A'), 0, { signal: off.signal })).rejects.toBeInstanceOf(PreviewDropped);
    expect(f.api.previewFamilyStyle).not.toHaveBeenCalled();
    const later = new AbortController();
    const p = f.source(card('A'), 0, { signal: later.signal });
    f.calls[0]!.reply();
    await p;
    later.abort();
    await flush();
    expect(f.api.gfPreviewCancel).not.toHaveBeenCalled();
  });
});
