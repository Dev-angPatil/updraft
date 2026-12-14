import type { Card, Config, Deck, Stat, Title } from './types';

export type Rng = () => number;

/** The value as the player sees it. All comparisons use this, so 1.234 vs 1.231 shown as "1.23" never meet. */
export const shown = (value: number, decimals: number): number => Number(value.toFixed(decimals));

/** How far apart two numbers are, as bigger / smaller. */
export const gap = (a: number, b: number): number => {
  const lo = Math.min(a, b);
  return lo <= 0 ? Infinity : Math.max(a, b) / lo;
};

/**
 * Where each shown value sits in its stat, from 0 (lowest) to 1 (highest).
 * Difficulty is the distance between two cards in this ranking, not the ratio of their numbers:
 * ratios don't work for tightly bunched stats (K/D 0.8-1.35, headshot % 18-36), and the ranking
 * means the same thing for every stat. 0.5 apart = easy; 0.05 apart = a close call.
 */
export function ranks(values: number[]): Map<number, number> {
  const sorted = [...new Set(values)].sort((x, y) => x - y);
  const n = Math.max(sorted.length - 1, 1);
  return new Map(sorted.map((v, i) => [v, i / n]));
}

const pickOne = <T>(items: T[], rng: Rng): T => items[Math.floor(rng() * items.length)];

