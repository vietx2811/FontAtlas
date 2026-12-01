import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { setLocale } from '../../../i18n';
import { AiConnect, AI_NOTICE_KEY } from '../AiConnect';
import { Settings } from '../Settings';

type Api = ReturnType<typeof createMockApi>;
const row = (id: string) => screen.getAllByTestId('ai-app').find(a => a.dataset.app === id)!;
const status = (id: string) => within(row(id)).getByTestId('ai-status');

async function mount(api: Api = createMockApi()) {
  const s = await api.getSettings();
  const patch = vi.fn(async (_p: object) => {});
  render(<AiConnect api={api} s={s} patch={patch} />);
  return { api, patch };
}
async function scan() {
  fireEvent.click(screen.getByTestId('ai-scan'));
  await screen.findAllByTestId('ai-app');
}

afterEach(() => { cleanup(); setLocale('vi'); });

describe('Settings → Kết nối AI', () => {
  it('is a Settings group; nothing is read until the button is pressed', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'aiAppsStatus');
    render(<Settings api={api} onClose={() => {}} onRerunOnboarding={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Kết nối AI' }));
    await screen.findByTestId('ai-connect');
    expect(spy).not.toHaveBeenCalled();
    expect(screen.queryByTestId('ai-app')).toBeNull();
    await scan();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('one row per app with a short status and only the actions that fit it; ChatGPT web is unsupported', async () => {
    await mount();
    await scan();
    expect(screen.getAllByTestId('ai-app').map(a => a.dataset.app)).toEqual(['claude_desktop', 'claude_code', 'cursor', 'codex', 'chatgpt_web']);
    expect(status('claude_desktop').textContent).toBe('Đã cài');
    expect(status('claude_code').textContent).toBe('Đã nối');
    expect(status('cursor').textContent).toBe('Cần nối lại');
    expect(status('codex').textContent).toBe('Chưa cài');
    expect(status('chatgpt_web').textContent).toBe('Chưa hỗ trợ');
    expect(status('codex').getAttribute('aria-label')).toContain('Không thấy Codex / ChatGPT');
    expect(within(row('claude_desktop')).queryByTestId('ai-disconnect')).toBeNull();
    expect(within(row('claude_code')).queryByTestId('ai-connect')).toBeNull();
    expect(within(row('cursor')).getByTestId('ai-connect').textContent).toBe('Nối lại');
    expect(within(row('cursor')).getByTestId('ai-disconnect')).toBeTruthy();
    expect(within(row('codex')).queryByRole('button')).toBeNull();
    expect(within(row('chatgpt_web')).queryByRole('button')).toBeNull();
    expect(document.querySelector('[data-term="mcp"]')).toBeTruthy();
  });

  it('foreign entry and unreadable config get no buttons', async () => {
    await mount(createMockApi({ ai: { status: { claude_desktop: 'foreign_entry', cursor: 'unreadable' } } }));
    await scan();
    expect(status('claude_desktop').textContent).toBe('Có mục khác');
    expect(status('cursor').textContent).toBe('Không đọc được');
    expect(within(row('claude_desktop')).queryByRole('button')).toBeNull();
    expect(within(row('cursor')).queryByRole('button')).toBeNull();
  });

  it('connect shows the preview and the first-time notice; nothing is written until confirm; then asks to restart', async () => {
    const api = createMockApi();
    const apply = vi.spyOn(api, 'aiConnectApply');
    await mount(api);
    await scan();
    fireEvent.click(within(row('claude_desktop')).getByTestId('ai-connect'));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByTestId('ai-target').textContent).toContain('claude_desktop_config.json');
    expect(within(dlg).getByTestId('ai-addition').textContent).toContain('"fontatlas"');
    expect(within(dlg).getByTestId('ai-backup-line').textContent).toContain('sao lưu');
    expect(within(dlg).getByTestId('ai-notice').textContent).toContain('font thương mại');
    expect(within(dlg).getByTestId('ai-notice').textContent).toContain('giấy phép');
    expect(within(dlg).queryByTestId('ai-lost')).toBeNull();
    fireEvent.click(within(dlg).getByTestId('ai-cancel'));
    expect(apply).not.toHaveBeenCalled();
    expect(await api.getSetting(AI_NOTICE_KEY)).toBeNull();

    fireEvent.click(within(row('claude_desktop')).getByTestId('ai-connect'));
    fireEvent.click(await screen.findByTestId('ai-confirm'));
    await waitFor(() => expect(status('claude_desktop').textContent).toBe('Đã nối'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(row('claude_desktop')).getByTestId('ai-restart').textContent).toContain('Khởi động lại Claude Desktop');
    expect(within(row('claude_desktop')).getByTestId('ai-backup').getAttribute('aria-label')).toContain('fontatlas-backup-');
    expect(await api.getSetting(AI_NOTICE_KEY)).toBe('1');
    expect(screen.getByTestId('ai-live').textContent).toBe('Đã nối Claude Desktop');
  });

  it('the notice is not repeated and never appears for disconnect', async () => {
    const api = createMockApi();
    await api.setSetting(AI_NOTICE_KEY, '1');
    await mount(api);
    await scan();
    fireEvent.click(within(row('claude_desktop')).getByTestId('ai-connect'));
    await screen.findByRole('dialog');
    expect(screen.queryByTestId('ai-notice')).toBeNull();
    fireEvent.click(screen.getByTestId('ai-cancel'));
    await api.setSetting(AI_NOTICE_KEY, '');
    fireEvent.click(within(row('claude_code')).getByTestId('ai-disconnect'));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).queryByTestId('ai-notice')).toBeNull();
    expect(within(dlg).getByTestId('ai-lost').textContent).toContain('sẽ mất');
    expect(within(dlg).getByTestId('ai-target').textContent).toBe('claude mcp remove --scope user fontatlas');
    fireEvent.click(within(dlg).getByTestId('ai-confirm'));
    await waitFor(() => expect(status('claude_code').textContent).toBe('Đã cài'));
  });

  it('config changed between preview and confirm → back to a fresh preview, not applied twice', async () => {
    const api = createMockApi({ ai: { applyError: 'changed' } });
    const preview = vi.spyOn(api, 'aiConnectPreview');
    await mount(api);
    await scan();
    fireEvent.click(within(row('claude_desktop')).getByTestId('ai-connect'));
    fireEvent.click(await screen.findByTestId('ai-confirm'));
    expect((await screen.findByTestId('ai-changed')).textContent).toContain('vừa đổi');
    expect(preview).toHaveBeenCalledTimes(2);
    expect(status('claude_desktop').textContent).toBe('Đã cài');
    fireEvent.click(screen.getByTestId('ai-confirm'));
    await waitFor(() => expect(status('claude_desktop').textContent).toBe('Đã nối'));
  });

  it('after `changed`, the new dialog follows the status read again, not the old one', async () => {
    const api = createMockApi({ ai: { applyError: 'changed' } });
    const real = api.aiAppsStatus.bind(api);
    let drifted = false;
    vi.spyOn(api, 'aiAppsStatus').mockImplementation(async () => (await real()).map(a => (drifted && a.id === 'claude_desktop' ? { ...a, status: 'needs_relink' as const } : a)));
    await mount(api);
    await scan();
    fireEvent.click(within(row('claude_desktop')).getByTestId('ai-connect'));
    expect((await screen.findByRole('dialog')).textContent).toContain('Chỉ thêm mục');
    drifted = true;
    fireEvent.click(screen.getByTestId('ai-confirm'));
    await screen.findByTestId('ai-changed');
    const dlg = screen.getByRole('dialog');
    expect(dlg.textContent).toContain('Nối lại Claude Desktop?');
    expect(dlg.textContent).toContain('Chỉ sửa mục');
    expect(within(dlg).queryByTestId('ai-lost')).toBeNull(); // sửa qua tệp chỉ đổi command, giữ env/args
    expect(dlg.textContent).not.toContain('Chỉ thêm mục');
    expect(screen.getByTestId('ai-confirm').textContent).toBe('Nối lại');
    expect(status('claude_desktop').textContent).toBe('Cần nối lại');
  });

  it('a switch that fails to save goes back to the stored value and says so', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'setSettings').mockRejectedValueOnce(new Error('disk'));
    render(<Settings api={api} onClose={() => {}} onRerunOnboarding={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Kết nối AI' }));
    const sw = await screen.findByTestId('ai-share-read-switch');
    fireEvent.click(sw);
    expect((await screen.findByTestId('ai-save-error')).textContent).toContain('Không lưu được');
    await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(sw);
    await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('false'));
    expect(screen.queryByTestId('ai-save-error')).toBeNull();
  });

  it('relink through a file keeps env/args (no warning); through the CLI it warns', async () => {
    await mount(createMockApi({ ai: { status: { claude_code: 'needs_relink' } } }));
    await scan();
    fireEvent.click(within(row('cursor')).getByTestId('ai-connect'));
    await screen.findByRole('dialog');
    expect(screen.queryByTestId('ai-lost')).toBeNull();
    fireEvent.click(screen.getByTestId('ai-cancel'));
    fireEvent.click(within(row('claude_code')).getByTestId('ai-connect'));
    await screen.findByRole('dialog');
    expect(screen.getByTestId('ai-lost').textContent).toContain('sẽ mất');
  });

  it('apply error stays on the row with the backup path; preview error does too', async () => {
    await mount(createMockApi({ ai: { applyError: 'cli_removed_not_added' } }));
    await scan();
    fireEvent.click(within(row('cursor')).getByTestId('ai-connect'));
    fireEvent.click(await screen.findByTestId('ai-confirm'));
    const err = await within(row('cursor')).findByTestId('ai-row-error');
    expect(err.textContent).toContain('Đã gỡ mục cũ nhưng chưa thêm được');
    expect(err.querySelector('.fa-note')!.getAttribute('aria-label')).toContain('fontatlas-backup-');
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();

    await mount(createMockApi({ ai: { previewError: 'unstable_location' } }));
    await scan();
    fireEvent.click(within(row('claude_desktop')).getByTestId('ai-connect'));
    const e2 = await within(row('claude_desktop')).findByTestId('ai-row-error');
    expect(e2.textContent).toContain('Chuyển Font Atlas vào Applications');
    expect(e2.querySelector('.fa-note')!.getAttribute('aria-label')).toContain('DMG');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('isolated build says it does not touch real configs', async () => {
    await mount(createMockApi({ ai: { isolated: true } }));
    fireEvent.click(screen.getByTestId('ai-scan'));
    const err = await screen.findByTestId('ai-load-error');
    expect(err.dataset.code).toBe('isolated_build');
    expect(err.textContent).toContain('không đụng cấu hình thật');
    expect(screen.queryByTestId('ai-app')).toBeNull();
  });

  it('three share switches reflect settings and patch the right field, with an explanation each', async () => {
    const { patch } = await mount();
    const sw = (k: string) => screen.getByTestId(`ai-share-${k}-switch`);
    expect([sw('read'), sw('cases'), sw('open')].map(x => x.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    fireEvent.click(sw('read'));
    fireEvent.click(sw('cases'));
    fireEvent.click(sw('open'));
    expect(patch.mock.calls).toEqual([[{ aiMcpRead: false }], [{ aiMcpCases: true }], [{ aiMcpOpenOnly: true }]]);
    expect(screen.getByTestId('ai-share').textContent).toContain('OFL / Apache');
    expect(document.querySelector('[data-term="ofl"]')).toBeTruthy();
    expect(document.querySelector('[data-term="apache"]')).toBeTruthy();
  });

  it('English strings', async () => {
    setLocale('en');
    await mount();
    expect(screen.getByTestId('ai-scan').textContent).toBe('Check for AI apps');
    await scan();
    expect(status('claude_desktop').textContent).toBe('Installed');
  });
});
