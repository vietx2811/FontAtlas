// Đặc điểm giải phẫu của MỘT face (CHỜ lệnh `face_anatomy` + bindings của 02 trên int/091; mock theo hợp đồng này).
/** measured = có mã; unreadable = đo hỏng/glyph thiếu; not_applicable = vô nghĩa với kiểu chữ này; pending = chưa đo lại. */
export type FaceTraitState = 'measured' | 'unreadable' | 'not_applicable' | 'pending';
export type FaceTraitDto = { traitId: string; code: string | null; state: FaceTraitState; beta: boolean };
export type FaceAnatomyDto = { measuring: boolean; traits: FaceTraitDto[] };
