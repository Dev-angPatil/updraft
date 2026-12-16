import '@fontsource/unbounded/700.css';
import '@fontsource/jetbrains-mono/800.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import './style.css';

import * as audio from './audio';
import * as board from './board';
import * as fx from './fx';
import { Dealer, demoPair, shown } from './dealer';
import * as share from './share';
import { isAllowed } from './tagfilter';
import { listen, type Btn, type Source } from './input';
import { TITLE_NAME, type Card, type Config, type Deck, type Stat, type Title } from './types';

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const inEl = (root: HTMLElement, sel: string) => root.querySelector<HTMLElement>(sel)!;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How long the between-rounds card stays up (keep in step with the .rc animations in style.css). */
const ROUND_CARD_MS = 2800;
/** Seconds of no typing before an unsaved gamer tag is dropped and the booth resets. */
const TAG_IDLE_S = 30;
const TAG_MAX = 16;
const TAG_HINT = 'Enter to save · Esc to skip';

type Screen = 'title' | 'attract' | 'play' | 'over' | 'share';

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
const screens: Record<Screen, HTMLElement> = { title: $('#title'), attract: $('#attract'), play: $('#play'), over: $('#over'), share: $('#share') };
const cardA = $('#cardA');
const cardB = $('#cardB');
const vs = $('#vs');
const flash = $('#flash');
/** How long screen entrance animations run; the .enter class comes off after this. */
const ENTER_MS = 1500;

/* ---------- helpers ---------- */

const tierOf = (score: number) => Math.min(Math.floor(score / cfg.setSize), cfg.gaps.length - 1);
const fmt = (value: number, stat: Stat) => value.toFixed(stat.decimals);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

let enterTimer = 0;
function show(next: Screen): void {
  const changed = screen !== next || screens[next].hidden;
  screen = next;
  for (const [name, el] of Object.entries(screens)) el.hidden = name !== next;
  bar.hidden = next !== 'play';
  if (next !== 'play') flash.className = 'flash';
  (document.activeElement as HTMLElement | null)?.blur?.();
  if (changed && !reduceMotion) {
    // Entrance animations hang off .enter; take it off afterwards so it can't fight later ones (the miss shake).
    const el = screens[next];
    for (const s of Object.values(screens)) s.classList.remove('enter');
    replay(el, 'enter');
    clearTimeout(enterTimer);
    enterTimer = window.setTimeout(() => el.classList.remove('enter'), ENTER_MS);
  }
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
      li.style.setProperty('--i', String(i));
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
  clearTimeout(attractTimer);
  cancelAnimationFrame(clockFrame);
  clearTimeout(rcTimer);
  $('#rc').hidden = true;
  run = null;
  naming = false;
  setSky(0);
  flash.className = 'flash';
  renderTitle();
  show('title');
  lock(400);
  armAttract();
}

/* ---------- attract loop ---------- */

/** Booth screens only: phones and result-card pages never run the demo. */
let attractOn = false;
let attractTimer = 0;
const DEMO_PAIRS = 4;

/** After a quiet spell on the title screen, start the self-playing demo. */
function armAttract(): void {
  clearTimeout(attractTimer);
  const secs = cfg?.attractSeconds ?? 25;
  if (attractOn && secs > 0) attractTimer = window.setTimeout(() => demo(0), secs * 1000);
}

/**
 * One demo question with real cards: the anchor's number, a "?" that counts up to the answer,
 * then "Higher" or "Lower". Silent, so it doesn't wear on the booth staff. Back to the title
 * (and its leaderboard) after a few pairs; any button press goes there at once.
 */
