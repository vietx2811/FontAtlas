import { describe, it, expect } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { applyTemplate } from '../roleTemplates';

describe('template vai', () => {
  it('đổi template giữ font đã đặt, thêm vai thiếu và bỏ vai trống ngoài template', async () => {
    const api = createMockApi();
    const r = (await api.queryFaces({ limit: 1 })).items[0];
    const res = await api.openCaseFromPeek({ face: { hashHex: r.hashHex, faceIndex: 0 }, as: 'heading', candidate: null, caseId: null, settings: { vi: true, mode: 'safe' }, replace: false });
    let combo = (await api.getCase(res.case.id)).combos.find(c => c.id === res.comboId)!;
    const filled = combo.slots.map(s => s.role);
    combo = await applyTemplate(api, combo, 'editorial');
    combo = await applyTemplate(api, combo, 'ui');
    for (const role of ['heading', 'body', 'label', 'numerals', ...filled]) expect(combo.roles).toContain(role);
    expect(combo.slots.map(s => s.role)).toEqual(filled);
    expect(combo.roles).not.toContain('caption');
  });
});
