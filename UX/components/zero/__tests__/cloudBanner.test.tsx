// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { createMockApi } from '../../../api/mock';
import { useCloudDownloadStore } from '../../../store/cloudDownload';
import { CloudBanner, downloadAll } from '../CloudBanner';
import { downloadTargets, libraryEmpty } from '../zeroStates';

afterEach(cleanup);

describe('Font còn trên đám mây ở Tất cả', () => {
  it('thư viện trống: nói số font trên đám mây, có Tải về và Chép vào Library — kể cả khi còn nguồn rỗng khác', async () => {
    const api = createMockApi();
    const [a, b] = await api.listSources();
    const e = libraryEmpty({ view: 'all', tag: null, query: '', viOnly: false, scanning: false, access: {}, cloud: {}, sources: [{ ...a, faceCount: 0, cloudOnlyCount: 0, lastScan: null }, { ...b, faceCount: 0, cloudOnlyCount: 7 }] });
    expect(e.kind).toBe('source-cloud');
    expect(e.text).toContain('7');
    expect([e.action?.id, e.secondary?.id]).toEqual(['download', 'lib-copy']);
  });
  it('dải nhỏ: hai lệnh; đang tải thì tiến độ thay cho nút', async () => {
    const api = createMockApi();
    const target = (await api.listSources())[1];
    const sync = vi.spyOn(api, 'sourceSetAutoSync');
    render(<CloudBanner api={api} targets={[target]} count={18} />);
    expect(screen.getByTestId('cloud-banner').textContent).toContain('18');
    expect(screen.queryByTestId('cloud-banner-copy')).toBeNull(); // hai lệnh nằm trong thẻ, chỉ hiện khi bấm chip
    fireEvent.click(screen.getByTestId('cloud-banner'));
    expect(screen.getByTestId('cloud-banner-dl')).toBeTruthy();
    fireEvent.click(screen.getByTestId('cloud-banner-copy'));
    expect(screen.queryByTestId('cloud-popover')).toBeNull();
    expect(sync).toHaveBeenCalledWith(target.id, true);
    cleanup();
    useCloudDownloadStore.getState().set(target.id, { done: 2, total: 9, failed: 0, cancelling: false });
    render(<CloudBanner api={api} targets={[target]} count={18} />);
    expect(screen.getByTestId('cloud-banner-progress').textContent).toContain('2');
    fireEvent.click(screen.getByTestId('cloud-banner'));
    expect(screen.queryByTestId('cloud-banner-dl')).toBeNull();
    expect(screen.getByTestId('cloud-banner-cancel')).toBeTruthy();
    useCloudDownloadStore.getState().set(target.id, null);
  });
});

describe('Tải cả nhiều nguồn', () => {
  const report = (cancelled: boolean) => ({ total: 1, downloaded: cancelled ? 0 : 1, failed: 0, cancelled, stopped: false, rescanQueued: false, firstFailureCode: null });
  const three = async () => {
    const api = createMockApi();
    const base = (await api.listSources())[1];
    const targets = [11, 12, 13].map(id => ({ ...base, id, name: `S${id}`, cloudOnlyCount: 4, faceCount: 1 }));
    return { api, targets };
  };

  it('huỷ ở nguồn đầu → hai nguồn sau không chạy', async () => {
    const { api, targets } = await three();
    let finish!: () => void;
    const dl = vi.spyOn(api, 'sourceDownloadCloud').mockImplementation(() => new Promise(res => { finish = () => res(report(true)); }));
    const done = downloadAll(api, targets);
    render(<CloudBanner api={api} targets={targets} count={12} />);
    fireEvent.click(screen.getByTestId('cloud-banner'));
    fireEvent.click(screen.getByTestId('cloud-banner-cancel'));
    finish(); await done;
    expect(dl).toHaveBeenCalledTimes(1);
  });

  it('bấm Tải về máy: tải lần lượt cả ba; hết việc thì dải biến mất', async () => {
    const { api, targets } = await three();
    const dl = vi.spyOn(api, 'sourceDownloadCloud').mockResolvedValue(report(false));
    const view = render(<CloudBanner api={api} targets={targets} count={12} />);
    fireEvent.click(screen.getByTestId('cloud-banner'));
    fireEvent.click(screen.getByTestId('cloud-banner-dl'));
    await vi.waitFor(() => expect(dl).toHaveBeenCalledTimes(3));
    expect(dl.mock.calls.map(c => c[0])).toEqual([11, 12, 13]);
    view.rerender(<CloudBanner api={api} targets={[]} count={0} />);
    expect(screen.queryByTestId('cloud-banner')).toBeNull(); // 0 font trên cloud → không chip
  });

  it('nguồn tắt hoặc rút ổ không làm hiện trạng thái cloud', async () => {
    const { targets } = await three();
    const off = targets.map((s, i) => ({ ...s, faceCount: 0, enabled: i !== 0, available: i === 0 }));
    off[1] = { ...off[1], available: false }; off[2] = { ...off[2], available: false };
    off[0] = { ...off[0], enabled: false };
    expect(downloadTargets('all', off)).toHaveLength(0);
    expect(libraryEmpty({ view: 'all', tag: null, query: '', viOnly: false, scanning: false, access: {}, cloud: {}, sources: off }).kind).toBe('sources-empty');
  });
});
