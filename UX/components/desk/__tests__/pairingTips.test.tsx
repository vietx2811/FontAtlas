import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { PAIRING_TIPS_KEY, usePairingTips } from '../../../store/pairingTips';
import { PairingTips } from '../PairingTips';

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
