import { describe, expect, it } from 'vitest';
import { CmdError } from '../types';
import { createMockApi } from '../mock';
import type { TaskEvent } from '../taskTypes';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

describe('mock Online Sources', () => {
  it('danh mục ~1.900 họ; lọc theo Class, trục, tiếng Việt, trạng thái; tìm theo tên', async () => {
    const api = createMockApi({ online: { active: ['Roboto'], downloaded: ['Lato'] } });
    expect((await api.gfList({ offset: 0, limit: 5 })).total).toBe(1900);
    const serif = await api.gfList({ offset: 0, limit: 2000, categories: ['serif'] });
    expect(serif.rows.every(r => r.category === 'serif')).toBe(true);
    const both = await api.gfList({ offset: 0, limit: 2000, axes: ['wght', 'wdth'] });
    expect(both.rows.length).toBeGreaterThan(0);
    expect(both.rows.every(r => r.axes.includes('wght') && r.axes.includes('wdth'))).toBe(true);
    expect((await api.gfList({ offset: 0, limit: 10, states: ['active'] })).rows.map(r => r.family)).toEqual(['Roboto']);
    expect((await api.gfList({ offset: 0, limit: 10, search: 'zzzz' })).total).toBe(0);
    expect((await api.gfList({ offset: 0, limit: 10, search: 'be vietnam' })).rows[0]?.family).toBe('Be Vietnam Pro');
  });

  it('tải + bật là một việc ở TaskHub: có tiến độ rồi xong, họ thành active', async () => {
    const api = createMockApi({ online: { stepMs: 5 } });
    const ev: TaskEvent[] = [];
    await api.taskSubscribe(e => ev.push(e));
    const job = await api.gfDownload('Lato');
    expect(job.family).toBe('Lato');
    await wait(120);
    expect(ev.some(e => e.type === 'upsert' && e.task.titleKey === 'online.job.download' && e.task.groupKey === 'gf:Lato')).toBe(true);
    expect(ev.at(-1)).toMatchObject({ type: 'removed', outcome: 'done' });
    expect((await api.gfList({ offset: 0, limit: 5, search: 'Lato' })).rows[0]?.state).toBe('active');
  });

  it('tải lỗi báo failed kèm khoá lỗi; công tắc tắt thì mọi lệnh mạng ném online_disabled', async () => {
    const api = createMockApi({ online: { stepMs: 5, failFamily: 'Lato' } });
    const ev: TaskEvent[] = [];
    await api.taskSubscribe(e => ev.push(e));
    await api.gfDownload('Lato');
    await wait(80);
    expect(ev.at(-1)).toMatchObject({ type: 'removed', outcome: 'failed', errorKey: 'online.err.download' });
    await api.onlineSetEnabled(false);
    await expect(api.gfList({ offset: 0, limit: 1 })).rejects.toMatchObject({ code: 'online_disabled' });
    await expect(api.gfDownload('Lato')).rejects.toBeInstanceOf(CmdError);
  });

  it('gỡ bản tải rồi hoàn tác trả lại đúng trạng thái; đổi thư mục báo số họ đã chuyển', async () => {
    const api = createMockApi({ online: { downloaded: ['Lato'] } });
    const rm = await api.gfRemove('Lato');
    expect((await api.gfList({ offset: 0, limit: 1, search: 'Lato' })).rows[0]?.state).toBe('remote');
    await api.gfUndoRemove(rm.undoToken);
    expect((await api.gfList({ offset: 0, limit: 1, search: 'Lato' })).rows[0]?.state).toBe('downloaded');
    expect(await api.onlineSetDir('/Volumes/X/gf', true)).toEqual({ dir: '/Volumes/X/gf', moved: 1 });
    expect((await api.onlineStatus()).managedDir).toBe('/Volumes/X/gf');
  });
});
