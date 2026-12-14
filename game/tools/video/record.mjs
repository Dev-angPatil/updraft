#!/usr/bin/env node
/**
 * Records the demo video's footage: real gameplay in Chromium at 1920x1080 plus the game's own Web Audio.
 *
 *   npm run dev                       # in another terminal (the state hook only exists in dev builds)
 *   node tools/video/record.mjs [take ...]   # all takes by default
 *   python3 tools/video/edit.py        # cut the trailer, subtitles and final mp4s
 *
 * Each take is saved in tools/video/out/takes/<name>/: JPEG frames with their times, audio.wav (the
 * browser's sound, captured from a private PulseAudio/PipeWire null sink so nothing else on the machine
 * leaks in), and take.json with the events seen (milestones, round changes...) and the narration cues.
 *
 * Narration: cue(id) puts a line from script.mjs on the timeline. Lines queue, never overlap, and the
 * take is held until the last one has been read, so footage always fits the script.
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { needs, LINES } from './script.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out', 'takes');
const BASE = process.env.URL || 'http://localhost:5173/';
const W = 1920, H = 1080;
const SINK = 'updraft_rec';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.timeOrigin + performance.now();
const jitter = (lo, hi) => lo + Math.random() * (hi - lo);

// ---------- audio: a private null sink for Chromium ----------
let sinkModule = null;
try {
  sinkModule = execFileSync('pactl', ['load-module', 'module-null-sink', `sink_name=${SINK}`,
    'rate=48000', 'channels=2', `sink_properties=device.description=UpdraftRecorder`]).toString().trim();
} catch (e) { console.warn('No PulseAudio null sink, recording without game audio:', e.message); }
// The sink only runs while something plays into it. Chromium closes its stream when the page goes quiet,
// and the recording would then skip those seconds and drift. A stream of digital silence keeps the clock going.
const keepAlive = sinkModule && spawn('pacat', ['--playback', `--device=${SINK}`, '--raw', '--format=s16le', '--rate=48000', '--channels=2', '/dev/zero'], { stdio: 'ignore' });

// ---------- Chromium over the DevTools protocol ----------
const port = 9300 + Math.floor(Math.random() * 500);
const profile = join(HERE, 'out', '.profile');
rmSync(profile, { recursive: true, force: true });
const chrome = spawn(process.env.CHROME || 'chromium', [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-sandbox', '--hide-scrollbars',
  '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  '--force-device-scale-factor=1', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  'about:blank',
], { stdio: 'ignore', env: { ...process.env, PULSE_SINK: SINK } });

let targets = [];
for (let i = 0; i < 80 && !targets.length; i++) {
  try { targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((t) => t.type === 'page'); } catch { /* starting */ }
  if (!targets.length) await sleep(200);
}
const ws = new WebSocket(targets[0].webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let seq = 0;
const pending = new Map();
let onFrame = null;
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Page.screencastFrame') {
    const t = now();
    send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
    onFrame?.(m.params.data, t);
  }
  if (m.method === 'Runtime.exceptionThrown') console.warn('page exception:', m.params.exceptionDetails.exception?.description);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

async function go(url, ready = 'document.readyState === "complete"') {
  await send('Page.navigate', { url });
  for (let i = 0; i < 100; i++) { if (await evaluate(`!!(${ready})`).catch(() => false)) break; await sleep(100); }
  await sleep(600);
}

// ---------- input ----------
const CODES = { ArrowLeft: 37, ArrowRight: 39, Enter: 13 };
async function key(k) {
  for (const type of ['keyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: CODES[k], ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
    await sleep(70);
  }
}
async function click(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (const type of ['mousePressed', 'mouseReleased']) { await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await sleep(60); }
}
async function typeHuman(text) {
  for (const ch of text) { await send('Input.insertText', { text: ch }); await sleep(jitter(70, 160)); }
}

// ---------- takes ----------
/** Game state from the dev hook, from the page or from the phone iframe. */
const state = (frame = '') => evaluate(`${frame ? `document.getElementById('${frame}').contentWindow` : 'window'}.__updraft?.state()`);
async function waitFor(pred, ms = 9000, frame = '') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const s = await state(frame); if (s && pred(s)) return s; await sleep(30); }
  throw new Error(`timed out; last state ${JSON.stringify(await state(frame))}`);
}

