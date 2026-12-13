import '@fontsource/unbounded/700.css';
import '@fontsource/jetbrains-mono/800.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import './style.css';

import * as audio from './audio';
import * as board from './board';
import { Dealer } from './dealer';
import { listen, type Btn, type Source } from './input';
import { TITLE_NAME, type Card, type Config, type Deck, type Stat, type Title } from './types';

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const inEl = (root: HTMLElement, sel: string) => root.querySelector<HTMLElement>(sel)!;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const RANKS = ['Ground crew', 'Cloud chaser', 'Sky scout', 'Night pilot', 'Orbit analyst'];
/** Seconds of no typing before an unsaved gamer tag is dropped and the booth resets. */
const TAG_IDLE_S = 30;
const TAG_MAX = 16;

type Screen = 'title' | 'play' | 'over';

interface Run {
  title: Title;
  dealer: Dealer;
  score: number;
  busy: boolean;
  dead: boolean;
  /** ms spent on the current question (pauses while the tab is hidden) */
  elapsed: number;
  last: number;
  dur: number;
  /** total ms spent answering, used to break leaderboard ties */
  total: number;
  said: Btn | null;
}

let deck: Deck;
let cfg: Config;
let screen: Screen = 'title';
let run: Run | null = null;
/** True while the run-over screen is waiting for a gamer tag. */
let naming = false;
let lockUntil = 0;
let idleTimer = 0;
let clockFrame = 0;

const sky = $('#sky');
const bar = $('#bar');
const screens: Record<Screen, HTMLElement> = { title: $('#title'), play: $('#play'), over: $('#over') };
const cardA = $('#cardA');
const cardB = $('#cardB');
const vs = $('#vs');

/* ---------- helpers ---------- */

const tierOf = (score: number) => Math.min(Math.floor(score / cfg.setSize), cfg.gaps.length - 1);
const fmt = (value: number, stat: Stat) => value.toFixed(stat.decimals);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function show(next: Screen): void {
  screen = next;
  for (const [name, el] of Object.entries(screens)) el.hidden = name !== next;
  bar.hidden = next !== 'play';
  (document.activeElement as HTMLElement | null)?.blur?.();
}

/** Ignore input for a moment so a frantic press doesn't skip the next screen. */
const lock = (ms: number) => { lockUntil = performance.now() + ms; };
const setSky = (tier: number) => { sky.dataset.s = String(Math.min(tier, 4)); };

function replay(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

let toastTimer = 0;
function toast(text: string): void {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('on'), 1600);
}

function armIdle(seconds: number): void {
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(goTitle, seconds * 1000);
}

/* ---------- title ---------- */

function renderTitle(): void {
  for (const title of ['VAL', 'LOL'] as Title[]) {
    const list = board.top(title, 3);
    const rows = list.map((e, i) => {
      const li = document.createElement('li');
      const place = document.createElement('span');
      const who = document.createElement('span');
      const score = document.createElement('b');
      place.textContent = String(i + 1);
      who.textContent = e.i;
      score.textContent = String(e.s);
      li.append(place, who, score);
      return li;
    });
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No runs yet. Be the first.';
      rows.push(li);
    }
    $(`#top${title}`).replaceChildren(...rows);
  }
}

function goTitle(): void {
  clearTimeout(idleTimer);
  cancelAnimationFrame(clockFrame);
  clearTimeout(rcTimer);
  $('#rc').hidden = true;
  run = null;
  naming = false;
  setSky(0);
  renderTitle();
  show('title');
  lock(400);
}

/* ---------- play ---------- */

function start(title: Title): void {
  audio.select();
  const dealer = new Dealer(deck, title, cfg, board.recentCards());
  dealer.startRound(0);
  run = { title, dealer, score: 0, busy: false, dead: false, elapsed: 0, last: 0, dur: 0, total: 0, said: null };
  $('#tchip').textContent = TITLE_NAME[title];
  show('play');
  run.busy = true;
  roundCard(run, () => draw());
}

let rcTimer = 0;
/**
 * The between-rounds screen: a stripe sweeps across, "Round N" slams in, then the new stat.
 * The clock is stopped while it shows (run.busy), and draw() runs when it clears.
 */
function roundCard(r: Run, done: () => void): void {
  const el = $('#rc');
  const d = r.dealer;
  $('#rcn').textContent = `Round ${d.round}`;
  $('#rcs').textContent = cap(d.stat.label);
  $('#rck').textContent = d.stat.kind === 'team' ? 'Teams' : 'Players';
  $('#rcl').textContent = `${d.left} right answers to clear it`;
  el.hidden = false;
  replay(el, 'on');
  if (d.round > 1) audio.whoosh();
  setSky(tierOf(r.score));
  clearTimeout(rcTimer);
  rcTimer = window.setTimeout(() => {
    el.hidden = true;
    el.classList.remove('on');
    if (run !== r) return;
    r.busy = false;
    done();
  }, reduceMotion ? 1300 : 1900);
}

