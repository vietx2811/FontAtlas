import { cleanup, act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { FaceDetailDto, PersonalityDto } from '../../../bindings';
import { setLocale } from '../../../i18n';
import { PersonalityBlock } from '../PersonalityBlock';

const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const p = (dim: PersonalityDto['dim']): PersonalityDto => ({ dim, score: 0.8, confidence: 0.7, source: 'claude' });
const show = async (personality: PersonalityDto[] | undefined, dims = [{ dim: 'sincerity', validated: true }, { dim: 'ruggedness', validated: false }] as const) => {
  const api = createMockApi();
  vi.spyOn(api, 'personalityInfo').mockResolvedValue({ modelVersion: 't', dims: [...dims], scored: 1, total: 1 });
  render(<PersonalityBlock api={api} detail={{ personality } as FaceDetailDto} />);
  await flush();
};

describe('khối Personality · Beta ở panel chi tiết', () => {
  it('chỉ liệt kê chiều đạt Cao, tên tiếng Anh, theo thứ tự mô hình', async () => {
    await show([p('ruggedness'), p('sincerity')]);
    expect([...document.querySelectorAll('[data-dim]')].map(x => x.getAttribute('data-dim'))).toEqual(['sincerity', 'ruggedness']);
  });

  it('không chiều nào thì ẩn cả khối, không có dấu "—"', async () => {
    await show([]);
    expect(screen.queryByTestId('personality-block')).toBeNull();
    await show(undefined);
    expect(screen.queryByTestId('personality-block')).toBeNull();
  });

  it('chiều ngoài danh sách của mô hình thì không hiện', async () => {
    await show([p('excitement')]);
    expect(screen.queryByTestId('personality-block')).toBeNull();
  });

  it('tooltip: validated ghi "Ước lượng · Beta", chưa kiểm chứng ghi rõ; có facet Aaker, nguồn và độ tin cậy', async () => {
    await show([p('sincerity'), p('ruggedness')]);
    await act(async () => { screen.getByText('Sincerity').focus(); });
    const ok = (await screen.findByRole('tooltip')).textContent ?? '';
    expect(ok).toContain('Chân thành');
    expect(ok).toContain('down-to-earth');
    expect(ok).toContain('70%');
    expect(ok).toContain('Ước lượng · Beta');
    expect(ok).not.toContain('chưa kiểm chứng');
    await act(async () => { screen.getByText('Ruggedness').focus(); });
    const beta = (await screen.findAllByRole('tooltip')).map(x => x.textContent).join('|');
    expect(beta).toContain('Thô ráp');
    expect(beta).not.toContain('mạnh mẽ');
    expect(beta).toContain('Ước lượng của máy, chưa kiểm chứng · Beta');
  });

  it('bản tiếng Anh cũng có đủ chữ, tên chiều vẫn tiếng Anh', async () => {
    setLocale('en');
    try {
      await show([p('ruggedness')]);
      await act(async () => { screen.getByText('Ruggedness').focus(); });
      const tip = (await screen.findByRole('tooltip')).textContent ?? '';
      expect(tip).toContain('not yet validated');
      expect(tip).toContain('Aaker facets');
    } finally { setLocale('vi'); }
  });

  it('mọi chiều lấy từ tag Google Fonts thì không gắn Beta; còn một chiều đo thì vẫn Beta', async () => {
    const g = (dim: PersonalityDto['dim']): PersonalityDto => ({ dim, score: 0.8, confidence: 1, source: 'google' });
    await show([g('sincerity')]);
    expect(screen.getByTestId('personality-block').querySelector('.fa-pers-beta')).toBeNull();
    cleanup();
    await show([g('sincerity'), p('ruggedness')]);
    expect(screen.getByTestId('personality-block').querySelector('.fa-pers-beta')).not.toBeNull();
  });
});