async function take(name, fn) {
  const dir = join(OUT, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'f'), { recursive: true });
  const frames = [];
  const events = [];
  const cues = [];
  let queueEnd = 0;
  const rec = sinkModule && spawn('parec', [`--device=${SINK}.monitor`, '--latency-msec=40', '--process-time-msec=20', '--rate=48000', '--channels=2', '--format=s16le', '--file-format=wav', join(dir, 'audio.wav')]);
  await sleep(250);
  const t0 = now();
  onFrame = (b64, t) => { const n = frames.length; writeFileSync(join(dir, 'f', `${String(n).padStart(5, '0')}.jpg`), Buffer.from(b64, 'base64')); frames.push(+((t - t0) / 1000).toFixed(4)); };
  await send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  const at = () => (now() - t0) / 1000;
  /** A 0.1 s sync beep: edit.py finds these in audio.wav to line sound up with the frames, then cuts them out. */
  const beep = async () => {
    await evaluate(`(() => { const c = window.__beepCtx ??= new AudioContext(); const o = c.createOscillator(), g = c.createGain();
      g.gain.value = 0.25; o.frequency.value = 1000; o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.1); })()`);
    return +at().toFixed(3);
  };
  await sleep(150);
  const syncStart = await beep();
  await sleep(450);
  const contentStart = +at().toFixed(3);
  const ctx = {
    at,
    mark: (ev, extra = {}) => { events.push({ ev, t: +at().toFixed(3), ...extra }); },
    /** Queue a narration line; resolves when it has been read. */
    cue(id, lead = 0) {
      if (!LINES[id]) throw new Error(`no line ${id}`);
      const start = Math.max(at() + lead, queueEnd);
      queueEnd = start + needs(id);
      cues.push({ id, start: +start.toFixed(3), end: +queueEnd.toFixed(3) });
      return sleep((queueEnd - at()) * 1000);
    },
    /** Seconds of narration still queued. */
    backlog: () => Math.max(0, queueEnd - at()),
    settle: async (extra = 0) => { await sleep(Math.max(0, queueEnd - at() + extra) * 1000); },
  };
  let syncEnd = null, contentEnd = null;
  try {
    await fn(ctx);
    contentEnd = +at().toFixed(3);
    await sleep(350);
    syncEnd = await beep();
    await sleep(400);
  } finally {
    await send('Page.stopScreencast');
    onFrame = null;
    const dur = at();
    await sleep(1500); // let parec drain its buffer before stopping it
    rec?.kill('SIGINT');
    await sleep(400);
    writeFileSync(join(dir, 'take.json'), JSON.stringify({ name, duration: +dur.toFixed(3), contentStart, contentEnd, syncStart, syncEnd, frames, events, cues }, null, 1));
    console.log(`${name}: ${dur.toFixed(1)}s, ${frames.length} frames (${(frames.length / dur).toFixed(1)} fps), ${events.length} events, cues ${cues.map((c) => c.id).join(' ')}`);
  }
}

const slides = (s, bg = '') => `${BASE}tools/video/slides.html?s=${s}${bg ? `&bg=${bg}` : ''}`;
const step = (n) => evaluate(`window.step(${n})`);

/** Seed today's board so the title screen looks like a booth mid-event (tags only, no player stats). */
async function seedBoard() {
  await evaluate(`(() => {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    const day = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    localStorage.clear();
    localStorage.setItem('updraft.board.v1', JSON.stringify({ [day]: {
      VAL: [{ i: 'skyline', s: 9, t: 31000 }, { i: 'tenz_fan_04', s: 7, t: 26000 }, { i: 'Mochi', s: 6, t: 24000 }, { i: 'orbit walker', s: 4, t: 15000 }],
      LOL: [{ i: 'Blue Buff Bandit', s: 8, t: 30000 }, { i: 'zed main', s: 5, t: 19000 }, { i: 'nova', s: 3, t: 12000 }],
    } }));
  })()`);
}

