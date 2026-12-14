import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { FaceDetailDto } from '../../../api';
import { FontInfoCard } from '../FontInfoCard';
import { useMakersStore } from '../../../store/makers';
import { useUiStore } from '../../../store/ui';

const initial = useUiStore.getState();

async function detail(over: Partial<FaceDetailDto['metadata']> = {}, makers: Pick<FaceDetailDto, 'foundry' | 'designers'> = {}): Promise<FaceDetailDto> {
  const api = createMockApi();
  const r = (await api.queryFaces({ limit: 1 })).items[0];
  const d = await api.getFace({ hashHex: r.hashHex, faceIndex: 0 }, 'vi');
  return { ...d, foundry: undefined, designers: undefined, ...makers, metadata: { ...d.metadata, ...over } };
}

describe('FontInfoCard', () => {
  it('shows only Thiết kế by default; licence and the rest behind the expander', async () => {
    render(<FontInfoCard detail={await detail()} expanded={false} onToggle={() => {}} onReveal={() => {}} />);
    expect(screen.getByText('Thiết kế')).toBeTruthy();
    for (const k of ['Giấy phép', 'Hãng', 'Phiên bản', 'Bản quyền', 'Tệp']) expect(screen.queryByText(k)).toBeNull();
    expect(screen.getByRole('button', { name: /Giấy phép · Hãng · Phiên bản · Bản quyền · Tệp/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('expands to the rest, with the file path in mono and truncated by CSS (full path in tooltip when cut)', async () => {
    const d = await detail();
    const onToggle = vi.fn();
    render(<FontInfoCard detail={d} expanded onToggle={onToggle} onReveal={() => {}} />);
    for (const k of ['Hãng', 'Phiên bản', 'Bản quyền', 'Tệp']) expect(screen.getByText(k)).toBeTruthy();
    const path = screen.getByText(d.file.path!);
    expect(path.className).toContain('mono');
    expect(path).not.toHaveAttribute('title'); // đường dẫn dài: Tooltip chung chỉ hiện khi thật sự bị cắt
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn' }));
    expect(onToggle).toHaveBeenCalled();
  });

  it('hides rows whose value is empty instead of inventing one', async () => {
    render(<FontInfoCard detail={await detail({ designer: null, copyright: '', manufacturer: null })} expanded onToggle={() => {}} onReveal={() => {}} />);
    for (const k of ['Thiết kế', 'Hãng', 'Bản quyền']) expect(screen.queryByText(k)).toBeNull();
    expect(screen.getByText('Giấy phép')).toBeTruthy();
    expect(screen.getByText('Phiên bản')).toBeTruthy();
  });

  it('right-click on the file row offers "Hiện trong Finder"', async () => {
    const onReveal = vi.fn();
    const d = await detail();
    render(<FontInfoCard detail={d} expanded onToggle={() => {}} onReveal={onReveal} />);
    fireEvent.contextMenu(screen.getByText(d.file.path!));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hiện trong Finder' }));
    expect(onReveal).toHaveBeenCalled();
  });

  it('tên hãng và từng designer là nút; bấm thì lọc theo đúng khoá, giữ bộ lọc khác', async () => {
    useUiStore.setState(initial, true);
    useUiStore.getState().setFilters({ italic: true, designers: ['other'] });
    const d = await detail({}, { foundry: { key: 'klim', name: 'Klim' }, designers: [{ key: 'ann', name: 'Ann' }, { key: 'bo', name: 'Bo' }] });
    render(<FontInfoCard detail={d} expanded onToggle={() => {}} onReveal={() => {}} />);
    expect(screen.getByText('Foundry')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bo' }));
    expect(useUiStore.getState().filters).toEqual({ italic: true, designers: ['bo'] });
    fireEvent.click(screen.getByRole('button', { name: 'Klim' }));
    expect(useUiStore.getState().filters).toEqual({ italic: true, designers: ['bo'], foundries: ['klim'] });
    expect(useMakersStore.getState().names).toMatchObject({ 'designer:bo': 'Bo', 'foundry:klim': 'Klim' });
  });

  it('đang ở Google Fonts (không lọc được theo hãng) thì về Library rồi lọc', async () => {
    useUiStore.setState(initial, true);
    useUiStore.getState().setView('gf');
    render(<FontInfoCard detail={await detail({}, { designers: [{ key: 'ann', name: 'Ann' }] })} expanded={false} onToggle={() => {}} onReveal={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ann' }));
    expect(useUiStore.getState().view).toBe('all');
    expect(useUiStore.getState().filters).toEqual({ designers: ['ann'] });
  });

  it('renders nothing while there is no detail', () => {
    const { container } = render(<FontInfoCard detail={null} expanded={false} onToggle={() => {}} onReveal={() => {}} />);
    expect(container.textContent).toBe('');
  });
});
