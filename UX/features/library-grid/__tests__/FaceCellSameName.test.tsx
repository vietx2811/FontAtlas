import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { tipOf } from '../../../test/tip';
import { useUiStore } from '../../../store/ui';
import { createMockLibraryApi, makeRow } from '../api';
import { LibraryGrid } from '../LibraryGrid';
import { PreviewBlobs, type BlobDeps } from '../previewBlobs';

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const blobs = () => new PreviewBlobs({ fetch: async () => ({ ok: true, status: 200, blob: async () => new Blob(['p']), text: async () => '' }), createObjectURL: () => 'blob:x', revokeObjectURL: () => {} } as BlobDeps);
const mount = async (rows: ReturnType<typeof makeRow>[]) => {
  render(<LibraryGrid api={createMockLibraryApi(rows)} query={{}} width={1300} height={800} loader={null} blobs={blobs()} fontSize={34} />);
  await settle();
};
const initial = useUiStore.getState();

describe('cùng tên khác định dạng (TTF/OTF)', () => {
  beforeEach(() => useUiStore.setState(initial, true));

  it('both copies get a grey "!" whose tooltip names the other format; the format chip is emphasised; a click opens Duplicates', async () => {
    await mount([
      makeRow(0, { family: 'AccentGraphicW00', subfamily: 'Medium', path: '/f/a.ttf' }),
      makeRow(1, { family: 'AccentGraphicW00', subfamily: 'Medium', path: '/f/a.otf', faceIndex: 1 }),
      makeRow(2, { family: 'Roboto', subfamily: 'Regular', path: '/f/r.ttf', faceIndex: 2 }),
    ]);
    const notes = screen.getAllByTestId('same-name-note');
    expect(notes).toHaveLength(2);
    expect(await tipOf(notes[0])).toMatch(/Có bản cùng tên \((OTF|TTF)\)/);
    expect(screen.getAllByTestId('face-format').filter(f => f.hasAttribute('data-samename'))).toHaveLength(2);
    fireEvent.click(notes[0]);
    expect(useUiStore.getState().view).toBe('dups');
  });

  it('same format twice, or a different name, is not flagged', async () => {
    await mount([
      makeRow(0, { family: 'Roboto', subfamily: 'Regular', path: '/f/a.ttf' }),
      makeRow(1, { family: 'Roboto', subfamily: 'Regular', path: '/g/a.ttf', faceIndex: 1 }),
      makeRow(2, { family: 'Roboto', subfamily: 'Bold', path: '/f/b.otf', faceIndex: 2 }),
    ]);
    expect(screen.queryAllByTestId('same-name-note')).toHaveLength(0);
  });
});
