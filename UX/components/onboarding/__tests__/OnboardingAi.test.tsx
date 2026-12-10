import { act, configure, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { needsOnboarding } from '../../../store/onboarding';
import { setLocale } from '../../../i18n';
import { Onboarding } from '../Onboarding';

configure({ asyncUtilTimeout: 30_000 });
vi.setConfig({ testTimeout: 90_000 });

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const click = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); await settle(); };

// Người nâng cấp: mock đã xác nhận giấy phép, step null, chưa thấy o8.
async function mount(opts: Parameters<typeof createMockApi>[0] = {}) {
  const api = createMockApi({ aiStepUnseen: true, ...opts });
  const onDone = vi.fn();
  const preview = vi.spyOn(api, 'aiConnectPreview');
  const apply = vi.spyOn(api, 'aiConnectApply');
  render(<Onboarding api={api} onDone={onDone} />);
  await settle();
  return { api, onDone, preview, apply };
}

describe('Onboarding o8: Connect AI', () => {
  afterEach(() => setLocale('vi'));

  it('an upgrader sees o8 alone, it is marked seen at once, "Later" leaves', async () => {
    const { api, onDone } = await mount();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Kết nối AI (tuỳ chọn)');
    expect(screen.queryByRole('group', { name: /Bước/ })).toBeNull();
    expect(needsOnboarding(await api.onboardingState())).toBe(false);
    await click(screen.getByRole('button', { name: 'Để sau' }));
    expect(onDone).toHaveBeenCalled();
  });

  it('nothing is written before the user clicks Connect and confirms', async () => {
    const { preview, apply } = await mount();
    await click(screen.getByRole('button', { name: 'Tìm ứng dụng AI' }));
    expect(screen.getAllByTestId('ai-app').map(x => x.dataset.app)).toEqual(['claude_desktop', 'claude_code', 'cursor']);
    expect(preview).not.toHaveBeenCalled();
    await click(screen.getByRole('button', { name: 'Kết nối Claude Desktop' }));
    expect(preview).toHaveBeenCalledWith('claude_desktop', 'connect');
    expect(apply).not.toHaveBeenCalled();
    expect(screen.getByTestId('ai-notice')).toBeTruthy(); // thông báo trách nhiệm lần đầu
    await click(screen.getByTestId('ai-confirm'));
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('no app detected: offers the configuration to copy', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await mount({ ai: { status: { claude_desktop: 'not_installed', claude_code: 'not_installed', cursor: 'not_installed', codex: 'not_installed' } } });
    await click(screen.getByRole('button', { name: 'Tìm ứng dụng AI' }));
    expect(screen.queryByTestId('ai-app')).toBeNull();
    await click(screen.getByRole('button', { name: 'Sao chép cấu hình' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"mcpServers"'));
  });

  it('defaults are unchanged and switches persist; file sharing warns once', async () => {
    const { api } = await mount();
    const sw = (id: string) => screen.getByTestId(id);
    expect(sw('ai-activate-switch').getAttribute('aria-checked')).toBe('true');
    expect(sw('ai-preview-switch').getAttribute('aria-checked')).toBe('true');
    expect(sw('ai-sf-files-switch').getAttribute('aria-checked')).toBe('false');
    expect(sw('ai-sf-paths-switch').getAttribute('aria-checked')).toBe('false');
    expect(sw('ai-sf-paths-switch').closest('details')?.open).toBe(false);
    expect(await api.getSettings()).toMatchObject({ aiMcpActivate: true, aiMcpFiles: false, aiMcpPaths: false });

    await click(sw('ai-preview-switch'));
    expect((await api.getSettings()).aiMcpPreviews).toBe(false);
    await click(sw('ai-activate-switch'));
    await click(sw('ai-sf-files-switch'));
    expect((await api.getSettings()).aiMcpFiles).toBe(false); // chưa xác nhận cảnh báo
    await click(within(screen.getByRole('dialog')).getByTestId('ai-sf-confirm'));
    await click(sw('ai-sf-paths-switch'));
    expect(screen.queryByTestId('ai-sf-warn')).toBeNull();
    expect(await api.getSettings()).toMatchObject({ aiMcpActivate: false, aiMcpFiles: true, aiMcpPaths: true });
  });

  it('has English strings', async () => {
    setLocale('en');
    await mount();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Connect AI (optional)');
    expect(screen.getByRole('button', { name: 'Find AI apps' })).toBeTruthy();
  });
});
