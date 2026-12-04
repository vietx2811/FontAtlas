import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TechniqueMark } from '../TechniqueMark';
import { matchTexts, summaryOf, warnTexts } from '../pickerSources';
import { groupByTechnique, splitReasons, techniqueOf } from '../techniques';

const w = (code: string) => ({ code, params: [] });

describe('kỹ thuật pairing (khung tạm từ mã lý do)', () => {
  it('suy kỹ thuật và chia khớp/lệch', () => {
    expect(techniqueOf([w('x_height_ok'), w('serif_vs_sans')])).toBe('contrast');
    expect(techniqueOf([w('same_designer'), w('serif_vs_sans')])).toBe('superfamily');
    expect(techniqueOf([w('same_family_extended')], 'superfamily')).toBe('extended_family');
    expect(techniqueOf([w('same_family')], 'superfamily')).toBe('other');
    expect(techniqueOf([w('similar_stem')])).toBe('harmony');
    expect(techniqueOf([w('x_height_ok')])).toBe('other');
    expect(techniqueOf([w('x_height_ok')], 'same_era')).toBe('same_era');
    const { match, off } = splitReasons([w('aperture_high'), w('x_height_low'), w('two_display'), w('serif_vs_sans')]);
    expect(match.map(x => x.code)).toEqual(['aperture_high', 'serif_vs_sans']);
    expect(off.map(x => x.code)).toEqual(['x_height_low', 'two_display']);
  });
  it('giới hạn theo thứ hạng rồi gom nhóm; font đang xem trước đứng đầu', () => {
    const items = [{ id: 1, reasons: [w('serif_vs_sans')] }, { id: 2, reasons: [w('same_era')] }, { id: 3, reasons: [w('serif_vs_sans')] }, { id: 4, reasons: [w('same_era')] }];
    expect(groupByTechnique(items, 3).map(i => i.id)).toEqual([1, 3, 2]);
    expect(groupByTechnique([{ id: 0, fromPeek: true, reasons: [] }, ...items], 3).map(i => i.id)).toEqual([0, 1, 2]);
  });
  it('dòng lý do chỉ nói điểm tích cực; cảnh báo tách riêng; không có điểm nào → câu trung tính', () => {
    const ws = [w('no_italic'), w('aperture_low'), w('x_height_ok'), w('serif_vs_sans')];
    expect(matchTexts(ws)).toEqual(['serif đi với sans', 'x-height vừa phải']);
    expect(warnTexts(ws)).toEqual(['họ không có kiểu nghiêng', 'aperture hẹp']);
    expect(summaryOf([w('family_incomplete')])).toBe('chưa có điểm ghép nổi bật');
    expect(summaryOf([])).toBe('');
  });
  it('nhãn có thuật ngữ + số khớp/lệch', () => {
    render(<TechniqueMark reasons={[w('serif_vs_sans'), w('x_height_low')]} />);
    expect(screen.getByTestId('tech-mark').dataset.tech).toBe('contrast');
    expect(screen.getByTestId('tech-match').textContent).toBe('✓1');
    expect(screen.getByTestId('tech-off').textContent).toBe('!1');
  });
});

describe('Nút lọc của khay', () => {
  it('đóng mặc định, badge đếm bộ lọc, Esc đóng và không lan ra ngoài', async () => {
    const { render, fireEvent, screen } = await import('@testing-library/react');
    const { TrayFilter } = await import('../TrayFilter');
    let leaked = 0;
    render(<div onKeyDown={() => { leaked++; }}><TrayFilter active={2}><span>x</span></TrayFilter></div>);
    expect(screen.getByTestId('tray-filter-pop').hidden).toBe(true);
    expect(screen.getByTestId('tray-filter-badge').textContent).toBe('2');
    fireEvent.click(screen.getByTestId('tray-filter'));
    expect(screen.getByTestId('tray-filter-pop').hidden).toBe(false);
    fireEvent.keyDown(screen.getByTestId('tray-filter-pop'), { key: 'Escape' });
    expect(screen.getByTestId('tray-filter-pop').hidden).toBe(true);
    expect(leaked).toBe(0);
  });
});
