import { describe, expect, it } from 'vitest';
import { isAllowed } from './tagfilter';

describe('gamer tag filter', () => {
  it('lets ordinary tags through, including ones that contain blocked letters', () => {
    for (const t of ['xX Sky Ace Xx', 'Raccoon', 'Torpedo', 'GrapeJuice', 'Therapist', 'Peacock', 'Skyscraper',
      'Assassin', 'Classic', 'Cucumber', 'Hancock', 'tenZ fan', 'C9 Forever', 'Ñandú', '9000', 'Titan']) {
      expect(isAllowed(t), t).toBe(true);
    }
  });
  it('blocks offensive tags, including disguised ones', () => {
    for (const t of ['fuck', 'F U C K', 'fuuuck', 'f.u.c.k', 'Fu<k'.replace('<', 'c'), 'sh1t', '$hit', 'b1tch', 'n1gg@', 'ass', 'big ass', 'xX_ass_Xx', 'kys', 'h1tler']) {
      expect(isAllowed(t), t).toBe(false);
    }
  });
});