function fill(el: HTMLElement, card: Card, stat: Stat, reveal: boolean): void {
  inEl(el, '.chip').textContent = card.c9 ? 'Cloud9' : card.kind === 'team' ? 'Team' : 'Player';
  el.classList.toggle('c9', !!card.c9);
  const handle = inEl(el, '.handle');
  handle.textContent = card.name;
  handle.dataset.len = card.name.length > 13 ? 'xl' : card.name.length > 9 ? 'l' : '';
  inEl(el, '.team').textContent = card.kind === 'player' ? card.team ?? '' : '';
  inEl(el, '.stat').textContent = stat.label;
  inEl(el, '.val').textContent = reveal ? fmt(card.value, stat) : '';
  if (!reveal) inEl(el, '.slot .val').textContent = '';
}

function draw(): void {
  const r = run!;
  const { anchor, next, stat } = r.dealer;
  fill(cardA, anchor, stat, true);
  fill(cardB, next, stat, false);
  inEl(screens.play, '.row').classList.remove('out');
  cardB.classList.remove('rev', 'ok', 'bad');
  vs.textContent = 'vs';
  vs.className = 'vs';
  $('#sc').textContent = String(r.score);
  setSky(tierOf(r.score));
  if (!reduceMotion) replay(cardB, 'in');
  startClock();
}

function startClock(): void {
  const r = run!;
  cancelAnimationFrame(clockFrame);
  r.dur = cfg.seconds[Math.min(tierOf(r.score), cfg.seconds.length - 1)] * 1000;
  r.elapsed = 0;
  r.last = performance.now();
  bar.style.transform = 'scaleX(1)';
  bar.classList.remove('low');
  clockFrame = requestAnimationFrame(tickClock);
}

function tickClock(now: number): void {
  const r = run;
  if (!r || r.busy || r.dead || screen !== 'play') return;
  if (!document.hidden) r.elapsed += Math.min(now - r.last, 100);
  r.last = now;
  const left = Math.max(0, 1 - r.elapsed / r.dur);
  bar.style.transform = `scaleX(${left})`;
  bar.classList.toggle('low', r.dur - r.elapsed < 2000);
  if (left <= 0) {
    answer(null);
    return;
  }
  clockFrame = requestAnimationFrame(tickClock);
}

/** Count the hidden number up from zero, ticking, then call done. */
function countUp(card: Card, stat: Stat, done: () => void): void {
  const out = inEl(cardB, '.slot .val');
  const t0 = performance.now();
  const dur = reduceMotion ? 120 : 700;
  let lastTick = 0;
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / dur);
    const eased = 1 - (1 - k) ** 3;
    out.textContent = fmt(card.value * eased, stat);
    if (k < 1 && now - lastTick > 60) {
      audio.tick(eased);
      lastTick = now;
    }
    if (k < 1) requestAnimationFrame(step);
    else {
      out.textContent = fmt(card.value, stat);
      done();
    }
  };
  requestAnimationFrame(step);
}

/** b = 'A' (Higher), 'B' (Lower) or null when the clock ran out. */
function answer(b: Btn | null): void {
  const r = run;
  if (!r || r.busy || r.dead) return;
  r.busy = true;
  r.said = b;
  r.total += r.elapsed;
  cancelAnimationFrame(clockFrame);
  cardB.classList.add('rev');

  countUp(r.dealer.next, r.dealer.stat, () => {
    if (run !== r) return;
    const higher = r.dealer.nextIsHigher();
    const right = b === 'A' ? higher : b === 'B' ? !higher : false;

    if (right) {
      r.score++;
      cardB.classList.add('ok');
      vs.textContent = '✓';
      vs.classList.add('ok');
      $('#sc').textContent = String(r.score);
      audio.chime(r.score);
      setTimeout(() => {
        if (run !== r) return;
        const tier = tierOf(r.score);
        if (!reduceMotion) replay(sky, 'climb');
        if (r.dealer.scored(tier)) {
          r.dealer.startRound(tier);
          if (!reduceMotion) replay(inEl(screens.play, '.row'), 'out');
          roundCard(r, () => draw());
          return;
        }
        r.busy = false;
        draw();
      }, reduceMotion ? 250 : 650);
    } else {
      r.dead = true;
      cardB.classList.add('bad');
      vs.textContent = '✗';
      vs.classList.add('bad');
      audio.thud();
      if (!reduceMotion) replay(inEl(screens.play, '.frame'), 'shake');
      setTimeout(() => { if (run === r) gameOver(); }, 1300);
    }
  });
}

/* ---------- run over ---------- */

