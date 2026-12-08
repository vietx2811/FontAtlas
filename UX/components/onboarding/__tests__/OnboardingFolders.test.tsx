import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { tipOf } from '../../../test/tip';
import { Onboarding } from '../Onboarding';
import { shortPath } from '../shortPath';

const drop = vi.hoisted(() => ({ onPaths: null as null | ((p: string[]) => void), onHover: null as null | ((at: unknown) => void) }));
vi.mock('../../sidebar/useDropPaths', async orig => ({
  ...(await orig<typeof import('../../sidebar/useDropPaths')>()),
  useDropPaths: (onPaths: (p: string[]) => void, onHover: (at: unknown) => void) => { drop.onPaths = onPaths; drop.onHover = onHover; },
}));
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 20)); });
afterEach(cleanup);

async function folders() {
  const api = createMockApi({ firstRun: true });
  await api.setOnboardingStep('o3');
  render(<Onboarding api={api} onDone={() => {}} />);
  await settle();
  return api;
}

describe('Onboarding: thư mục theo dõi', () => {
  it('kéo thả thư mục vào là thêm nguồn; đang lơ lửng thì cột đánh dấu vùng thả', async () => {
    const api = await folders();
    const add = vi.spyOn(api, 'addSource');
    act(() => drop.onHover!({ x: 10, y: 10 }));
    expect(document.querySelector('.fa-onb-left')!.getAttribute('data-drop')).toBe('true');
    act(() => drop.onHover!(null));
    expect(document.querySelector('.fa-onb-left')!.getAttribute('data-drop')).toBeNull();
    await act(async () => { drop.onPaths!(['/Users/qa/Work/Clients/2026/Fonts']); });
    await settle();
    expect(add).toHaveBeenCalledWith('/Users/qa/Work/Clients/2026/Fonts');
    const short = screen.getByText('~/…/Fonts');
    expect(await tipOf(short)).toContain('/Users/qa/Work/Clients/2026/Fonts');
  });

  it('thả lại thư mục đã theo dõi (kể cả có "/" cuối): ghi chú nhẹ tại chỗ, không thêm lần hai, không báo lỗi', async () => {
    const api = await folders();
    await act(async () => { drop.onPaths!(['/Users/qa/Work/Fonts']); });
    await settle();
    expect(screen.queryByTestId('onb-watched')).toBeNull();
    const add = vi.spyOn(api, 'addSource');
    await act(async () => { drop.onPaths!(['/Users/qa/Work/Fonts/']); });
    await settle();
    expect(add).not.toHaveBeenCalled();
    const note = screen.getByTestId('onb-watched');
    expect(note.getAttribute('role')).toBe('status');
    expect(note.textContent).toBe('Đã theo dõi: ~/Work/Fonts');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('thả ở bước khác thì không thêm gì', async () => {
    const api = createMockApi({ firstRun: true });
    const add = vi.spyOn(api, 'addSource');
    drop.onPaths = null;
    render(<Onboarding api={api} onDone={() => {}} />);
    await settle();
    fireEvent.drop(document.body);
    expect(drop.onPaths).toBeNull();
    expect(add).not.toHaveBeenCalled();
  });

  it('rút gọn đường dẫn ở giữa, đường ngắn giữ nguyên', () => {
    expect(shortPath('/Users/qa/Work/Clients/2026/Fonts')).toBe('~/…/Fonts');
    expect(shortPath('/Users/qa/Library/Fonts')).toBe('~/Library/Fonts');
    expect(shortPath('/Library/Fonts')).toBe('/Library/Fonts');
    expect(shortPath('/Volumes/Disk/Work/Fonts/')).toBe('/Volumes/…/Fonts');
  });

  it('danh sách không đóng khung, không cuộn lồng: cả cột trái cuộn', () => {
    const css = readFileSync('components/onboarding/onboarding.css', 'utf8');
    const list = css.match(/\.fa-onb-sources \{[^}]*\}/)![0];
    expect(list).not.toMatch(/border|max-height|overflow|background/);
    expect(css).toMatch(/\.fa-onb \{[^}]*grid-template-rows: minmax\(0, 1fr\)/);
    expect(css).toMatch(/\.fa-onb-body \{[^}]*flex: 1 0 auto/);
  });
});
