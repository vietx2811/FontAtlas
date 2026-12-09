import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CmdError } from '../../api';
import { createMockApi } from '../../api/mock';
import { useNoticeStore } from '../notices';
import { useInboxStore } from '../inbox';
import { resetUpdate, startUpdateSync, updateAndRestart, useUpdateStore } from '../update';

const notices = () => useNoticeStore.getState().notices;
beforeEach(() => { resetUpdate(); useNoticeStore.setState({ notices: [] }); useInboxStore.setState({ items: [] }); });

describe('update sync', () => {
  it('tells the user once about a new version, with an update-and-restart button that stays until closed', async () => {
    const api = createMockApi({ update: { version: '0.9.1' } });
    await startUpdateSync(api);
    await api.updateCheck();
    await api.updateCheck();
    expect(notices()).toHaveLength(1);
    expect(notices()[0].text).toContain('0.9.1');
    expect(notices()[0].action?.label).toBe('Cập nhật & mở lại');
    expect(notices()[0].ttlMs).toBe(Infinity);
    expect(useUpdateStore.getState().status?.phase).toBe('available');
  });

  it('also announces a version the launch check found before the screen was listening', async () => {
    const api = createMockApi({ update: { version: '0.9.1' } });
    await api.updateCheck();
    await startUpdateSync(api);
    expect(notices()).toHaveLength(1);
  });

  it('says nothing when up to date, disabled, or when the automatic check failed', async () => {
    for (const update of [{}, { disabled: true }, { checkError: 'update_network' }]) {
      resetUpdate();
      const api = createMockApi({ update });
      await startUpdateSync(api);
      await api.updateCheck().catch(() => undefined);
      expect(notices()).toHaveLength(0);
    }
  });

  it('puts the new version in the notification center, and drops a stale one once up to date', async () => {
    const api = createMockApi({ update: { version: '0.9.1' } });
    await startUpdateSync(api);
    await api.updateCheck();
    expect(useInboxStore.getState().items).toMatchObject([{ key: 'update', group: 'action', icon: 'up', action: { label: 'Cập nhật & mở lại' } }]);
    resetUpdate();
    const fresh = createMockApi({ update: {} });
    await startUpdateSync(fresh);
    await fresh.updateCheck();
    expect(useInboxStore.getState().items).toEqual([]);
  });

  it('downloads, then installs', async () => {
    const api = createMockApi({ update: { version: '0.9.1' } });
    await startUpdateSync(api);
    await api.updateCheck();
    const dl = vi.spyOn(api, 'updateDownload'); const install = vi.spyOn(api, 'updateInstall');
    await updateAndRestart(api);
    expect(dl).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledTimes(1);
    expect(dl.mock.invocationCallOrder[0]).toBeLessThan(install.mock.invocationCallOrder[0]);
  });

  it('explains a failed install in plain words and does not claim success', async () => {
    const api = createMockApi({ update: { version: '0.9.1' } });
    await startUpdateSync(api);
    await api.updateCheck();
    vi.spyOn(api, 'updateInstall').mockRejectedValue(new CmdError('update_busy', 'x'));
    await updateAndRestart(api);
    const last = notices().at(-1)!;
    expect(last.kind).toBe('error');
    expect(last.text).toBe('Font Atlas đang chuyển tệp. Chờ xong rồi cài bản cập nhật.');
  });
});
