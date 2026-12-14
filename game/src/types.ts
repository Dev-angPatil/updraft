export type Title = 'VAL' | 'LOL';
export type Kind = 'player' | 'team';

/** One stat = one kind of question. A run switches stat every few right answers (a "round"). */
export interface Stat {
  id: string;
  title: Title;
  kind: Kind;
  /** Read after the number: "412" / "kills this season". */
  label: string;
  /** Values are compared as shown, rounded to this many decimals. */
  decimals: number;
}

export interface Card {
  id: string;
  title: Title;
  stat: string;
  kind: Kind;
  name: string;
  team?: string;
  c9?: boolean;
  value: number;
}

export interface Deck {
  meta: { source: 'grid' | 'sample' | string; generated: string; note?: string };
  stats: Stat[];
  cards: Card[];
}

export interface Config {
  /** Right answers per difficulty step. */
  setSize: number;
  /** [min, max] right answers before the stat changes. */
  roundLength: [number, number];
  /** Per tier: [min, max] distance between the two cards in the stat's ranking (0 = lowest, 1 = highest). */
  gaps: [number, number][];
  /** Chance that a question borrows a harder tier's gap, so close calls also happen early. */
  closeCallChance: number;
  /** Per tier: seconds on the clock. */
  seconds: number[];
  prizeLine: number;
  idleSeconds: number;
  /** Seconds of quiet on the title screen before the self-playing demo starts. 0 = never. */
  attractSeconds?: number;
  recentRunsNoRepeat: number;
  minCardsPerStat: number;
  c9AnchorChance: number;
  /** Where result-card QR codes point (the public deploy). Empty = this page's own address. */
  shareUrl: string;
}

export const TITLE_NAME: Record<Title, string> = {
  VAL: 'VALORANT',
  LOL: 'League of Legends',
};
