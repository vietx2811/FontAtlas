import { describe, expect, it } from 'vitest';
import { createMockApi } from '../mock';
import { CmdError } from '../types';

describe('mock Smart Sets', () => {
  it('create → list shows smart flag and live count; preview matches; update changes count', async () => {
    const api = createMockApi();
    const all = (await api.previewSmartRules({ match: 'all', rules: [{ field: 'italic', op: 'is', value: true }] })).faces;
    expect(all).toBeGreaterThan(0);
    const c = await api.createSmartSet('Italic', null, { match: 'all', rules: [{ field: 'italic', op: 'is', value: true }] });
    expect(c.smart).toBe(true);
    expect((await api.listCollections()).find(x => x.id === c.id)).toMatchObject({ smart: true, itemCount: all });
    expect(await api.smartSetRules(c.id)).toEqual({ match: 'all', rules: [{ field: 'italic', op: 'is', value: true }] });
    const page = await api.queryFaces({ collectionId: c.id, limit: 500 });
    expect(page.total).toBe(all);
    const upd = await api.updateSmartSet(c.id, { match: 'all', rules: [{ field: 'italic', op: 'is', value: false }] });
    expect(upd.itemCount).toBeGreaterThan(0);
    expect(upd.itemCount).not.toBe(all);
  });
  it('rejects invalid rules like the backend', async () => {
    const api = createMockApi();
    await expect(api.createSmartSet('x', null, { match: 'all', rules: [] })).rejects.toBeInstanceOf(CmdError);
    expect(await api.smartSetRules(9999)).toBeNull();
  });
});
