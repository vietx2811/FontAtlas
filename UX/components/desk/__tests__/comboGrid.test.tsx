import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { PairingDesk } from '../PairingDesk';
import { useUiStore } from '../../../store/ui';

const settle = () => waitFor(() => undefined, { timeout: 50 }).catch(() => undefined).then(() => new Promise(r => setTimeout(r, 30)));

describe('Auto Combo trong khay', () => {
  it('opens a 3-column grid of combos with both font names and reasons as icon + short label; Dùng đặt cả bộ vào Combo', async () => {
    useUiStore.setState({ desk: null });
    const api = createMockApi();
    const c = await api.createCase('Thử'); const combo = await api.createCombo(c.id);
    const spy = vi.spyOn(api, 'suggestCombos');
    render(<PairingDesk api={api} desk={{ caseId: c.id, comboId: combo.id, role: 'body' }} />); await settle();
    fireEvent.click(screen.getAllByTestId('tray-combo').at(-1)!); await settle(); await settle();
    expect(spy).toHaveBeenCalled();
    const cards = await screen.findAllByTestId('combo-card');
    expect(cards.length).toBeGreaterThanOrEqual(2);
    expect(cards.length).toBeLessThanOrEqual(9);
    expect(cards[0].querySelector('[data-testid=combo-names]')!.children).toHaveLength(2);
    expect(cards[0].querySelector('[data-testid=combo-why] .fa-rc:not(.fa-rc-score)')).toBeTruthy();
    expect(cards[0].querySelector('[data-testid=combo-why] .fa-rc-score')).toBeTruthy();
    expect(cards[0].textContent).not.toMatch(/x_height|serif_vs_sans|_ok/);
    const score = cards[0].querySelector('.fa-rc-score')!; expect(score.querySelector('svg')).toBeNull(); // không sao: tránh nhầm nút Yêu thích
    expect(cards[0].textContent).not.toMatch(/✓ ?✓/);
    const setSlot = vi.spyOn(api, 'setComboSlot');
    fireEvent.click(cards[0].querySelector('[data-testid=combo-use]')!); await settle(); await settle();
    expect(setSlot).toHaveBeenCalled();
    expect(screen.queryByTestId('combo-grid')).toBeNull(); // quay về lưới font
  });

  it('compact preview when the tray is tall, full preview when it is short; the tray ceiling keeps PREVIEW_MIN', async () => {
    const orig = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) { return this.classList?.contains('fa-desk-body') ? ({ height: 764, width: 1000, top: 0, left: 0, right: 1000, bottom: 764, x: 0, y: 0, toJSON() {} } as DOMRect) : orig.call(this); };
    try {
      for (const [stored, compact, shown] of [['480', true, 480], ['300', false, 300], ['900', true, 764 - 260]] as const) {
        useUiStore.setState({ desk: null }); localStorage.setItem('fa.desk.trayHeight', stored);
        const api = createMockApi(); const c = await api.createCase('Gọn'); const combo = await api.createCombo(c.id);
        const { unmount } = render(<PairingDesk api={api} desk={{ caseId: c.id, comboId: combo.id, role: 'body' }} />); await settle(); await settle();
        const body = screen.getAllByTestId('pairing-desk').at(-1)!.querySelector<HTMLElement>('.fa-desk-body')!;
        expect(body.hasAttribute('data-compact')).toBe(compact);
        expect(parseInt(body.style.getPropertyValue('--tray-h'), 10)).toBe(shown);
        unmount();
      }
    } finally { Element.prototype.getBoundingClientRect = orig; localStorage.removeItem('fa.desk.trayHeight'); }
  });
});
