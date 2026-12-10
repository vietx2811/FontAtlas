import { describe, expect, it } from 'vitest';
import { fromFaceTraits } from '../anatomyTypes';

const row = (o: Partial<{ id: string; code: string | null; quality: string; reason: string | null; isBeta: boolean }>) => ({ id: 'a_storey', code: 'single', num: null, quality: 'measured', reason: null, isBeta: false, ...o });

describe('fromFaceTraits (hợp đồng get_face_traits của 02)', () => {
  it('pending = đang đo cả face; unreadable = không có đặc trưng', () => {
    expect(fromFaceTraits({ state: 'pending', traits: [] })).toEqual({ measuring: true, traits: [] });
    expect(fromFaceTraits({ state: 'unreadable', traits: [] })).toEqual({ measuring: false, traits: [] });
  });
  it('ready: đo được / N/A / không đọc được / beta, giữ thứ tự bảng', () => {
    const out = fromFaceTraits({ state: 'ready', traits: [
      row({ id: 'a_storey', code: 'double', isBeta: true }),
      row({ id: 'q_tail', code: null, quality: 'failed', reason: 'not_applicable' }),
      row({ id: 'm_legs', code: null, quality: 'failed', reason: 'missing_glyph' }),
      row({ id: 'dot_shape', code: 'not_applicable' }),
    ] });
    expect(out.measuring).toBe(false);
    expect(out.traits).toEqual([
      { traitId: 'a_storey', code: 'double', state: 'measured', beta: true },
      { traitId: 'q_tail', code: null, state: 'not_applicable', beta: false },
      { traitId: 'm_legs', code: null, state: 'unreadable', beta: false },
      { traitId: 'dot_shape', code: null, state: 'not_applicable', beta: false },
    ]);
  });
});
