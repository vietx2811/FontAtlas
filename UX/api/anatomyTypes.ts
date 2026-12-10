// Đặc điểm giải phẫu của MỘT face cho UI. Nguồn thật: lệnh `get_face_traits` (FaceTraitsDto của 02); `fromFaceTraits` đổi sang dạng UI.
import type { FaceTraitsDto } from '../bindings';

/** measured = có mã; unreadable = đo hỏng/glyph thiếu; not_applicable = vô nghĩa với kiểu chữ này; pending = chưa đo lại. */
export type FaceTraitState = 'measured' | 'unreadable' | 'not_applicable' | 'pending';
export type FaceTraitDto = { traitId: string; code: string | null; state: FaceTraitState; beta: boolean };
export type FaceAnatomyDto = { measuring: boolean; traits: FaceTraitDto[] };

const NA = 'not_applicable';

/**
 * Hợp đồng 02: state pending = cả face chưa đo (traits rỗng, UI vẽ skeleton cho mọi ô); unreadable = cả face không đọc được;
 * ready = các đặc trưng đã ship. Hàng lỗi có code null + reason: reason not_applicable → N/A, còn lại → không đọc được.
 */
export function fromFaceTraits(d: FaceTraitsDto): FaceAnatomyDto {
  if (d.state === 'pending') return { measuring: true, traits: [] };
  if (d.state === 'unreadable') return { measuring: false, traits: [] };
  return {
    measuring: false,
    traits: d.traits.map((x): FaceTraitDto => {
      const na = x.code === NA || (x.code === null && x.reason === NA);
      const state: FaceTraitState = na ? 'not_applicable' : x.code === null || x.quality === 'failed' ? 'unreadable' : 'measured';
      return { traitId: x.id, code: state === 'measured' ? x.code : null, state, beta: x.isBeta };
    }),
  };
}
