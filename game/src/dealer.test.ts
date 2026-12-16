import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Dealer, demoPair, shown } from './dealer';
import type { Config, Deck } from './types';

const deck: Deck = JSON.parse(readFileSync(new URL('../public/data/cards.json', import.meta.url), 'utf8'));
const cfg: Config = JSON.parse(readFileSync(new URL('../public/config.json', import.meta.url), 'utf8'));

/** Small seeded generator so failures are reproducible. */
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** Play a perfect run of `answers` questions and return every pair dealt, with its round number. */
function perfectRun(title: 'VAL' | 'LOL', answers: number, seed: number) {
  const d = new Dealer(deck, title, cfg, new Set(), seeded(seed));
  const pairs: { stat: string; round: number; a: number; b: number; spread: number; tier: number; ids: [string, string] }[] = [];
  d.startRound(0);
  for (let score = 0; score < answers; score++) {
    const tier = Math.min(Math.floor(score / cfg.setSize), cfg.gaps.length - 1);
    const dec = d.stat.decimals;
    pairs.push({ stat: d.stat.id, round: d.round, a: shown(d.anchor.value, dec), b: shown(d.next.value, dec), spread: d.spread(d.anchor, d.next), tier, ids: [d.anchor.id, d.next.id] });
    const nextTier = Math.min(Math.floor((score + 1) / cfg.setSize), cfg.gaps.length - 1);
    if (d.scored(nextTier)) d.startRound(nextTier);
  }
  return pairs;
}

/** Stats in the order rounds played them, one entry per round. */
const roundStats = (pairs: ReturnType<typeof perfectRun>) =>
  pairs.filter((p, i) => i === 0 || p.round !== pairs[i - 1].round).map((p) => p.stat);

describe('Dealer', () => {
  for (const title of ['VAL', 'LOL'] as const) {
    it(`${title}: never deals a tie, as shown on screen`, () => {
      for (let seed = 1; seed <= 50; seed++) {
        for (const p of perfectRun(title, 30, seed)) expect(p.a).not.toBe(p.b);
      }
    });

    it(`${title}: never repeats a card within a run`, () => {
      for (let seed = 1; seed <= 50; seed++) {
        const seen = new Set<string>();
        for (const p of perfectRun(title, 30, seed)) {
          expect(seen.has(p.ids[1])).toBe(false);
          seen.add(p.ids[0]);
          seen.add(p.ids[1]);
        }
      }
    });

    it(`${title}: each round lasts 3-5 right answers`, () => {
      const [lo, hi] = cfg.roundLength;
      for (let seed = 1; seed <= 50; seed++) {
        const run = perfectRun(title, 40, seed);
        const len = new Map<number, number>();
        for (const p of run) len.set(p.round, (len.get(p.round) ?? 0) + 1);
        const last = Math.max(...len.keys());
        for (const [round, n] of len) {
          if (round === last) continue; // the run stopped mid-round
          expect(n).toBeGreaterThanOrEqual(lo);
          expect(n).toBeLessThanOrEqual(hi);
        }
      }
    });

    it(`${title}: the stat changes every round and the first three rounds are all different`, () => {
      for (let seed = 1; seed <= 50; seed++) {
        const stats = roundStats(perfectRun(title, 40, seed));
        for (let i = 1; i < stats.length; i++) expect(stats[i]).not.toBe(stats[i - 1]);
        expect(new Set(stats.slice(0, 3)).size).toBe(3);
      }
    });

    it(`${title}: runs open on different stats`, () => {
      const openers = new Set(Array.from({ length: 40 }, (_, i) => perfectRun(title, 1, i + 1)[0].stat));
      expect(openers.size).toBeGreaterThanOrEqual(3);
    });

    it(`${title}: early questions are easy and late ones close`, () => {
      const early: number[] = [];
      const late: number[] = [];
      for (let seed = 1; seed <= 40; seed++) {
        for (const p of perfectRun(title, 25, seed)) (p.tier === 0 ? early : p.tier === 4 ? late : []).push(p.spread);
      }
      const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)];
      expect(median(early)).toBeGreaterThanOrEqual(cfg.gaps[0][0]);
      expect(median(late)).toBeLessThanOrEqual(cfg.gaps[3][1]);
    });
  }

  for (const title of ['VAL', 'LOL'] as const) {
    it(`${title}: higher/lower is a coin flip, so streaks happen instead of strict alternation`, () => {
      let same = 0;
      let pairs = 0;
      let longest = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const run = perfectRun(title, 30, seed);
        let streak = 1;
        for (let i = 1; i < run.length; i++) {
          if (run[i].round !== run[i - 1].round) { streak = 1; continue; }
          const prevUp = run[i - 1].b > run[i - 1].a;
          const up = run[i].b > run[i].a;
          pairs++;
          if (up === prevUp) { same++; streak++; longest = Math.max(longest, streak); } else streak = 1;
        }
      }
      expect(same / pairs).toBeGreaterThan(0.38);
      expect(same / pairs).toBeLessThan(0.62);
      expect(longest).toBeGreaterThanOrEqual(4);
    });

    it(`${title}: close calls sometimes turn up in the easy opening questions`, () => {
      let close = 0;
      let total = 0;
      for (let seed = 1; seed <= 60; seed++) {
        for (const p of perfectRun(title, 5, seed)) {
          total++;
          if (p.spread < cfg.gaps[1][0]) close++;
        }
      }
      expect(close / total).toBeGreaterThan(0.08);
      expect(close / total).toBeLessThan(0.45);
    });
  }

  it('avoids cards from recent runs when it can', () => {
    const d1 = new Dealer(deck, 'VAL', cfg, new Set(), seeded(7));
    d1.startRound(0);
    const recent = new Set(deck.cards.filter((c) => c.stat === d1.stat.id).slice(0, 20).map((c) => c.id));
    for (let seed = 1; seed <= 30; seed++) {
      const d = new Dealer(deck, 'VAL', cfg, recent, seeded(seed));
      for (let s = 0; s < d.playable.length; s++) {
        d.startRound(0);
        if (d.stat.id === d1.stat.id) {
          expect(recent.has(d.anchor.id)).toBe(false);
          expect(recent.has(d.next.id)).toBe(false);
        }
      }
    }
  });
});

describe('demoPair (attract loop)', () => {
  it('always finds a same-stat pair with different shown numbers, for both games', () => {
    for (const title of ['VAL', 'LOL'] as const) {
      const rng = seeded(title === 'VAL' ? 7 : 11);
      for (let i = 0; i < 200; i++) {
        const p = demoPair(deck, title, rng)!;
        expect(p).not.toBeNull();
        expect(p.anchor.stat).toBe(p.stat.id);
        expect(p.next.stat).toBe(p.stat.id);
        expect(p.anchor.title).toBe(title);
        expect(shown(p.anchor.value, p.stat.decimals)).not.toBe(shown(p.next.value, p.stat.decimals));
      }
    }
  });

  it('opens on a Cloud9 card some of the time', () => {
    const rng = seeded(3);
    const c9 = Array.from({ length: 200 }, () => demoPair(deck, 'VAL', rng)!.anchor.c9).filter(Boolean).length;
    expect(c9).toBeGreaterThan(20);
  });
});
