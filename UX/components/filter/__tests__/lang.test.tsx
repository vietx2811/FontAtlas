import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { useUiStore } from '../../../store/ui';
import { LangMissingNote } from '../../../features/library-grid/LangBadge';
import { LangPicker, langRank } from '../LangPicker';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { filterValues, removeType } from '../filterTypes';

const initial = useUiStore.getState();
const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, 260)); }); };
const filters = () => useUiStore.getState().filters;

describe('LangPicker', () => {
  beforeEach(() => { useUiStore.setState(initial, true); });

  it('lists languages with counts; a row cycles off → full → near → off', async () => {
    render(<LangPicker api={createMockApi()} query={{}} />); await settle();
    const fra = () => document.querySelector('[data-code=fra]') as HTMLElement;
    expect(fra()).not.toBeNull();
    fireEvent.click(fra()); expect(filters().langs).toEqual([{ code: 'fra', level: 'full' }]);
    fireEvent.click(fra()); expect(filters().langs).toEqual([{ code: 'fra', level: 'near' }]);
    fireEvent.click(fra()); expect(filters().langs).toBeUndefined(); expect(filters().langMode).toBeUndefined();
  });

  it('the all/any switch appears with 2+ languages and writes langMode', async () => {
    render(<LangPicker api={createMockApi()} query={{}} />); await settle();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    fireEvent.click(document.querySelector('[data-code=fra]')!); fireEvent.click(document.querySelector('[data-code=pol]')!);
    fireEvent.click(screen.getByLabelText('Một trong các ngôn ngữ'));
    expect(filters().langMode).toBe('any');
    fireEvent.click(screen.getByLabelText('Đủ tất cả'));
    expect(filters().langMode).toBeUndefined();
  });

  it('search narrows the list', async () => {
    render(<LangPicker api={createMockApi()} query={{}} />); await settle();
    fireEvent.change(screen.getByLabelText('Tìm ngôn ngữ'), { target: { value: 'tur' } });
    expect(document.querySelectorAll('.fa-lang-row')).toHaveLength(1);
  });

  it('a selected language with no matching face stays listed so it can be removed', async () => {
    useUiStore.setState({ ...useUiStore.getState(), filters: { langs: [{ code: 'zzz', level: 'full' }] } });
    render(<LangPicker api={createMockApi()} query={{}} />); await settle();
    expect(document.querySelector('[data-code=zzz]')).not.toBeNull();
  });

  it('the mock filter really narrows faces by language', async () => {
    const api = createMockApi();
    const all = (await api.queryFaces({ limit: 1000 })).total;
    const full = (await api.queryFaces({ limit: 1000, langs: [{ code: 'fra', level: 'full' }] })).total;
    const near = (await api.queryFaces({ limit: 1000, langs: [{ code: 'fra', level: 'near' }] })).total;
    expect(full).toBeGreaterThan(0); expect(full).toBeLessThan(all); expect(near).toBeGreaterThanOrEqual(full);
  });
});

describe('language chips', () => {
  it('langs form their own filter type, removed together', () => {
    const f = { langs: [{ code: 'vie', level: 'full' as const }, { code: 'fra', level: 'near' as const }], langMode: 'any' as const };
    const v = filterValues(f, [], 'all', []);
    expect([...v.keys()]).toEqual(['lang']);
    expect(v.get('lang')).toHaveLength(2);
    expect(removeType(f, 'lang', [], 'all')).toEqual({});
  });
});

describe('LangMissingNote', () => {
  const mk = (state: 'full' | 'near' | 'partial' | 'low' | 'below' | 'unknown', have = 120, code = 'vie') => <LangMissingNote badge={{ code, bcp47: code === 'vie' ? 'vi' : 'fr', state, have, total: 134 }} />;
  it('full and unknown show nothing (font đủ ký tự thì thẻ không hiện gì)', () => {
    expect(render(mk('full', 134)).container.firstChild).toBeNull();
    expect(render(mk('unknown')).container.firstChild).toBeNull();
  });
  it.each(['near', 'partial', 'low', 'below'] as const)('%s shows the red ! note, no ring', state => {
    render(mk(state)); const m = screen.getByTestId('lang-note');
    expect(m.textContent).toBe('!'); expect(m.getAttribute('data-kind')).toBe('warn'); expect(screen.queryByTestId('vi-mark')).toBeNull();
  });
  it('the tooltip says how many characters of which language are missing', () => {
    render(mk('partial', 120)); expect(screen.getByTestId('lang-note').getAttribute('aria-label')).toBe('Thiếu 14 ký tự tiếng Việt');
  });
});

describe('language ordering and badge colour', () => {
  it('langRank: vie first, common Latin in the stated order, then Cyrillic/Greek, then the rest', () => {
    const codes = [{ code: 'zzz', script: 'Latn' }, { code: 'ell', script: 'Grek' }, { code: 'rus', script: 'Cyrl' }, { code: 'ces', script: 'Latn' }, { code: 'eng', script: 'Latn' }, { code: 'vie', script: 'Latn' }, { code: 'fra', script: 'Latn' }];
    expect([...codes].sort((a, b) => langRank(a) - langRank(b)).map(c => c.code)).toEqual(['vie', 'eng', 'fra', 'ces', 'rus', 'ell', 'zzz']);
  });
  it('the picker renders vie before eng before fra', async () => {
    render(<LangPicker api={createMockApi()} query={{}} />); await settle();
    const order = [...document.querySelectorAll('.fa-lang-row')].map(r => r.getAttribute('data-code'));
    const at = (c: string) => order.indexOf(c);
    if (at('vie') >= 0) expect(at('vie')).toBe(0);
    if (at('eng') >= 0 && at('fra') >= 0) expect(at('eng')).toBeLessThan(at('fra'));
  });
  it('the language badge never uses the green "on" token (only the status dot does)', () => {
    const css = readFileSync(join(__dirname, '../../../features/library-grid/libraryGrid.css'), 'utf8');
    const rules = css.split('\n').filter(l => /\.fa-(lang-badge|vi-ring|vi\b|vi\.)/.test(l) && !/\.fa-vi-code/.test(l));
    expect(rules.length).toBeGreaterThan(3);
    for (const r of rules) expect(r).not.toMatch(/var\(--on\)/);
  });
});
