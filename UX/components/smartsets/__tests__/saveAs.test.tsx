import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useFilterBar } from '../../../store/filterBar';
import { useSmartEditor } from '../../../store/smartEditor';
import { useUiStore } from '../../../store/ui';
import { SaveAsSmartSet } from '../SaveAsSmartSet';

const initial = useUiStore.getState();
afterEach(() => { useUiStore.setState(initial, true); useSmartEditor.getState().close(); useFilterBar.setState({ group: null }); });

describe('Lưu thành Smart Set từ bộ lọc', () => {
  it('lưu xong: sang trang Smart Set, bỏ bộ lọc (luật đã chứa chúng) và đóng popover', () => {
    useUiStore.getState().setFilters({ classes: ['serif'] });
    useFilterBar.setState({ group: 'category' });
    render(<SaveAsSmartSet />);
    fireEvent.click(screen.getByTestId('save-smart-set'));
    const req = useSmartEditor.getState().req!;
    expect(req.rules).toBeTruthy();
    act(() => req.onSaved!({ id: 12, name: 'S', color: null, itemCount: 1, smart: true } as never));
    expect(useUiStore.getState().view).toBe('col:12');
    expect(useUiStore.getState().filters).toEqual({});
    expect(useFilterBar.getState().group).toBeNull();
  });
});