export function shuffle<T>(items: T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Deals the cards for one run.
 *
 * - A run is a series of rounds. Each round plays one stat for a random 3-5 right answers (cfg.roundLength),
 *   then switches to a stat drawn from a shuffled bag: every stat plays once before any repeats, and a
 *   round never plays the same stat as the round before it.
 * - Inside a round, cards chain: the card just guessed becomes the next anchor.
 * - The tier (0..4) picks how close the two numbers are allowed to be.
 * - No card repeats in a run; cards from recent runs are avoided while enough others remain.
 */
export class Dealer {
  readonly playable: Stat[];
  stat!: Stat;
  /** Right answers left before the stat changes. */
  left = 0;
  round = 0;
  private bag: Stat[] = [];
  anchor!: Card;
  next!: Card;
  readonly used = new Set<string>();
  private readonly pools = new Map<string, Card[]>();
  private readonly rankOf = new Map<string, Map<number, number>>();

  constructor(
    deck: Deck,
    title: Title,
    private readonly cfg: Config,
    private readonly recent: ReadonlySet<string> = new Set(),
    private readonly rng: Rng = Math.random,
  ) {
    for (const s of deck.stats.filter((s) => s.title === title)) {
      const cards = deck.cards.filter((c) => c.stat === s.id && c.value > 0);
      const distinct = new Set(cards.map((c) => shown(c.value, s.decimals)));
      if (distinct.size >= cfg.minCardsPerStat) {
        this.pools.set(s.id, cards);
        this.rankOf.set(s.id, ranks([...distinct]));
      }
    }
    this.playable = deck.stats.filter((s) => this.pools.has(s.id));
    if (this.playable.length === 0) throw new Error(`No playable stats for ${title}`);
  }

  /** Start the next round at difficulty `tier`: a new stat, a fresh anchor, a new round length. */
  startRound(tier: number): void {
    if (this.bag.length === 0) this.bag = shuffle(this.playable, this.rng);
    let i = this.bag.findIndex((s) => s !== this.stat);
    if (i < 0) i = 0; // only one playable stat
    this.stat = this.bag.splice(i, 1)[0];
    this.round++;
    const [lo, hi] = this.cfg.roundLength;
    this.left = lo + Math.floor(this.rng() * (hi - lo + 1));
    const pool = this.pool();
    const fresh = this.prefer(pool.filter((c) => !this.used.has(c.id)));
    const c9 = fresh.filter((c) => c.c9);
    this.anchor = c9.length && this.rng() < this.cfg.c9AnchorChance ? pickOne(c9, this.rng) : pickOne(fresh.length ? fresh : pool, this.rng);
    this.used.add(this.anchor.id);
    this.next = this.pickNext(tier);
  }

  /**
   * After a right answer. Returns true when that answer ended the round,
   * in which case the caller should call startRound; otherwise the guessed card becomes the anchor.
   */
  scored(tier: number): boolean {
    if (--this.left <= 0) return true;
    this.advance(tier);
    return false;
  }

  advance(tier: number): void {
    this.anchor = this.next;
    this.next = this.pickNext(tier);
  }

  /** True when the hidden card's shown value is higher than the anchor's. */
  nextIsHigher(): boolean {
    const d = this.stat.decimals;
    return shown(this.next.value, d) > shown(this.anchor.value, d);
  }

  private pool(): Card[] {
    return this.pools.get(this.stat.id)!;
  }

  /** Avoid cards from recent runs while at least three others remain. */
  private prefer(cards: Card[]): Card[] {
    const notRecent = cards.filter((c) => !this.recent.has(c.id));
    return notRecent.length >= 3 ? notRecent : cards;
  }

  /** Distance between two cards in this stat's ranking, 0..1. */
  spread(a: Card, b: Card): number {
    const r = this.rankOf.get(this.stat.id)!;
    const d = this.stat.decimals;
    return Math.abs(r.get(shown(a.value, d))! - r.get(shown(b.value, d))!);
  }

  /**
   * Picks the hidden card.
   *
   * Direction first, as a fair coin flip. Without that, chained cards alternate: after a "higher"
   * the anchor ranks high, so almost every card far enough away is lower again. If the chosen
   * direction has no card at this difficulty (the anchor is near the top or bottom), it flips.
   *
   * The difficulty band (a spread in the ranking) comes from the tier, but now and then
   * (cfg.closeCallChance) a question borrows a harder tier's band, so close calls also turn up early.
   */
  private pickNext(tier: number): Card {
    const d = this.stat.decimals;
    const a = shown(this.anchor.value, d);
    const last = this.cfg.gaps.length - 1;
    let t = Math.min(tier, last);
    if (t < last && this.rng() < this.cfg.closeCallChance) t = Math.min(last, t + 2 + Math.floor(this.rng() * 2));
    const [lo, hi] = this.cfg.gaps[t];

    const legal = this.pool().filter((c) => c.id !== this.anchor.id && shown(c.value, d) !== a);
    let free = legal.filter((c) => !this.used.has(c.id));
    if (free.length === 0) free = legal; // pool exhausted: allow repeats rather than stall
    free = this.prefer(free);

    const sp = (c: Card) => this.spread(this.anchor, c);
    const fits = (c: Card) => sp(c) >= lo && sp(c) <= hi;
    const higher = free.filter((c) => shown(c.value, d) > a && fits(c));
    const lower = free.filter((c) => shown(c.value, d) < a && fits(c));
    const up = this.rng() < 0.5;
    const side = (up ? higher : lower).length ? (up ? higher : lower) : (up ? lower : higher);
    const choices = side.length
      ? side
      : [...free].sort((x, y) => Math.abs(sp(x) - lo) - Math.abs(sp(y) - lo)).slice(0, 3);
    const card = pickOne(choices, this.rng);
    this.used.add(card.id);
    return card;
  }
}

/**
 * A pair of real cards for the attract loop (the self-playing demo shown while the booth is idle).
 * Same stat, numbers that differ as shown, a Cloud9 anchor when one exists for the stat
 * (half the time), and a clear gap so a passer-by can follow the answer at a glance.
 */
export function demoPair(deck: Deck, title: Title, rng: Rng = Math.random): { stat: Stat; anchor: Card; next: Card } | null {
  const stats = shuffle(deck.stats.filter((s) => s.title === title), rng);
  for (const stat of stats) {
    const pool = deck.cards.filter((c) => c.stat === stat.id && c.title === title);
    if (pool.length < 2) continue;
    const rank = ranks(pool.map((c) => shown(c.value, stat.decimals)));
    const c9 = pool.filter((c) => c.c9);
    const anchor = c9.length && rng() < 0.5 ? pickOne(c9, rng) : pickOne(pool, rng);
    const a = rank.get(shown(anchor.value, stat.decimals))!;
    const far = pool.filter((c) => c !== anchor && Math.abs(rank.get(shown(c.value, stat.decimals))! - a) >= 0.25);
    if (!far.length) continue;
    return { stat, anchor, next: pickOne(far, rng) };
  }
  return null;
}
