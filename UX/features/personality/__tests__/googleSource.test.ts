import { describe, expect, it } from 'vitest';
import { personalityTip } from '../personality';

describe('personality from a Google Fonts tag', () => {
  it('names Google Fonts as the source and shows no confidence figure', () => {
    const tip = personalityTip({ dim: 'sincerity', validated: true, score: 0.8, confidence: 1, source: 'google' });
    expect(tip).toContain('Google Fonts');
    expect(tip).not.toContain('100');
  });
});
