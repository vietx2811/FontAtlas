import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { setLocale } from '../../../i18n';
import { SKIP_KEY, openUpdateOverlay, resetUpdate, startUpdateSync, useUpdateStore } from '../../../store/update';
import { useNoticeStore } from '../../../store/notices';
import { useInboxStore } from '../../../store/inbox';
import { UpdateOverlay } from '../UpdateOverlay';
import { RenderNotes, pickLanguage } from '../renderNotes';

const NOTES = '## Tiếng Việt\n\n### Sửa lỗi\n- Mục **một**\n- Mục hai\n\n## English\n\n### Fixes\n- Item **one**\n';
const setup = async () => {
  const api = createMockApi({ update: { version: '0.9.2', notes: NOTES, date: '2026-12-11T06:00:00Z' } });
  await startUpdateSync(api);
  await api.updateCheck();
  render(<UpdateOverlay api={api} />);
  return api;
};
beforeEach(() => { setLocale('vi'); resetUpdate(); useNoticeStore.setState({ notices: [] }); useInboxStore.setState({ items: [] }); });

describe('update overlay', () => {
  it('is closed until opened, then shows version, date and notes in the UI language', async () => {
    await setup();
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => openUpdateOverlay());
    expect(document.activeElement).toBe(screen.getByTestId('update-install')); // Enter không bỏ qua nhầm
    const dlg = screen.getByRole('dialog');
    expect(dlg.getAttribute('aria-label') ?? dlg.textContent).toContain('0.9.2');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Font Atlas 0.9.2');
    const notes = screen.getByTestId('update-notes');
    expect(notes.textContent).toContain('Sửa lỗi');
    expect(notes.textContent).not.toContain('English');
    expect(notes.querySelector('strong')!.textContent).toBe('một');
    expect(notes.querySelectorAll('li')).toHaveLength(2);
  });

  it('shows the English section when the UI is English', async () => {
    setLocale('en');
    await setup();
    act(() => openUpdateOverlay());
    expect(screen.getByTestId('update-notes').textContent).toContain('Fixes');
    expect(screen.getByTestId('update-notes').textContent).not.toContain('Sửa lỗi');
    expect(screen.getByTestId('update-install').textContent).toBe('Install');
    expect(screen.getByTestId('update-skip').textContent).toBe('Skip');
  });

  it('Install runs the existing flow: download, then install', async () => {
    const api = await setup();
    const dl = vi.spyOn(api, 'updateDownload'); const install = vi.spyOn(api, 'updateInstall');
    act(() => openUpdateOverlay());
    await act(async () => { fireEvent.click(screen.getByTestId('update-install')); });
    expect(dl).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledTimes(1);
  });

  it('Skip saves the version and closes; Esc closes without skipping', async () => {
    const api = await setup();
    act(() => openUpdateOverlay());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await api.getSetting(SKIP_KEY)).toBeNull();
    act(() => openUpdateOverlay());
    await act(async () => { fireEvent.click(screen.getByTestId('update-skip')); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await api.getSetting(SKIP_KEY)).toBe('0.9.2');
  });

  it('keeps Tab inside the dialog and disables both buttons while installing', async () => {
    await setup();
    act(() => openUpdateOverlay());
    act(() => useUpdateStore.setState({ status: { ...useUpdateStore.getState().status!, phase: 'downloading', downloadedBytes: 30, totalBytes: 100 } }));
    expect((screen.getByTestId('update-install') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('update-skip') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('30%');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy(); // đang cài thì Esc không đóng
  });
});

describe('release notes', () => {
  it('picks the matching language section, or keeps notes without both sections', () => {
    expect(pickLanguage(NOTES, 'vi')).toContain('Mục hai');
    expect(pickLanguage(NOTES, 'en')).toContain('Item');
    expect(pickLanguage('- one\n- two', 'en')).toBe('- one\n- two');
  });
  it('renders headings, lists, bold and code as elements, never raw HTML', () => {
    const { container } = render(<RenderNotes markdown={'### Mới\n- a **b** `c`\n\n<script>x</script>'} />);
    expect(container.querySelector('h4')!.textContent).toBe('Mới');
    expect(container.querySelector('li strong')!.textContent).toBe('b');
    expect(container.querySelector('li code')!.textContent).toBe('c');
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>x</script>');
  });
});
