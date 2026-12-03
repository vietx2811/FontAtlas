import { useEffect, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { SettingsDto } from '../../../api';
import { setLocale, t } from '../../../i18n';
import { AI_SHARE_ERR_CODES, AI_SHARE_NOTICE_KEY, AiShareFiles } from '../AiShareFiles';

type Api = ReturnType<typeof createMockApi>;
const nowSec = () => Math.floor(Date.now() / 1000);
afterEach(() => { cleanup(); setLocale('vi'); });

const Harness = ({ api }: { api: Api }) => {
  const [s, setS] = useState<SettingsDto | null>(null);
  useEffect(() => { void api.getSettings().then(setS); }, [api]);
  return s ? <AiShareFiles api={api} s={s} patch={async p => { setS({ ...(await api.setSettings(p)) }); }} /> : null;
};
const sw = (k: 'paths' | 'files') => screen.findByTestId(`ai-sf-${k}-switch`);

describe('Settings → Kết nối AI → gửi đường dẫn/file', () => {
  it('hai công tắc mặc định TẮT; bật lần đầu hỏi cảnh báo giấy phép, Huỷ thì giữ tắt', async () => {
    const api = createMockApi();
    render(<Harness api={api} />);
    expect((await sw('paths')).getAttribute('aria-checked')).toBe('false');
    expect((await sw('files')).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(await sw('files'));
    const warn = await screen.findByTestId('ai-sf-warn');
    expect(warn.textContent).toMatch(/nhà cung cấp/); expect(warn.textContent).toMatch(/trách nhiệm/);
    fireEvent.click(screen.getByTestId('ai-sf-cancel'));
    await waitFor(() => expect(screen.queryByTestId('ai-sf-warn')).toBeNull());
    expect((await api.getSettings()).aiMcpFiles).toBe(false);
    expect(await api.getSetting(AI_SHARE_NOTICE_KEY)).toBeNull();
    expect(screen.getByTestId('ai-sf-adobe').textContent).toMatch(/Adobe CC/);
  });
  it('xác nhận: bật, nhớ đã đọc (công tắc kia bật thẳng), tắt không cần hỏi', async () => {
    const api = createMockApi();
    render(<Harness api={api} />);
    fireEvent.click(await sw('files'));
    fireEvent.click(await screen.findByTestId('ai-sf-confirm'));
    await waitFor(async () => expect((await api.getSettings()).aiMcpFiles).toBe(true));
    expect(await api.getSetting(AI_SHARE_NOTICE_KEY)).toBe('1');
    fireEvent.click(await sw('paths'));
    await waitFor(async () => expect((await api.getSettings()).aiMcpPaths).toBe(true));
    expect(screen.queryByTestId('ai-sf-warn')).toBeNull();
    fireEvent.click(await sw('files'));
    await waitFor(async () => expect((await api.getSettings()).aiMcpFiles).toBe(false));
  });
  it('lỗi lưu: báo và giữ nguyên', async () => {
    const api = createMockApi(); await api.setSetting(AI_SHARE_NOTICE_KEY, '1');
    api.setSettings = async () => { throw new Error('x'); };
    render(<Harness api={api} />);
    fireEvent.click(await sw('paths'));
    await screen.findByTestId('ai-sf-error');
    expect((await sw('paths')).getAttribute('aria-checked')).toBe('false');
  });
  it('nhật ký gửi: liệt kê (mới nhất trước), không tên font; rỗng thì nói rõ; bản chưa hỗ trợ thì ẩn', async () => {
    const api = createMockApi({ aiActivation: { shareLog: [
      { at: nowSec() - 600, app: 'Claude', kind: 'path', bytes: 0, licenseClass: null },
      { at: nowSec() - 60, app: 'Cursor', kind: 'file', bytes: 2_621_440, licenseClass: 'ofl' },
    ] } });
    render(<Harness api={api} />);
    const rows = await screen.findAllByTestId('ai-sf-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toMatch(/Cursor/); expect(rows[0].textContent).toMatch(/2,5 MB/); expect(rows[0].dataset.kind).toBe('file');
    expect(rows[1].textContent).toMatch(/Đường dẫn/);
    cleanup();
    render(<Harness api={createMockApi()} />);
    await screen.findByTestId('ai-sf-empty');
    cleanup();
    render(<Harness api={createMockApi({ aiActivation: { unsupported: true } })} />);
    await sw('paths');
    await waitFor(() => expect(screen.queryByTestId('ai-sf-log')).toBeNull());
  });
  it('đủ chuỗi cho mọi mã từ chối (vi + en) và ghi chú "tên app do AI tự báo"', async () => {
    render(<Harness api={createMockApi()} />);
    await sw('paths');
    const items = [...screen.getByTestId('ai-sf-limits').querySelectorAll('li')];
    expect(items).toHaveLength(AI_SHARE_ERR_CODES.length);
    for (const li of items) expect(li.textContent).not.toBe(li.getAttribute('data-code'));
    setLocale('en');
    expect(t('ai.sf.log.tip')).toMatch(/reported by the AI itself/);
    for (const c of AI_SHARE_ERR_CODES) expect(t(`ai.sf.err.${c}` as 'ai.sf.err.file_too_large')).not.toBe(`ai.sf.err.${c}`);
    expect(t('ai.sf.warn.resp')).toMatch(/your responsibility/);
  });
});
