import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FamilyCard } from '../FamilyCard';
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
});