/** Answers questions correctly until `score`, calling hooks on the way. Returns the last state. */
async function playTo(ctx, score, { delay = [1500, 2300], frame = '', answer, onQuestion, maxThink = 0 } = {}) {
  const seen = { round: 0, c9: false, sky: '0' };
  let s;
  for (;;) {
    s = await waitFor((s) => s.screen === 'play' && !s.busy, 12000, frame);
    if (s.round !== seen.round) { if (seen.round) ctx.mark('round', { round: s.round, stat: s.stat }); seen.round = s.round; }
    if (s.sky !== seen.sky) { ctx.mark('sky', { sky: s.sky, score: s.score }); seen.sky = s.sky; }
    const c9 = await evaluate(`!!document.querySelector('#cardA.c9, #cardB.c9')`);
    if (c9 && !seen.c9 && !frame) { seen.c9 = true; ctx.mark('c9', { score: s.score }); }
    if (s.score >= score) return s;
    await onQuestion?.(s, seen, c9);
    // Think time: human-ish, stretched (but always inside the clock) while narration is behind.
    await sleep(Math.max(jitter(...delay), Math.min(ctx.backlog() - 0.5, maxThink) * 1000));
    s = await state(frame);
    ctx.mark('answer', { score: s.score, higher: s.higher });
    await answer(s.higher);
    const next = await waitFor((t) => t.score > s.score || t.screen !== 'play', 4000, frame);
    if (next.score % 5 === 0) ctx.mark('milestone', { score: next.score });
  }
}

