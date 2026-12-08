import { cleanup, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { StudioGuide } from '../StudioGuide';

afterEach(cleanup);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });

describe('Pairing Studio khi trống', () => {
  it('cặp khởi đầu dựng quanh font yêu thích, mỗi cặp có lý do; Dùng trả đúng cặp', async () => {
    const api = createMockApi();
    const fav = (await api.queryFaces({ limit: 1 })).items[0];
    await api.setFavorite({ hashHex: fav.hashHex, faceIndex: fav.faceIndex }, true);
    const ask = vi.spyOn(api, 'suggestCombos');
    const onUse = vi.fn();
    render(<StudioGuide api={api} onUse={onUse} />); await settle();
    expect(screen.queryAllByTestId('guide-step')).toHaveLength(0); // hướng dẫn từng bước là tip tuần tự, không còn khối cố định
    expect(screen.queryByTestId('guide-pick')).toBeNull();
    expect(ask.mock.calls[0][0].locked[0].face.hashHex).toBe(fav.hashHex);
    const pairs = screen.getAllByTestId('guide-pair');
    expect(pairs.length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('guide-why')).toHaveLength(pairs.length);
    for (const p of pairs) { const [a, b] = Array.from(p.querySelectorAll('.fa-guide-sample > *')).map(e => e.textContent); expect(a).not.toBe(b); }
    screen.getAllByTestId('guide-use')[0].click();
    expect(onUse.mock.calls[0][0].slots.map((s: { role: { name: string } }) => s.role.name)).toEqual(['display', 'body']);
  });
});
