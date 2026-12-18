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

  const order = (el: Element) => [...el.querySelector('.fa-fam-info')!.children].map(c => (c.getAttribute('data-testid') ?? c.className).toString());
  const row = (o: object = {}) => ({ faceId: 1, hashHex: 'ab', faceIndex: 0, family: 'Fraunces', subfamily: 'Regular', path: '/f/a.ttf', missing: false, viMissing: 0, isVariable: true, licenseClass: 'ofl', libraryState: null, onCloudOnly: false, scripts: [], ...o }) as never;
  const face = (r: never) => <FaceCell row={r} url={null} px={64} text="Ag" selected={false} mode="img" blobs={{} as never} loader={null} onSelect={() => {}} />;
  const familyCard = (c: object = {}, tagNames = new Map([[1, 'Brand']])) => <FamilyCard card={{ ...(card as object), ...c } as never} preview={async () => null} tagNames={tagNames} />;

  it('family card: style text first, then the classification chip, then badges; user tags sit in the bottom-left row', () => {
    useCardFields.getState().set(['style', 'tags', 'license', 'variable']);
    const { container } = render(familyCard());
    expect(order(container)).toEqual(['fa-fam-lead', 'fa-fam-class', 'fa-fam-badges']);
    expect(container.querySelector('.fa-fam-foot .fa-fam-tags')).not.toBeNull();
    const lead = container.querySelector('.fa-fam-lead')!;
    expect([...lead.children].map(c => c.getAttribute('data-testid'))).toEqual(['family-count', 'family-style']);
    expect(container.querySelector('.fa-fam-class')!.textContent).toBe('Serif');
    expect(container.querySelector('.fa-fam-tags')!.textContent).toBe('Brand');
  });

  it('the style and class slots stay reserved when a card has nothing for them, so chips keep the same x', () => {
    useCardFields.getState().set(['style', 'tags', 'format']);
    const a = render(familyCard({ class: null, styleCount: 1, styles: [styles[0]], tagIds: [] }));
    expect(order(a.container).slice(0, 3)).toEqual(['fa-fam-lead', 'fa-fam-class', 'fa-fam-badges']);
    a.unmount();
    const b = render(face(row({ subfamily: null })));
    expect(order(b.container)[0]).toBe('fa-fam-lead');
  });

  it('face card: style text first, then the format badge; no classification slot', () => {
    useCardFields.getState().set(['style', 'tags', 'format']);
    const { container } = render(face(row()));
    expect(order(container).slice(0, 2)).toEqual(['fa-fam-lead', 'fa-fam-badges']);
  });

  it('with the style field off there is no empty slot, and the style count moves after the chips', () => {
    useCardFields.getState().set(['tags', 'format']);
    const { container } = render(familyCard({ tagIds: [] }));
    expect(order(container)).toEqual(['fa-fam-class', 'fa-fam-badges', 'family-count']);
  });

  it('the slots have one fixed width for the whole grid and long text ends in an ellipsis', () => {
    expect(rule('.fa-fam-lead')).toMatch(/flex:\s*0 0 var\(--meta-lead\)/);
    expect(rule('.fa-fam-class')).toMatch(/flex:\s*0 0 var\(--meta-class\)/);
    expect(rule('.fa-fam-lead > .fa-fam-style')).toMatch(/text-overflow:\s*ellipsis/);
  });

  it('format badges look like the classification chip: an outlined pill', () => {
    expect(rule('.fa-fam-info .fa-fmt')).toMatch(/border:\s*1px solid var\(--border\)/);
    expect(rule('.fa-fam-info .fa-fmt')).toMatch(/border-radius:\s*999px/);
  });

  it('nothing in the head is pushed to the right edge, so hiding one leaves no hole', () => {
    expect(rule('.fa-fam-notes')).not.toBe('');
    expect(rule('.fa-fam-notes')).not.toMatch(/margin-left:\s*auto/);
    expect(rule('.fa-fam-badges')).not.toBe('');
    expect(rule('.fa-fam-badges')).not.toMatch(/margin-left:\s*auto/);
  });

  it('badges have one order on every card: file format first (it is on every card), then licence, then VAR', () => {
    useCardFields.getState().set(['license', 'variable', 'format']);
    const row = { faceId: 1, hashHex: 'ab', faceIndex: 0, family: 'Fraunces', subfamily: 'Regular', path: '/f/a.ttf', missing: false, viMissing: 0, isVariable: true, licenseClass: 'ofl', libraryState: null, onCloudOnly: false, scripts: [] } as never;
    for (const layout of ['grid', 'list'] as const) {
      const { container, unmount } = render(<FaceCell row={row} url={null} px={64} text="Ag" selected={false} mode="img" blobs={{} as never} loader={null} onSelect={() => {}} layout={layout} />);
      expect([...container.querySelectorAll('[data-testid^="face-license"],[data-testid="face-variable"],[data-testid="face-format"]')].map(e => e.getAttribute('data-testid'))).toEqual(['face-format', 'face-license', 'face-variable']);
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
