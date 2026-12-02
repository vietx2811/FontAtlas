import { describe, expect, it } from 'vitest';
import { CmdError } from '../types';
import { createMockApi } from '../mock';
import type { TaskEvent } from '../taskTypes';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const find = async (api: ReturnType<typeof createMockApi>, query: string) => (await api.gfCatalogSearch({ offset: 0, limit: 1, query })).items[0];

describe('mock Online Sources (hợp đồng 02: gf_*)', () => {
  it('danh mục ~1.900 họ; lọc theo category, trục, tiếng Việt, trạng thái; tìm theo tên', async () => {
    const api = createMockApi({ online: { active: ['Roboto'], downloaded: ['Lato'] } });
    expect(await api.gfCatalogStatus()).toMatchObject({ available: true, familyCount: 1900, offline: false, enabled: true });
    expect((await api.gfCatalogSearch({ offset: 0, limit: 5 })).total).toBe(1900);
    const serif = await api.gfCatalogSearch({ offset: 0, limit: 2000, category: ['serif'] });
    expect(serif.items.every(r => r.category === 'serif')).toBe(true);
    const both = await api.gfCatalogSearch({ offset: 0, limit: 2000, axes: ['wght', 'wdth'] });
    expect(both.items.length).toBeGreaterThan(0);
    expect(both.items.every(r => r.axes.includes('wght') && r.axes.includes('wdth'))).toBe(true);
    const vi = await api.gfCatalogSearch({ offset: 0, limit: 2000, vietnamese: true });
    expect(vi.items.every(r => r.subsets.includes('vietnamese'))).toBe(true);
    expect((await api.gfCatalogSearch({ offset: 0, limit: 10, state: ['active'] })).items.map(r => r.family)).toEqual(['Roboto']);
    expect((await api.gfCatalogSearch({ offset: 0, limit: 10, query: 'zzzz' })).total).toBe(0);
    expect((await find(api, 'be vietnam'))?.family).toBe('Be Vietnam Pro');
  });

  it('tải + bật là một việc ở TaskHub: có tiến độ rồi xong, họ thành active', async () => {
    const api = createMockApi({ online: { stepMs: 5 } });
    const ev: TaskEvent[] = [];
    await api.taskSubscribe(e => ev.push(e));
    const id = await api.gfDownload('Open Sans', true);
    expect(id).toMatch(/^gf-/);
    await wait(150);
    expect(ev.some(e => e.type === 'upsert' && e.task.titleKey === 'task.gfDownload' && e.task.groupKey === 'gf:Open Sans')).toBe(true);
    expect(ev.at(-1)).toMatchObject({ type: 'removed', outcome: 'done' });
    expect((await find(api, 'Open Sans'))?.state).toBe('active');
  });

  it('tải lỗi báo failed kèm khoá lỗi; công tắc tắt thì lệnh mạng ném disabled; họ lạ ném not_in_catalog', async () => {
    const api = createMockApi({ online: { stepMs: 5, failFamily: 'Open Sans' } });
    const ev: TaskEvent[] = [];
    await api.taskSubscribe(e => ev.push(e));
    await api.gfDownload('Open Sans', true);
    await wait(100);
    expect(ev.at(-1)).toMatchObject({ type: 'removed', outcome: 'failed', errorKey: 'on.err.download' });
    await expect(api.gfDownload('Không có', true)).rejects.toMatchObject({ code: 'not_in_catalog' });
    await api.setSettings({ onlineSourcesEnabled: false } as never);
    expect((await api.gfCatalogStatus()).enabled).toBe(false);
    await expect(api.gfCatalogSearch({ offset: 0, limit: 1 })).rejects.toMatchObject({ code: 'disabled' });
    await expect(api.gfDownload('Lato', true)).rejects.toBeInstanceOf(CmdError);
  });

  it('gỡ bản tải rồi hoàn tác trả lại đúng trạng thái; danh sách cập nhật; xem trước cho từng họ', async () => {
    const api = createMockApi({ online: { downloaded: ['Lato'], update: ['Lora'] } });
    const rm = await api.gfRemoveDownload('Lato');
    expect(rm.trashed).toBeGreaterThan(0);
    expect((await find(api, 'Lato'))?.state).toBe('notDownloaded');
    await api.gfUndoRemove(rm.undoToken);
    expect((await find(api, 'Lato'))?.state).toBe('downloaded');
    expect(await api.gfUpdatesList()).toEqual([{ family: 'Lora', fromCommit: '9f8e7d6', toCommit: 'a1b2c3d' }]);
    expect(await api.gfPreviewFetch(['Lato'])).toEqual([{ family: 'Lato', url: 'mock-preview://Lato' }]);
    expect((await api.gfFamilyDetail('Lato')).provenance?.repoCommit).toBe('a1b2c3d');
  });

  it('đổi thư mục là một việc ở khay Tác vụ; không ghi được thì ném not_writable', async () => {
    const api = createMockApi({ online: { downloaded: ['Lato'], stepMs: 5 } });
    const ev: TaskEvent[] = [];
    await api.taskSubscribe(e => ev.push(e));
    expect(await api.gfManagedFolderChange('/Volumes/X/gf', true)).toMatch(/^gfdir-/);
    await wait(60);
    expect(ev.at(-1)).toMatchObject({ outcome: 'done' });
    expect(await api.gfManagedFolder()).toMatchObject({ path: '/Volumes/X/gf', writable: true });
    const ro = createMockApi({ online: { dirReadOnly: true } });
    await expect(ro.gfManagedFolderChange('/x', false)).rejects.toMatchObject({ code: 'not_writable' });
  });
});
