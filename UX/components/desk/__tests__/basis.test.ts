import { describe, expect, it } from 'vitest';
import { EMPTY_BASIS, basisCount, keepLanguages, setAxis, toggleLanguage, togglePersonality } from '../basis';

describe('Cơ sở ghép', () => {
  it('each axis has 3 levels; picking the same level again clears it', () => {
    let b = setAxis(EMPTY_BASIS, 'class', 'contrast');
    expect(b.axes.class).toBe('contrast');
    b = setAxis(b, 'class', 'similar'); expect(b.axes.class).toBe('similar');
    b = setAxis(b, 'class', 'similar'); expect(b.axes.class).toBeUndefined();
  });
  it('personality is pick-one-of-5 (toggle) and languages are a set; count follows', () => {
    let b = togglePersonality(EMPTY_BASIS, 'sincerity'); b = togglePersonality(b, 'ruggedness');
    expect(b.personality).toBe('ruggedness');
    b = toggleLanguage(b, 'vietnamese'); b = toggleLanguage(b, 'cyrl'); b = toggleLanguage(b, 'cyrl');
    expect(b.languages).toEqual(['vietnamese']);
    expect(basisCount(setAxis(b, 'weight', 'moderate'))).toBe(3);
    expect(basisCount(EMPTY_BASIS)).toBe(0);
  });
  it('keepLanguages needs every chosen script, but keeps fonts whose scripts are unknown', () => {
    const items = [{ row: { scripts: ['latn', 'vietnamese'] } }, { row: { scripts: ['latn'] } }, { row: {} }];
    expect(keepLanguages(items, ['vietnamese'])).toHaveLength(2);
    expect(keepLanguages(items, [])).toHaveLength(3);
  });
});