const TAG = 'SkyAce';
const all = {
  /** Fast perfect VALORANT run up to orbit: the cold open's shots come from here. */
  async broll() {
    await go(BASE, 'window.__updraft');
    await seedBoard();
    await go(BASE, 'window.__updraft');
    await take('broll', async (ctx) => {
      await sleep(1200);
      ctx.mark('title');
      await key('ArrowLeft');
      await playTo(ctx, 21, { delay: [650, 900], answer: (hi) => key(hi ? 'ArrowLeft' : 'ArrowRight') });
      await sleep(1500);
    });
  },

  async lolroll() {
    await go(BASE, 'window.__updraft');
    await take('lolroll', async (ctx) => {
      await sleep(700);
      await key('ArrowRight');
      await playTo(ctx, 6, { delay: [700, 1000], answer: (hi) => key(hi ? 'ArrowLeft' : 'ArrowRight') });
      await sleep(800);
    });
  },

  /** The brand card right after the cold open. */
  async intro() {
    await go(slides('intro'), 'window.ready');
    await take('intro', async (ctx) => {
      await sleep(300);
      await step(0);
      await ctx.cue('hook', 0.5);
      await step(1);
      const p = ctx.cue('name');
      await sleep(1600);
      await step(2);
      await p;
      await sleep(300);
    });
  },

  /** Title screen, then a narrated VALORANT run: rounds, a Cloud9 card, a milestone, a miss, a gamer tag, the QR. */
  async run() {
    for (let attempt = 1; attempt <= 6; attempt++) {
      if (await this.runOnce()) return;
      console.log(`run: attempt ${attempt} had no Cloud9 card, recording again`);
    }
  },

  async runOnce() {
    let gotC9 = false;
    await go(BASE, 'window.__updraft');
    await seedBoard();
    await go(BASE, 'window.__updraft');
    await take('run', async (ctx) => {
      await sleep(500);
      ctx.cue('pick');
      await sleep((ctx.backlog() - 1.2) * 1000);
      await key('ArrowLeft');
      await waitFor((s) => s.screen === 'play');
      await sleep(500);
      let said = { play: false };
      const s = await playTo(ctx, 10, {
        answer: (hi) => key(hi ? 'ArrowLeft' : 'ArrowRight'),
        maxThink: 4.2,
        onQuestion: async (st, seen, c9) => {
          if (!said.play) { said.play = true; ctx.cue('play'); return; }
          if (c9 && !said.c9 && ctx.backlog() < 2) { said.c9 = true; ctx.cue('c9'); }
          if (st.score >= 1 && !said.clock) { said.clock = true; ctx.cue('clock'); }
          if (st.round === 2 && !said.round) { said.round = true; ctx.cue('round', -1.5); }
          if (st.score === 5 && !said.streak) { said.streak = true; ctx.cue('streak', -0.8); }
        },
      });
      gotC9 = !!said.c9;
      if (!gotC9) return; // not worth finishing: run() records again
      await ctx.settle(0.3);
      // A deliberate miss.
      ctx.mark('miss');
      await key(s.higher ? 'ArrowRight' : 'ArrowLeft');
      const missCue = ctx.cue('miss', 0.2);
      await waitFor((t) => t.screen === 'over');
      await missCue;
      await sleep(400);
      const tagCue = ctx.cue('tag');
      await sleep(1600);
      await typeHuman(TAG);
      await sleep(400);
      await key('Enter');
      await waitFor((t) => !t.naming);
      ctx.mark('qr');
      await tagCue;
      await ctx.cue('qr', 0.3);
      await sleep(300);
    });
    return gotC9;
  },

  /** Phone: the scanned result card, then a few taps of League of Legends. */
  async phone() {
    const code = Buffer.from(JSON.stringify({ g: 'VAL', s: 10, n: TAG, d: new Date().toISOString().slice(0, 10) })).toString('base64url');
    await go(slides('phone'), 'window.ready');
    await evaluate(`new Promise((r) => { const f = document.getElementById('ph'); f.onload = r; f.src = '/?r=${code}'; })`);
    await sleep(1500);
    await take('phone', async (ctx) => {
      await sleep(300);
      await step(0);
      await sleep(900);
      await step(1);
      await ctx.cue('noapp');
      await sleep(400);
      await step(2);
      await evaluate(`new Promise((r) => { const f = document.getElementById('ph'); f.onload = r; f.src = '/'; })`);
      await sleep(1400);
      const tapIn = async (sel) => {
        const p = await evaluate(`(() => { const f = document.getElementById('ph'), fr = f.getBoundingClientRect();
          for (const el of f.contentDocument.querySelectorAll(${JSON.stringify(sel)})) { const r = el.getBoundingClientRect();
            if (r.width && el.offsetParent !== null) return { x: fr.x + r.x + r.width / 2, y: fr.y + r.y + r.height / 2 }; } return null; })()`);
        if (p) await click(p.x, p.y);
      };
      const phoneLine = ctx.cue('phone', 0.2);
      await tapIn('.pick[data-btn="B"]');
      await playTo(ctx, 4, { frame: 'ph', delay: [900, 1300], answer: (hi) => tapIn(`#play .btn[data-btn="${hi ? 'A' : 'B'}"]`) });
      await phoneLine;
      await sleep(500);
    });
  },

  async data() {
    await go(slides('data'), 'window.ready');
    await take('data', async (ctx) => {
      await step(0);
      const a = ctx.cue('data', 0.4);
      await sleep(2600); await step(1);
      await a;
      const b = ctx.cue('bake');
      await sleep(900); await step(2);
      await sleep(2600); await step(3);
      await b;
    });
  },

  async dealer() {
    await go(slides('dealer', 'dusk'), 'window.ready');
    await take('dealer', async (ctx) => {
      await step(0);
      const a = ctx.cue('dealer', 0.4);
      await sleep(3200); await step(1);
      await a;
      const b = ctx.cue('fair');
      await sleep(1800); await step(2);
      await b;
    });
  },

  async built() {
    await go(slides('built', 'night'), 'window.ready');
    await take('built', async (ctx) => {
      await step(0);
      await ctx.cue('built', 0.4);
      await step(1);
      await ctx.cue('tests', 0.2);
    });
  },

  async outro() {
    await go(slides('outro'), 'window.ready');
    await take('outro', async (ctx) => {
      await step(0);
      await ctx.cue('outro', 0.4);
      await step(1);
      await ctx.cue('play_now', 0.2);
      await sleep(1500);
    });
  },
};

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(all).filter((k) => k !== 'runOnce');
let failed = false;
try {
  for (const name of wanted) {
    if (!all[name]) throw new Error(`unknown take ${name}; takes are ${Object.keys(all).join(', ')}`);
    await all[name].call(all);
  }
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  ws.close();
  chrome.kill();
  keepAlive?.kill();
  if (sinkModule) try { execFileSync('pactl', ['unload-module', sinkModule]); } catch { /* already gone */ }
}
process.exit(failed ? 1 : 0);