function gameOver(): void {
  const r = run!;
  const { next, stat } = r.dealer;
  board.rememberRun(r.dealer.used, cfg.recentRunsNoRepeat);

  $('#os').textContent = String(r.score);
  $('#orank').textContent = RANKS[Math.min(tierOf(r.score), RANKS.length - 1)];
  const said = r.said === 'A' ? 'You said higher.' : r.said === 'B' ? 'You said lower.' : 'Time ran out.';
  $('#omiss').textContent = `${next.name}: ${fmt(next.value, stat)} ${stat.label}. ${said}`;
  $('#prize').hidden = r.score < cfg.prizeLine;
  $('#place').textContent = '';

  const tag = $('#tag') as HTMLInputElement;
  naming = board.qualifies(r.title, r.score, r.total);
  $('#ini').hidden = !naming;
  $('#cont').hidden = naming;
  show('over');
  lock(900);
  if (naming) {
    tag.value = '';
    tag.classList.remove('bad');
    // Wait out the lock so a key still held from the last answer doesn't land in the box.
    setTimeout(() => { if (naming) tag.focus(); }, 300);
    armIdle(TAG_IDLE_S);
  } else {
    armIdle(cfg.idleSeconds);
  }
}

/** Tidy a typed tag: no control characters, single spaces, at most TAG_MAX characters. */
function cleanTag(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, TAG_MAX);
}

function saveTag(): void {
  const r = run;
  const input = $('#tag') as HTMLInputElement;
  if (!naming || !r) return;
  const name = cleanTag(input.value);
  if (!name) {
    replay(input, 'bad');
    input.focus();
    return;
  }
  naming = false;
  const place = board.add(r.title, { i: name, s: r.score, t: Math.round(r.total) });
  input.blur();
  audio.select();
  $('#ini').hidden = true;
  $('#place').textContent = `${name}, you're #${place} today`;
  $('#cont').hidden = false;
  lock(600);
  armIdle(cfg.idleSeconds);
}

function skipTag(): void {
  if (!naming) return;
  naming = false;
  ($('#tag') as HTMLInputElement).blur();
  $('#ini').hidden = true;
  $('#cont').hidden = false;
  lock(400);
  armIdle(cfg.idleSeconds);
}

$('#ini').addEventListener('submit', (e) => { e.preventDefault(); saveTag(); });
$('#tag').addEventListener('input', () => armIdle(TAG_IDLE_S));
$('#tag').addEventListener('keydown', (e) => { if (e.key === 'Escape') skipTag(); });

/* ---------- input ---------- */

function onButton(b: Btn, src: Source): void {
  if (!deck || performance.now() < lockUntil) return;
  if (src === 'swipe' && screen !== 'play') return;
  if (screen === 'title') {
    document.querySelectorAll('.pick')[b === 'A' ? 0 : 1].classList.add('go');
    setTimeout(() => document.querySelectorAll('.pick').forEach((p) => p.classList.remove('go')), 300);
    start(b === 'A' ? 'VAL' : 'LOL');
  } else if (screen === 'play') {
    answer(b);
  } else if (naming) {
    // Typing goes to the tag box; a stray button press just puts the cursor back there.
    ($('#tag') as HTMLInputElement).focus();
  } else {
    goTitle();
  }
}

/** Hidden booth-operator shortcuts (Ctrl+Shift+key). */
function onOperator(key: string): void {
  if (key === 'L') {
    board.clearToday();
    renderTitle();
    toast("Today's leaderboard cleared");
  } else if (key === 'M') {
    toast(audio.toggleMute() ? 'Sound off' : 'Sound on');
  } else if (key === 'F') {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => toast('Fullscreen blocked'));
  }
}

/* ---------- boot ---------- */

async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(new URL(path, document.baseURI), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

function makeStars(): void {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 90; i++) {
    const star = document.createElement('i');
    star.style.left = `${(Math.random() * 100).toFixed(1)}%`;
    star.style.top = `${(Math.random() * 80).toFixed(1)}%`;
    star.style.opacity = (0.3 + Math.random() * 0.7).toFixed(2);
    frag.append(star);
  }
  $('#stars').append(frag);
}

async function boot(): Promise<void> {
  makeStars();
  try {
    [deck, cfg] = await Promise.all([getJSON<Deck>('data/cards.json'), getJSON<Config>('config.json')]);
  } catch (err) {
    $('#foot').textContent = 'Could not load the questions. Check data/cards.json and config.json.';
    console.error(err);
    return;
  }
  $('#foot').textContent = deck.meta.source === 'sample'
    ? 'Sample data: invented players and numbers, not real stats'
    : deck.meta.source === 'public'
      ? `Real 2026 tier-1 pro stats · LoL: Leaguepedia (CC BY-SA) · VALORANT: vlr.gg · updated ${deck.meta.generated}`
      : `Data: GRID · updated ${deck.meta.generated}`;
  // Touch screens have no left/right buttons, so say "tap" instead.
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) {
    document.querySelectorAll('.hint').forEach((el) => { el.textContent = 'Tap to play'; });
    $('#cont').textContent = 'Tap to continue';
  }
  renderTitle();
  listen(onButton, onOperator);
}

void boot();

// Dev-only hook for the automated browser test (tools/e2e.mjs). Stripped from production builds.
if (import.meta.env.DEV) {
  Object.assign(window, {
    __updraft: { state: () => ({ screen, score: run?.score, busy: run?.busy, stat: run?.dealer.stat.id, round: run?.dealer.round, left: run?.dealer.left, naming, higher: run?.dealer.nextIsHigher(), sky: sky.dataset.s }) },
  });
}
