import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useNoticeStore } from '../../../store/notices';
import { downloadSourceToMac } from '../../../store/cloudDownload';
import { FolderChoiceDialog } from '../../library/FolderChoiceDialog';
import { CloudAsk, resetCloudAsk } from '../CloudAsk';

afterEach(() => { cleanup(); resetCloudAsk(); useNoticeStore.setState({ notices: [] }); vi.restoreAllMocks(); });

describe('cloud: hỏi, dừng, mặc định chép', () => {
  const src = async () => ({ ...(await createMockApi().listSources())[1], cloudConfirm: { count: 900, bytes: 3 * 2 ** 30 } });

  it('hỏi trước khi tải nguồn quá lớn; "Để sau" không tải và không hỏi lại', async () => {
    const api = createMockApi(); const s = await src(); const spy = vi.spyOn(api, 'sourceDownloadCloud');
    const view = render(<CloudAsk api={api} sources={[s]} />);
    expect(screen.getByTestId('cloud-ask').textContent).toMatch(/900/);
    fireEvent.click(screen.getByTestId('cloud-ask-no'));
    view.rerender(<CloudAsk api={api} sources={[s]} />);
    expect(screen.queryByTestId('cloud-ask')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('đồng ý thì gọi Tải về máy', async () => {
    const api = createMockApi(); const s = await src(); const spy = vi.spyOn(api, 'sourceDownloadCloud');
    render(<CloudAsk api={api} sources={[s]} />);
    await act(async () => { fireEvent.click(screen.getByTestId('cloud-ask-yes')); });
    expect(spy.mock.calls[0][0]).toBe(s.id);
  });

  it('tự dừng sau nhiều lỗi: thông báo có Thử lại, bấm thì chạy lại', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'sourceDownloadCloud').mockResolvedValue({ total: 10, downloaded: 2, failed: 3, cancelled: false, stopped: true, rescanQueued: false, firstFailureCode: 'cloud_timeout' });
    await downloadSourceToMac(api, { id: 2, name: 'X' });
    const n = useNoticeStore.getState().notices.at(-1)!;
    expect(n.kind).toBe('error'); expect(n.action).toBeTruthy();
    await act(async () => { n.action!.run(); });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('thư mục trên ổ cloud: "Chép vào Library" là lựa chọn mặc định; thư mục thường vẫn là Theo dõi', () => {
    render(<FolderChoiceDialog name="a" path="/Users/me/Library/CloudStorage/OneDrive-X/a" onChoose={() => {}} onClose={() => {}} />);
    expect(screen.getByTestId('drop-copy').className).toMatch(/primary/);
    cleanup();
    render(<FolderChoiceDialog name="a" path="/Users/me/Fonts/a" onChoose={() => {}} onClose={() => {}} />);
    expect(screen.getByTestId('drop-watch').className).toMatch(/primary/);
  });
});
