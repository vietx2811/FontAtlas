import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { pushMockPresence } from '../../../api/mockPresence';
import type { AiClientDto } from '../../../bindings';
import { useUiStore } from '../../../store/ui';
import { takeSettingsGroup } from '../../settings/groupRequest';
import { AiPresence, initials } from '../AiPresence';

const client = (o: Partial<AiClientDto> = {}): AiClientDto => ({ kind: 'claude_code', name: 'Claude Code', open: true, busy: false, calls: 0, lastTool: null, lastOk: null, lastUsedAt: null, iconPng: null, ...o });
const push = (...clients: AiClientDto[]) => act(() => pushMockPresence({ busy: clients.some(c => c.busy), clients }));
const mount = async () => { render(<AiPresence api={createMockApi()} />); await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };
const btn = () => screen.getByRole('button', { name: /^AI đang/ });

beforeEach(() => { vi.useFakeTimers(); pushMockPresence({ busy: false, clients: [] }); });
afterEach(() => { vi.useRealTimers(); });

describe('AiPresence', () => {
  it('two-letter avatars tell apps with the same first letter apart', () => {
    expect(['Claude Code', 'Cursor', 'Codex'].map(initials)).toEqual(['Cc', 'Cu', 'Co']);
  });

  it('is hidden until an AI app is open, and hides again when it closes', async () => {
    await mount();
    expect(screen.queryByRole('button')).toBeNull();
    push(client());
    expect(btn().getAttribute('aria-label')).toBe('AI đang nối: Claude Code');
    push(client({ open: false }));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a call too short to be seen as busy still shows working for 1.5 s', async () => {
    await mount();
    push(client());
    expect(btn().hasAttribute('data-busy')).toBe(false);
    push(client({ calls: 1, lastTool: 'search_fonts', lastOk: true }));
    expect(btn().hasAttribute('data-busy')).toBe(true);
    act(() => { vi.advanceTimersByTime(1400); });
    expect(btn().hasAttribute('data-busy')).toBe(true);
    act(() => { vi.advanceTimersByTime(200); });
    expect(btn().hasAttribute('data-busy')).toBe(false);
  });

  it('the popover lists the app, translated last tool, time ago, and links to AI settings; Esc closes', async () => {
    await mount();
    push(client({ calls: 2, lastTool: 'find_similar', lastOk: false, lastUsedAt: Math.floor(Date.now() / 1000) - 180 }));
    fireEvent.click(btn());
    const pop = screen.getByRole('group', { name: 'Ứng dụng AI đang nối' });
    expect(pop.textContent).toContain('Tìm tương tự · không thành công');
    expect(pop.textContent).toContain('3 phút trước');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('group')).toBeNull();
    fireEvent.click(btn());
    fireEvent.click(screen.getByRole('button', { name: 'Cài đặt AI' }));
    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(takeSettingsGroup()).toBe('ai');
  });
});
