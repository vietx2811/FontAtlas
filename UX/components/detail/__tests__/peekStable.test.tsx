import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { DetailPanel } from '../DetailPanel';
import { FontInfoCard } from '../FontInfoCard';
import { useUiStore } from '../../../store/ui';

describe('panel chi tiết (0.9.2)', () => {
  it('đổi face (Next) giữ vị trí cuộn; đổi tab thì về đầu', async () => {
    const api = createMockApi();
    const items = (await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never)).items;
    useUiStore.getState().select(`${items[0]!.hashHex}:${items[0]!.faceIndex}` as never);
    const { container } = render(<DetailPanel api={api} />);
    await screen.findByText(/Thiết kế/i, {}, { timeout: 3000 });
    const panel = container.querySelector('aside') as HTMLElement;
    panel.scrollTop = 120;
    await act(async () => { useUiStore.getState().select(`${items[1]!.hashHex}:${items[1]!.faceIndex}` as never); });
    await waitFor(() => expect(container.querySelector('aside')?.getAttribute('data-pending')).toBeNull());
    expect(panel.scrollTop).toBe(120);
    await act(async () => { useUiStore.getState().setPanelTab('anat'); });
    expect(panel.scrollTop).toBe(0);
  });
  it('giấy phép giữ ngắt đoạn, không lặp hàng', async () => {
    const api = createMockApi();
    const items = (await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never)).items;
    const d = await api.getFace(items.find(r => r.libraryState === 'in')!, 'vi' as never);
    d.metadata.license = 'License Agreement\r\n\r\n\r\n\r\nSecond';
    const { container, rerender } = render(<FontInfoCard detail={d} expanded={false} onToggle={() => {}} onReveal={() => {}} />);
    expect(screen.queryByText(/License Agreement/)).toBeNull(); // mặc định ẩn
    rerender(<FontInfoCard detail={d} expanded onToggle={() => {}} onReveal={() => {}} />);
    const dd = [...container.querySelectorAll('dd')].find(x => /License Agreement/.test(x.textContent ?? ''))!;
    expect(dd.textContent).toBe('License Agreement\n\nSecond');
    expect(dd.className).toContain('long');
    expect(screen.queryByTestId('license-full')).toBeNull(); // ngắn: không cần overlay
    const labels = [...container.querySelectorAll('dt')].map(x => x.textContent);
    expect(new Set(labels).size).toBe(labels.length);
  });
  it('A2: mở rộng → thu gọn → đổi face có bản chép Library: đúng MỘT hàng lib, đúng thứ tự', async () => {
    const api = createMockApi();
    const items = (await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never)).items;
    const ins = items.filter(r => r.libraryState === 'in');
    const a = await api.getFace(ins[0]!, 'vi' as never);
    const b = await api.getFace(ins[1] ?? ins[0]!, 'vi' as never);
    const ids = (c: HTMLElement) => [...c.querySelectorAll('[data-row]')].map(x => (x as HTMLElement).dataset.row!);
    const mk = (d: typeof a, expanded: boolean) => <FontInfoCard detail={d} expanded={expanded} onToggle={() => {}} onReveal={() => {}} />;
    const { container, rerender } = render(mk(a, false));
    expect(ids(container)).toEqual(['designer', 'lib']);
    rerender(mk(a, true));
    expect(ids(container).filter(i => i === 'lib')).toHaveLength(1);
    expect(ids(container).slice(0, 2)).toEqual(['designer', 'lib']);
    rerender(mk(a, false)); rerender(mk(b, false)); rerender(mk(b, true)); rerender(mk(a, false));
    expect(ids(container)).toEqual(['designer', 'lib']);
    expect(container.querySelectorAll('dt').length).toBe(2);
    expect([...container.querySelectorAll('dt')].filter(x => x.textContent === 'Library')).toHaveLength(1);
  });
  it('giấy phép dài: 3 dòng + nút mở hộp đọc đầy đủ (giữ ngắt đoạn, đóng bằng Esc)', async () => {
    const api = createMockApi();
    const items = (await api.queryFaces({ sourceIds: [1], limit: 1000, offset: 0 } as never)).items;
    const d = await api.getFace(items[0]!, 'vi' as never);
    const long = Array.from({ length: 12 }, (_, i) => `Điều ${i + 1}: nội dung dài`).join('\n\n');
    d.metadata.license = long;
    render(<FontInfoCard detail={d} expanded onToggle={() => {}} onReveal={() => {}} />);
    fireEvent.click(screen.getByTestId('license-full'));
    expect(screen.getByTestId('license-modal-body').textContent).toBe(long);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('license-modal-body')).toBeNull();
  });
});
