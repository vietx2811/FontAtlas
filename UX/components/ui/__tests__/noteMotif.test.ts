import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const rule = (file: string, selector: string) => {
  const css = readFileSync(new URL(file, import.meta.url), 'utf8');
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('motif "!": vòng viền mảnh, không tô nền đặc (owner chốt 2026-12-07)', () => {
  it.each([['../noteMark.css', '.fa-note'], ['../../main/selectionPill.css', '.fa-narrow-tag b']])('%s %s', (file, selector) => {
    const body = rule(file, selector);
    expect(body).toContain('background: transparent');
    expect(body).toContain('box-shadow: inset 0 0 0 1px');
  });
});
