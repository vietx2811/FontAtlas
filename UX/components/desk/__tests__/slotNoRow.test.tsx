import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import type { CaseCompareDto, ComboDto } from '../../../bindings';
import { t } from '../../../i18n';
import { ComboCompare } from '../ComboCompare';
import { RoleList } from '../RoleList';

/** Font đã rời thư viện (gỡ nguồn, quét lại): backend trả slot `row: null, missing: true`. */
const combo: ComboDto = {
  id: 1, caseId: 1, idx: 1, name: 'Combo 1', isMain: true, note: null, template: null, roles: ['display'],
  slots: [{ role: 'display', key: { hashHex: 'ab'.repeat(16), faceIndex: 0 }, row: null, missing: true, note: null, style: null }],
};

afterEach(cleanup);

describe('slot mà face không còn trong thư viện', () => {
  it('cột vai vẫn vẽ được và ghi chú font thiếu', () => {
    render(<RoleList api={createMockApi()} combo={combo} roles={['display']} role="display" onSelect={() => {}} onCombo={() => {}} onRenamed={() => {}} />);
    expect(screen.getByTestId('desk-role').textContent).toContain('—');
    expect(screen.getByRole('img', { name: t('desk.missing') })).toBeTruthy();
  });

  it('bảng so sánh Combo vẫn vẽ được', async () => {
    const api = createMockApi();
    const data: CaseCompareDto = { columns: [{ combo, relations: [], worstViMissing: null, licenses: [], missingCount: 1 } as unknown as CaseCompareDto['columns'][number]] } as CaseCompareDto;
    api.caseCompare = async () => data;
    render(<ComboCompare api={api} caseId={1} currentId={1} onOpen={() => {}} onMain={() => {}} />);
    expect((await screen.findByTestId('combo-compare')).querySelector('.fa-cc-fonts li')?.textContent).toContain('—');
  });
});
