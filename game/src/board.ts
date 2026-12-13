import type { Title } from './types';

/** A leaderboard row: gamer tag, score, total answer time in ms (lower wins ties). */
export interface Entry {
  i: string;
  s: number;
  t: number;
}

type Store = Record<string, Partial<Record<Title, Entry[]>>>;

const KEY = 'updraft.board.v1';
const RECENT_KEY = 'updraft.recent.v1';
const SIZE = 10;
const KEEP_DAYS = 14;

/** Local calendar date, so the board rolls over at the booth's midnight. */
export function today(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the game still plays, the board just won't persist */
  }
}

const better = (a: Entry, b: Entry) => b.s - a.s || a.t - b.t;

export function top(title: Title, n = SIZE): Entry[] {
  return (read<Store>(KEY, {})[today()]?.[title] ?? []).slice(0, n);
}

/** 1-based place this result would take today. */
export function placeFor(title: Title, s: number, t: number): number {
  return top(title).filter((e) => better(e, { i: '', s, t }) < 0).length + 1;
}

export function qualifies(title: Title, s: number, t: number): boolean {
  return s > 0 && placeFor(title, s, t) <= SIZE;
}

export function add(title: Title, entry: Entry): number {
  const store = read<Store>(KEY, {});
  const day = (store[today()] ??= {});
  const list = [...(day[title] ?? []), entry].sort(better).slice(0, SIZE);
  day[title] = list;
  const cutoff = today(new Date(Date.now() - KEEP_DAYS * 86400000));
  for (const k of Object.keys(store)) if (k < cutoff) delete store[k];
  write(KEY, store);
  return list.indexOf(entry) + 1;
}

export function clearToday(): void {
  const store = read<Store>(KEY, {});
  delete store[today()];
  write(KEY, store);
}

/** Card ids dealt in the last few runs, so people waiting in line can't memorise answers. */
export function recentCards(): Set<string> {
  return new Set(read<string[][]>(RECENT_KEY, []).flat());
}

export function rememberRun(ids: Iterable<string>, keepRuns: number): void {
  const runs = read<string[][]>(RECENT_KEY, []);
  runs.unshift([...ids]);
  write(RECENT_KEY, runs.slice(0, keepRuns));
}