function demo(n: number): void {
  if (screen !== 'title' && screen !== 'attract') return;
  if (n >= DEMO_PAIRS) {
    goTitle();
    return;
  }
  const title: Title = n % 2 ? 'LOL' : 'VAL';
  const pair = demoPair(deck, title);
  if (!pair) return;
  const a = $('#demoA');
  const b = $('#demoB');
  const v = $('#demoVs');
  $('#atitle').textContent = TITLE_NAME[title];
  fill(a, pair.anchor, pair.stat, true);
  fill(b, pair.next, pair.stat, false);
  inEl(b, '.slot .val').textContent = '?';
  b.classList.remove('ok');
  v.className = 'vs';
  v.textContent = 'vs';
  setSky(n % 5);
  show('attract');
  if (!reduceMotion) replay(b, 'in');
  attractTimer = window.setTimeout(() => {
    countUp(inEl(b, '.slot .val'), pair.next, pair.stat, () => {
      if (screen !== 'attract') return;
      const up = shown(pair.next.value, pair.stat.decimals) > shown(pair.anchor.value, pair.stat.decimals);
      b.classList.add('ok');
      v.className = `vs ${up ? 'up' : 'down'}`;
      v.textContent = up ? '▲ Higher' : '▼ Lower';
      attractTimer = window.setTimeout(() => demo(n + 1), 2800);
    }, false);
  }, 2600);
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
  $('#rcbig').textContent = `Round ${d.round} · Round ${d.round} · Round ${d.round}`;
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
  }, reduceMotion ? 1800 : ROUND_CARD_MS);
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
  cardA.classList.remove('leave');
  cardB.classList.remove('rev', 'ok', 'bad', 'glide');
  cardB.style.transform = '';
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
  const low = r.dur - r.elapsed < 2000;
  bar.classList.toggle('low', low);
  flash.classList.toggle('low', low);
  if (left <= 0) {
    answer(null);
    return;
  }
  clockFrame = requestAnimationFrame(tickClock);
}

/** Count the hidden number up from zero, ticking, then call done. */
function countUp(out: HTMLElement, card: Card, stat: Stat, done: () => void, sound = true): void {
  const t0 = performance.now();
  const dur = reduceMotion ? 120 : 700;
  let lastTick = 0;
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / dur);
    const eased = 1 - (1 - k) ** 3;
    out.textContent = fmt(card.value * eased, stat);
    if (sound && k < 1 && now - lastTick > 60) {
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
  flash.classList.remove('low');
  cardB.classList.add('rev');

  countUp(inEl(cardB, '.slot .val'), r.dealer.next, r.dealer.stat, () => {
    if (run !== r) return;
    const higher = r.dealer.nextIsHigher();
    const right = b === 'A' ? higher : b === 'B' ? !higher : false;

    if (right) {
      const roundEnds = r.dealer.left <= 1;
      r.score++;
      cardB.classList.add('ok');
      vs.textContent = '✓';
      vs.classList.add('ok');
      $('#sc').textContent = String(r.score);
      const value = fx.centreOf(inEl(cardB, '.slot .val'));
      fx.sparks(value.x, value.y, '#19c37d');
      if (!reduceMotion) {
        replay($('#sc'), 'pop');
        replay($('#plus'), 'on');
      }
      const milestone = r.score % cfg.setSize === 0;
      if (milestone) celebrate(r.score);
      else audio.chime(r.score);
      const wait = reduceMotion ? 250 : milestone ? 1500 : 650;
      // The revealed card glides into the anchor's place, so the next question reads as one continuous climb.
      if (!reduceMotion && !roundEnds) setTimeout(() => { if (run === r) glide(); }, wait - 420);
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
      }, wait);
    } else {
      r.dead = true;
      cardB.classList.add('bad');
      vs.textContent = '✗';
      vs.classList.add('bad');
      audio.thud();
      const value = fx.centreOf(inEl(cardB, '.slot .val'));
      fx.shatter(value.x, value.y);
      replay(flash, 'bad');
      if (!reduceMotion) replay(inEl(screens.play, '.frame'), 'shake');
      setTimeout(() => { if (run === r) gameOver(); }, 1300);
    }
  });
}

