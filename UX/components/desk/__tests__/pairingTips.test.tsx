import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { PAIRING_TIPS_KEY, usePairingTips } from '../../../store/pairingTips';
import { PairingTips } from '../PairingTips';
import { Modal } from '../../Modal';
import { Menu } from '../../ui/Menu';

afterEach(cleanup);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });
function Page({ api, hasFont, draftOpen }: { api: ReturnType<typeof createMockApi>; hasFont: boolean; draftOpen: boolean }) {
  return <div><h2 className="x" /><div className="fa-tray-main"><h2>tray</h2></div><button data-testid="desk-combo-suggest" /><button data-testid="draft-save" /><PairingTips api={api} hasFont={hasFont} draftOpen={draftOpen} /></div>;
}
beforeEach(() => { usePairingTips.setState({ loaded: false, done: false, run: 0 }); });

describe('PairingTips', () => {
  it('lần đầu hiện tip 1/3; có font thì sang 2/3, mở nháp thì 3/3', async () => {
    const api = createMockApi();
    const { rerender } = render(<Page api={api} hasFont={false} draftOpen={false} />); await settle();
    expect(screen.getByTestId('pairing-tip-count').textContent).toBe('1/3');
    rerender(<Page api={api} hasFont draftOpen={false} />); await settle();
    expect(screen.getByTestId('pairing-tip-count').textContent).toBe('2/3');
    rerender(<Page api={api} hasFont draftOpen />); await settle();
    expect(screen.getByTestId('pairing-tip-count').textContent).toBe('3/3');
  });
  it('Tiếp nhảy bước; Bỏ qua / Esc nhớ vĩnh viễn và không hiện lại; xem lại bằng replay', async () => {
    const api = createMockApi();
    render(<Page api={api} hasFont={false} draftOpen={false} />); await settle();
    fireEvent.click(screen.getByTestId('pairing-tip-next')); await settle();
    expect(screen.getByTestId('pairing-tip-count').textContent).toBe('2/3');
    fireEvent.keyDown(window, { key: 'Escape' }); await settle();
    expect(screen.queryByTestId('pairing-tip')).toBeNull();
    expect(await api.getSetting(PAIRING_TIPS_KEY)).toBe('1');
    cleanup(); usePairingTips.setState({ loaded: false });
    render(<Page api={api} hasFont={false} draftOpen={false} />); await settle();
    expect(screen.queryByTestId('pairing-tip')).toBeNull();
    act(() => usePairingTips.getState().replay(api)); await settle();
    expect(screen.getByTestId('pairing-tip-count').textContent).toBe('1/3');
    expect(await api.getSetting(PAIRING_TIPS_KEY)).toBe('0');
  });
});

describe('PairingTips: Esc đóng lớp trên cùng trước', () => {
  const api = () => createMockApi();
  const tip = () => screen.queryByTestId('pairing-tip');
  const esc = (el: Element | Window = document.activeElement ?? document.body) => fireEvent.keyDown(el, { key: 'Escape' });

  it('hộp thoại đang mở: Esc đầu đóng hộp, Esc sau mới đóng tip', async () => {
    const a = api(); const onClose = vi.fn();
    const page = (modal: boolean) => <><Page api={a} hasFont={false} draftOpen={false} />{modal && <Modal title="m" onClose={onClose}><button>ok</button></Modal>}</>;
    const { rerender } = render(page(true)); await settle();
    esc(); await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(tip()).not.toBeNull();
    rerender(page(false)); await settle();
    esc(); await settle();
    expect(tip()).toBeNull();
  });

  it('menu đang mở: Esc đóng menu, tip còn', async () => {
    const a = api(); const onClose = vi.fn();
    render(<><Page api={a} hasFont={false} draftOpen={false} /><Menu anchor={{ x: 10, y: 10 }} label="m" onClose={onClose} entries={[{ id: 'x', label: 'X', onSelect: () => {} }]} /></>); await settle();
    esc(); await settle();
    expect(onClose).toHaveBeenCalled();
    expect(tip()).not.toBeNull();
  });

  it('đang gõ trong ô nhập, hoặc phím Esc của bộ gõ: tip không nuốt phím', async () => {
    const a = api(); const onKey = vi.fn();
    render(<><Page api={a} hasFont={false} draftOpen={false} /><input data-testid="in" onKeyDown={onKey} /></>); await settle();
    esc(screen.getByTestId('in')); await settle();
    expect(onKey).toHaveBeenCalledTimes(1);
    expect(tip()).not.toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape', isComposing: true }); await settle();
    expect(tip()).not.toBeNull();
  });

  it.each([['popover lọc khay', <div className="fa-tray-pop" />], ['menu của vai', <ul><li data-menu="open" /></ul>]])('%s đang mở: tip không nuốt Esc', async (_n, layer) => {
    render(<><Page api={api()} hasFont={false} draftOpen={false} />{layer}</>); await settle();
    esc(); await settle();
    expect(tip()).not.toBeNull();
  });
});

describe('PairingTips: bước 2 không che nút trên thanh', () => {
  const rect = (left: number, width: number) => ({ left, right: left + width, width, top: 6, bottom: 34, height: 28, x: left, y: 6, toJSON() {} }) as DOMRect;
  const run = async (others: Record<string, [number, number]>) => {
    vi.stubGlobal('innerWidth', 1100);
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const id = (this as HTMLElement).dataset.testid ?? '';
      if (id === 'desk-combo-suggest') return rect(549, 131);
      return others[id] ? rect(...others[id]) : rect(0, 0);
    });
    render(<><Page api={createMockApi()} hasFont draftOpen={false} />{Object.keys(others).map(id => <button key={id} data-testid={id} />)}</>); await settle();
    const el = screen.getByTestId('pairing-tip');
    spy.mockRestore(); vi.unstubAllGlobals();
    return el.dataset.side;
  };
  it('bên trái trống: nằm bên trái', async () => { expect(await run({})).toBe('left'); });
  it('bên trái có nút: sang bên phải', async () => { expect(await run({ 'combo-label': [390, 127] })).toBe('right'); });
  it('hai bên đều có nút: xuống dưới', async () => { expect(await run({ 'combo-label': [390, 127], 'desk-help': [700, 40] })).toBe('bottom'); });
});
