import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { METHOD_GROUPS, MethodPicker } from '../MethodPicker';
import { setLocale, t } from '../../../i18n';
import { techniqueOf } from '../techniques';
import { isHeadingLike, presetKey } from '../deskRoles';

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const open = async (state: string, unavailable: { style: string; code: string }[] = []) => {
  const api = createMockApi(); const onChange = vi.fn();
  vi.spyOn(api, 'modelStatus').mockResolvedValue({ state } as never);
  render(<MethodPicker api={api} value="" onChange={onChange} unavailable={unavailable} />);
  fireEvent.click(screen.getByTestId('pick-style')); await settle();
  return { onChange };
};

describe('popover Cách ghép', () => {
  afterEach(cleanup);

  it('Tự động + ba cột đủ tám cách; chọn một cách thì đóng', async () => {
    const { onChange } = await open('ready');
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(9);
    expect(screen.getAllByRole('group')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('method-weight_width'));
    expect(onChange).toHaveBeenCalledWith('weight_width');
    expect(screen.queryByTestId('method-pop')).toBeNull();
  });

  it('Hài hoà bị khoá khi chưa có model hoặc font mốc chưa phân tích; Esc đóng', async () => {
    const { onChange } = await open('absent');
    const h = screen.getByTestId('method-harmony');
    expect(h.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(h); expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(h, { key: 'Escape' });
    expect(screen.queryByTestId('method-pop')).toBeNull();
    cleanup();
    await open('ready', [{ style: 'harmony', code: 'harmony_not_embedded' }]);
    expect(screen.getByTestId('method-harmony').getAttribute('aria-disabled')).toBe('true');
  });

  it('đủ 8 cách và Tự động đều có tooltip nói là gì, dựa trên gì, dùng khi nào (vi và en)', () => {
    const ids = METHOD_GROUPS.flatMap(([, list]) => [...list]);
    expect(ids).toHaveLength(8);
    for (const locale of ['vi', 'en'] as const) {
      setLocale(locale);
      for (const key of [...ids.map(id => `tech.${id}.tip` as const), 'method.auto.tip' as const]) expect(t(key)).toMatch(locale === 'vi' ? /Dựa trên: .+Dùng khi: / : /Based on: .+Use when: /);
    }
    setLocale('vi');
  });

  it('hai kiểu mới và ba vai mới được nhận ra', () => {
    expect(techniqueOf([{ code: 'same_family', params: [] }], 'weight_width')).toBe('weight_width');
    expect(techniqueOf([{ code: 'mono_companion_match', params: [] }])).toBe('mono_companion');
    expect(['ui', 'mono', 'logo'].map(presetKey)).toEqual(['ui', 'mono', 'logo']);
    expect([isHeadingLike('logo'), isHeadingLike('ui'), isHeadingLike('mono')]).toEqual([true, false, false]);
  });
});
