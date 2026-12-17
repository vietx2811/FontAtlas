import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FamilyCard } from '../FamilyCard';
import { FaceCell } from '../FaceCell';
import { useCardFields } from '../../../store/cardFields';

const styles = [{ name: 'Regular', weight: 400, italic: false, availability: 'installed', coords: [] }, { name: 'Bold', weight: 700, italic: false, availability: 'installed', coords: [] }];
const card = { key: { source: 'library', family: 'Fraunces' }, family: 'Fraunces', availability: 'installed', styleCount: 2, styles, previewStyle: null, viMissing: 12, tagIds: [1], class: 'serif', category: null, license: 'ofl', axes: ['wght'], isFavorite: false, scripts: [], scriptsSome: [] } as never;
const css = () => readFileSync(resolve(process.cwd(), 'features/library-grid/familyCard.css'), 'utf8');
const rule = (sel: string) => css().match(new RegExp(`(^|\\n)${sel.replace(/[.[\]]/g, '\\$&')} \\{([^}]*)\\}`))?.[2] ?? '';

describe('card extras stay in the top-left cluster', () => {
  afterEach(() => useCardFields.getState().reset());

  it('the info line reads left to right: styles count, style name, badges, then the tag chips', () => {
    useCardFields.getState().set(['style', 'tags', 'license', 'variable']);
    const { container } = render(<FamilyCard card={card} preview={async () => null} tagNames={new Map([[1, 'Brand']])} />);
    const order = [...container.querySelector('.fa-fam-info')!.children].map(c => (c.getAttribute('data-testid') ?? c.className).toString());
    expect(order).toEqual(['family-count', 'family-style', 'fa-fam-badges', 'card-tags']);
  });

  it('nothing in the head is pushed to the right edge, so hiding one leaves no hole', () => {
    expect(rule('.fa-fam-notes')).not.toBe('');
    expect(rule('.fa-fam-notes')).not.toMatch(/margin-left:\s*auto/);
    expect(rule('.fa-fam-badges')).not.toBe('');
    expect(rule('.fa-fam-badges')).not.toMatch(/margin-left:\s*auto/);
  });

  it('badges have one order on every card: licence, VAR, then file format', () => {
    useCardFields.getState().set(['license', 'variable', 'format']);
    const row = { faceId: 1, hashHex: 'ab', faceIndex: 0, family: 'Fraunces', subfamily: 'Regular', path: '/f/a.ttf', missing: false, viMissing: 0, isVariable: true, licenseClass: 'ofl', libraryState: null, onCloudOnly: false, scripts: [] } as never;
    for (const layout of ['grid', 'list'] as const) {
      const { container, unmount } = render(<FaceCell row={row} url={null} px={64} text="Ag" selected={false} mode="img" blobs={{} as never} loader={null} onSelect={() => {}} layout={layout} />);
      expect([...container.querySelectorAll('[data-testid^="face-license"],[data-testid="face-variable"],[data-testid="face-format"]')].map(e => e.getAttribute('data-testid'))).toEqual(['face-license', 'face-variable', 'face-format']);
      unmount();
    }
  });

  it('compact sample fades out before the star in the bottom-right corner', () => {
    expect(rule('.fa-fam[data-density="compact"] .fa-fam-preview')).toMatch(/mask-image:[^;]*transparent calc\(100% - 30px\)/);
  });

  it('compact face card keeps the sample high enough that a tall font still shows its descenders', async () => {
    // thẻ gọn 98px: khung mẫu 48px, ảnh 70px; font ascender 1,3 có đáy nét xuống ở 0,69 ảnh.
    useCardFields.getState().setDensity('compact');
    const row = { faceId: 1, hashHex: 'ab', faceIndex: 0, family: 'Fraunces', subfamily: 'Regular', path: '/f/a.ttf', missing: false, viMissing: 0, isVariable: false, licenseClass: 'ofl', libraryState: null, onCloudOnly: false, scripts: [] } as never;
    const { container } = render(<FaceCell row={row} url="blob:x" px={64} fontSize={30} text="Ag" selected={false} mode="mask" blobs={{ acquire: async () => 'blob:x', release() {}, metricsOf: () => undefined } as never} loader={null} onSelect={() => {}} />);
    const mask = await waitFor(() => { const m = container.querySelector<HTMLElement>('[data-mask]'); expect(m).not.toBeNull(); return m!; });
    const ch = parseFloat(mask.style.height);
    const shift = parseFloat(mask.style.transform.match(/translateY\(([-\d.]+)px\)/)![1]);
    expect((48 - ch) / 2 + shift + 0.69 * ch).toBeLessThanOrEqual(48);
  });
});
