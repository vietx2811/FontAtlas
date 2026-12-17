import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { Sidebar } from '../Sidebar';

const initial = useUiStore.getState();
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const tags = [{ id: 1, name: 'Vintage', source: 'google', faceCount: 3 }, { id: 2, name: 'Menu', source: 'user', faceCount: 1 }, { id: 3, name: 'Scotch', source: 'google', faceCount: 1 }];
async function mount() {
  const api = createMockApi();
  api.listTags = async () => tags;
  render(<Sidebar api={api} pickFolder={async () => null} />);
  await settle();
}
const chips = () => [...document.querySelectorAll('.fa-tag')].map(e => e.textContent);

describe('Google Fonts tags in the sidebar', () => {
  beforeEach(() => useUiStore.setState(initial, true));

  it('lists the user tags and keeps the Google ones folded in their own group', async () => {
    await mount();
    expect(chips()).toEqual(['Menu']);
    const group = screen.getByTestId('tags-google');
    expect(group.getAttribute('aria-expanded')).toBe('false');
    expect(group.textContent).toContain('Google Fonts');
    expect(group.textContent).toContain('2');
    fireEvent.click(group);
    expect(chips()).toEqual(['Menu', 'Vintage', 'Scotch']);
  });

  it('opens the group when the active tag filter is a Google one', async () => {
    useUiStore.getState().setFilters({ tagIds: [3] });
    await mount();
    expect(chips()).toContain('Scotch');
  });

  it('shows no group when there is no Google tag', async () => {
    const api = createMockApi();
    api.listTags = async () => [tags[1]];
    render(<Sidebar api={api} pickFolder={async () => null} />);
    await settle();
    expect(screen.queryByTestId('tags-google')).toBeNull();
  });
});
