// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { createMockApi } from '../../../api/mock';
import { useCloudDownloadStore } from '../../../store/cloudDownload';
import { CloudBanner } from '../CloudBanner';
import { libraryEmpty } from '../zeroStates';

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
    fireEvent.click(screen.getByTestId('cloud-banner-copy'));
    expect(sync).toHaveBeenCalledWith(target.id, true);
    cleanup();
    useCloudDownloadStore.getState().set(target.id, { done: 2, total: 9, failed: 0, cancelling: false });
    render(<CloudBanner api={api} targets={[target]} count={18} />);
    expect(screen.getByTestId('cloud-banner-progress').textContent).toContain('2');
    expect(screen.queryByTestId('cloud-banner-dl')).toBeNull();
    useCloudDownloadStore.getState().set(target.id, null);
  });
});