/** Slide the revealed card into the anchor's slot while the old anchor tips away. */
function glide(): void {
  const a = cardA.getBoundingClientRect();
  const b = cardB.getBoundingClientRect();
  cardB.classList.add('glide');
  cardB.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top}px)`;
  replay(cardA, 'leave');
}

/** Every setSize right answers in a row: confetti, a fanfare and a big "10 in a row". */
function celebrate(score: number): void {
  audio.fanfare();
  const el = $('#ms');
  $('#msn').textContent = String(score);
  const c = fx.centreOf(screens.play);
  fx.confetti(c.x, c.y);
  el.hidden = false;
  replay(el, 'on');
  setTimeout(() => { el.hidden = true; el.classList.remove('on'); }, 1500);
}

/* ---------- run over ---------- */

function gameOver(): void {
  const r = run!;
  const { next, stat } = r.dealer;
  board.rememberRun(r.dealer.used, cfg.recentRunsNoRepeat);

  countTo($('#os'), r.score);
  $('#orank').textContent = share.rankOf(r.score, cfg.setSize);
  const said = r.said === 'A' ? 'You said higher.' : r.said === 'B' ? 'You said lower.' : 'Time ran out.';
  $('#omiss').textContent = `${next.name}: ${fmt(next.value, stat)} ${stat.label}. ${said}`;
  $('#prize').hidden = r.score < cfg.prizeLine;
  $('#place').textContent = '';
  result = { g: r.title, s: r.score, d: board.today() };
  showResultLink();

  const tag = $('#tag') as HTMLInputElement;
  naming = board.qualifies(r.title, r.score, r.total);
  $('#ini').hidden = !naming;
  $('#cont').hidden = naming;
  show('over');
  lock(900);
  if (naming) {
    tag.value = '';
    tag.classList.remove('bad');
    $('#taghint').textContent = TAG_HINT;
    // Wait out the lock so a key still held from the last answer doesn't land in the box.
    setTimeout(() => { if (naming) tag.focus(); }, 300);
    armIdle(TAG_IDLE_S);
  } else {
    armIdle(cfg.idleSeconds);
  }
}

let result: share.Result | null = null;

/** The final score rolls up from zero on the run-over screen. */
function countTo(out: HTMLElement, target: number): void {
  if (reduceMotion || target === 0) {
    out.textContent = String(target);
    return;
  }
  const t0 = performance.now() + 120;
  const dur = Math.min(1100, 300 + target * 45);
  out.textContent = '0';
  const step = (now: number) => {
    const k = Math.max(0, Math.min(1, (now - t0) / dur));
    out.textContent = String(Math.round(target * (1 - (1 - k) ** 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** The QR code (booth screen) or share button (phones) for this run's result card. */
function showResultLink(): void {
  if (!result) return;
  const url = share.link(cfg.shareUrl || location.href, result);
  $('#qrcode').replaceChildren(share.qrSvg(url));
  const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;
  $('#qr').hidden = phone || result.s === 0;
  $('#sharebtn').hidden = !phone || result.s === 0;
}

$('#sharebtn').addEventListener('click', (e) => {
  e.stopPropagation();
  if (result) void share.saveImage(result, cfg.setSize, share.link(cfg.shareUrl || location.href, result));
});

/** Tidy a typed tag: no control characters, single spaces, at most TAG_MAX characters. */
function cleanTag(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, TAG_MAX);
}

function saveTag(): void {
  const r = run;
  const input = $('#tag') as HTMLInputElement;
  if (!naming || !r) return;
  const name = cleanTag(input.value);
  if (!name || !isAllowed(name)) {
    $('#taghint').textContent = name ? 'Please pick a different tag' : 'Type a tag first';
    replay(input, 'bad');
    input.select();
    input.focus();
    return;
  }
  naming = false;
  const place = board.add(r.title, { i: name, s: r.score, t: Math.round(r.total) });
  if (result) {
    result.n = name;
    showResultLink();
  }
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
  if (src === 'swipe' && screen !== 'play' && screen !== 'attract') return;
  if (screen === 'attract') {
    // The first press only wakes the booth, so nobody starts a game by accident.
    goTitle();
  } else if (screen === 'title') {
    clearTimeout(attractTimer);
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
  for (let i = 0; i < 140; i++) {
    const star = document.createElement('i');
    star.style.left = `${(Math.random() * 100).toFixed(1)}%`;
    star.style.top = `${(Math.random() * 82).toFixed(1)}%`;
    star.style.opacity = (0.3 + Math.random() * 0.7).toFixed(2);
    if (i % 9 === 0) star.className = 'big tw';
    else if (i % 3 === 0) star.className = 'tw';
    star.style.setProperty('--t', `${(2 + Math.random() * 3).toFixed(1)}s`);
    star.style.setProperty('--d', `${(-Math.random() * 5).toFixed(1)}s`);
    frag.append(star);
  }
  $('#stars').append(frag);
}

/** Two layers of clouds that sink past forever (the far one smaller, softer and slower), for a sense of lift. */
function makeClouds(): void {
  const NS = 'http://www.w3.org/2000/svg';
  const layers: [string, number, [number, number], [number, number], number][] = [
    ['#cloudsFar', 7, [9, 17], [80, 120], 0.55],
    ['#cloudsNear', 6, [16, 32], [42, 70], 0.92],
  ];
  for (const [sel, count, [w0, w1], [d0, d1], opacity] of layers) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 120 60');
      const use = document.createElementNS(NS, 'use');
      use.setAttribute('href', '#cloud');
      use.setAttribute('fill', 'url(#cg)');
      svg.append(use);
      const dur = d0 + Math.random() * (d1 - d0);
      // Spread them across the width, in order, so the sky never bunches up or empties out.
      const x = ((i + Math.random() * 0.8) / count) * 108 - 12;
      svg.style.cssText = `left:${x.toFixed(1)}%;width:${(w0 + Math.random() * (w1 - w0)).toFixed(1)}cqmin;` +
        `opacity:${(opacity * (0.75 + Math.random() * 0.25)).toFixed(2)};--d:${dur.toFixed(0)}s;` +
        `--dl:${(-((i / count) + Math.random() * 0.12) * dur).toFixed(1)}s;--sx:${(Math.random() * 8 - 2).toFixed(1)}cqw;` +
        `--rest:${(Math.random() * 90).toFixed(0)}cqh` + (Math.random() < 0.4 ? ';scale:-1 1' : '');
      frag.append(svg);
    }
    $(sel).append(frag);
  }
}

/** One span per letter, so the logo can rise in letter by letter. */
function splitLogo(): void {
  const logo = $('.logo');
  const text = logo.textContent ?? '';
  logo.setAttribute('aria-label', text);
  logo.replaceChildren(...[...text].map((ch, i) => {
    const s = document.createElement('span');
    s.textContent = ch;
    s.style.setProperty('--i', String(i));
    s.setAttribute('aria-hidden', 'true');
    return s;
  }));
}

/** Someone scanned a result QR: show their card, with Save image and Play buttons. */
function showShared(r: share.Result): void {
  $('#rg').textContent = share.TITLE_LABEL(r.g);
  $('#rn').textContent = r.n || 'A sky climber';
  $('#rs').textContent = String(r.s);
  $('#rrank').textContent = share.rankOf(r.s, cfg.setSize);
  $('#rd').textContent = r.d;
  setSky(Math.min(Math.floor(r.s / cfg.setSize), 4));
  const here = new URL(location.href);
  here.search = '';
  ($('#rplay') as HTMLAnchorElement).href = here.toString();
  $('#rsave').addEventListener('click', () => void share.saveImage(r, cfg.setSize, location.href));
  show('share');
}

async function boot(): Promise<void> {
  makeStars();
  makeClouds();
  splitLogo();
  if (!reduceMotion) replay(screens.title, 'enter');
  window.setTimeout(() => screens.title.classList.remove('enter'), ENTER_MS);
  try {
    [deck, cfg] = await Promise.all([getJSON<Deck>('data/cards.json'), getJSON<Config>('config.json')]);
  } catch (err) {
    $('#foot').textContent = 'Could not load the questions. Check data/cards.json and config.json.';
    console.error(err);
    return;
  }
  $('#foot').textContent = deck.meta.source === 'sample' ? 'Sample data: invented players and numbers, not real stats' : '';
  const shared = share.fromLocation();
  if (shared) {
    showShared(shared);
    return; // a phone viewing a result card: no booth input handling
  }
  // Touch screens have no left/right buttons, so say "tap" instead.
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) {
    document.querySelectorAll('.hint').forEach((el) => { el.textContent = 'Tap to play'; });
    $('#cont').textContent = 'Tap to continue';
  } else {
    attractOn = true;
  }
  renderTitle();
  armAttract();
  listen(onButton, onOperator);
  if (import.meta.env.PROD) void keepOffline();
}

/**
 * Install the offline worker (public/sw.js) and cache every file this page has loaded, so the booth
 * survives losing Wi-Fi, even across a reload. Best effort: the game plays the same without it.
 */
async function keepOffline(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return;
  try {
    await navigator.serviceWorker.register('sw.js');
    // The number font is first used mid-game; load it now so it's in the cache too.
    await document.fonts.load('800 1em "JetBrains Mono"').catch(() => undefined);
    const own = (u: string) => new URL(u).origin === location.origin;
    const urls = new Set([new URL('./', document.baseURI).href, ...performance.getEntriesByType('resource').map((e) => e.name).filter(own)]);
    const cache = await caches.open('updraft-v1');
    await Promise.all([...urls].map((u) => cache.add(u).catch(() => undefined)));
  } catch {
    /* no offline copy this time; it plays online as usual */
  }
}

void boot();

// Dev-only hook for the automated browser test (tools/e2e.mjs). Stripped from production builds.
if (import.meta.env.DEV) {
  Object.assign(window, {
    __updraft: { state: () => ({ screen, score: run?.score, busy: run?.busy, stat: run?.dealer.stat.id, round: run?.dealer.round, left: run?.dealer.left, naming, higher: run?.dealer.nextIsHigher(), sky: sky.dataset.s }) },
  });
}
