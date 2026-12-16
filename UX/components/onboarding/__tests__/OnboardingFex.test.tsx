import { act, configure, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { createMockFex } from '../../../api/mockFex';
import { setLocale } from '../../../i18n';
import { Onboarding } from '../Onboarding';

configure({ asyncUtilTimeout: 30_000 });
vi.setConfig({ testTimeout: 90_000 });

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const click = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); await settle(); };
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

// Người mới: đi tới bước đọc font (o4) rồi bấm "Đã hiểu".
async function mount(detect: boolean, step = 'o4') {
  const api = createMockApi({ firstRun: true });
  await api.setOnboardingStep(step);
  const fex = createMockFex({ api, detect });
  const preview = vi.spyOn(fex, 'preview');
  render(<Onboarding api={api} onDone={vi.fn()} fex={fex} />);
  await settle();
  return { api, fex, preview };
}
const dots = () => screen.getByRole('group', { name: /Bước|Step/ }).children.length;

describe('Onboarding: bước FontExplorer X', () => {
  afterEach(() => setLocale('vi'));

  it('không tìm thấy FEX: không có bước, đi thẳng sang bước kế', async () => {
    await mount(false);
    const without = dots();
    await click(screen.getByRole('button', { name: /Đã hiểu/ }));
    expect(screen.queryByTestId('onb-fex')).toBeNull();
    expect(heading()).toBe('So khớp bằng mắt (tuỳ chọn)');
    expect(without).toBe(6);
  });

  it('tìm thấy: hiện số Set và tag sau bước đọc font; "Để sau" đi tiếp', async () => {
    await mount(true);
    expect(dots()).toBe(7);
    await click(screen.getByRole('button', { name: /Đã hiểu/ }));
    expect(heading()).toBe('Đã tìm thấy FontExplorer X');
    expect(screen.getByTestId('onb-fex').textContent).toBe('4Set3tag'); // không có "~": nói là ước tính bằng tooltip
    expect(screen.getByText('Mang Set và tag sang FontAtlas. Không đổi gì trong FontExplorer X.')).toBeTruthy();
    await click(screen.getByRole('button', { name: 'Để sau' }));
    expect(heading()).toBe('So khớp bằng mắt (tuỳ chọn)');
  });

  it('"Nhập" mở hộp nhập ở thẳng bước xem trước; nhập xong thì bước hiện kết quả và "Tiếp tục"', async () => {
    const { api, preview } = await mount(true, 'fx');
    await click(screen.getByRole('button', { name: 'Nhập' }));
    expect(preview).toHaveBeenCalledWith('/demo/FontExplorer X.db');
    expect(screen.getByTestId('fex-preview')).toBeTruthy();
    await click(screen.getByTestId('fex-import'));
    await click(screen.getByRole('button', { name: 'Xong' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('onb-fex-done').textContent).toBe('Đã tạo 4 Set · 3 tag');
    expect((await api.listCollections()).length).toBe(4);
    await click(screen.getByRole('button', { name: 'Tiếp tục' }));
    expect(heading()).toBe('So khớp bằng mắt (tuỳ chọn)');
  });

  it('nhập xong: hàng phụ phần bị bỏ qua, và "Hoàn tác" đưa bước về như trước', async () => {
    const { api } = await mount(true, 'fx');
    await click(screen.getByRole('button', { name: 'Nhập' }));
    await click(screen.getByTestId('fex-import'));
    await click(screen.getByRole('button', { name: 'Xong' }));
    expect(screen.getByTestId('fex-skipped').textContent).toContain('1 font không tìm thấy');
    expect(screen.getByTestId('fex-skipped').textContent).toContain('2 Smart Set bỏ qua');
    await click(screen.getByRole('button', { name: 'Hoàn tác' }));
    expect((await api.listCollections()).length).toBe(0);
    expect(screen.queryByTestId('onb-fex-done')).toBeNull();
    expect(screen.getByRole('button', { name: 'Nhập' })).toBeTruthy();
  });

  it('còn đang đọc font thì "Nhập" chờ (nhập sớm sẽ thiếu font)', async () => {
    const api = createMockApi({ firstRun: true });
    await api.setOnboardingStep('fx');
    const status = await api.scanStatus();
    vi.spyOn(api, 'scanStatus').mockResolvedValue({ ...status, running: true });
    render(<Onboarding api={api} onDone={vi.fn()} fex={createMockFex({ api, detect: true })} />);
    await settle();
    expect((screen.getByRole('button', { name: 'Nhập' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Đang đọc font…');
  });

  it('đang dở ở bước này mà không còn thấy FEX: nhảy sang bước kế, không để trống', async () => {
    await mount(false, 'fx');
    expect(heading()).toBe('So khớp bằng mắt (tuỳ chọn)');
  });

  it('bản tiếng Anh', async () => {
    setLocale('en');
    await mount(true, 'fx');
    expect(heading()).toBe('Found FontExplorer X');
    expect(screen.getByRole('button', { name: 'Import' })).toBeTruthy();
  });
});
