#!/usr/bin/env node
/**
 * End-to-end check in a real headless Chromium, driven over the DevTools protocol (no extra packages).
 * Plays a full run the way a booth player would: pick a game, answer, lose, type a gamer tag, see the board,
 * then lets the clock run out on a second run. Saves screenshots and prints what it saw.
 *
 *   npm run dev            # in another terminal (the test hook only exists in dev builds)
 *   node tools/e2e.mjs [outDir] [WIDTHxHEIGHT] [perfectAnswers]
 *
 * CHROME=/path/to/chrome and URL=http://... override the defaults.
 * INPUT=mouse or INPUT=touch plays by clicking / tapping the on-screen buttons instead of pressing keys.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const URL_ = process.env.URL || 'http://localhost:5173/';
const OUT = process.argv[2] || 'e2e-shots';
const [W, H] = (process.argv[3] || '1600x900').split('x').map(Number);
const PERFECT = Number(process.argv[4] || 12);
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(process.env.CHROME || 'chromium', [
  '--headless=new', `--remote-debugging-port=${port}`, '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${OUT}/.profile`, 'about:blank',
], { stdio: 'ignore' });

let targets = [];
for (let i = 0; i < 60 && !targets.length; i++) {
  try { targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((t) => t.type === 'page'); } catch { /* not up yet */ }
  if (!targets.length) await sleep(200);
}
const ws = new WebSocket(targets[0].webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });

let seq = 0;
const pending = new Map();
const problems = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') problems.push(`exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
    problems.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, 'base64'));
};
const CODES = { ArrowLeft: 37, ArrowRight: 39, Enter: 13 };
const INPUT = process.env.INPUT || 'key';
/** Centre of the first visible element matching a selector. */
const centre = (sel) => evaluate(`(() => { for (const el of document.querySelectorAll(${JSON.stringify(sel)})) {
  const r = el.getBoundingClientRect(); if (r.width && r.height && el.offsetParent !== null) return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
  return null; })()`);
async function tap(sel) {
  const p = await centre(sel);
  if (!p) throw new Error(`nothing visible to ${INPUT} at ${sel}`);
  if (INPUT === 'touch') {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
  }
}
const keyPress = async (key) => {
  for (const type of ['keyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: CODES[key], ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  }
};
/** Left (A) or right (B) button: a key press, or a click / tap on whatever shows that button. */
const press = async (key) => {
  if (INPUT === 'key' || key === 'Enter') {
    if (INPUT !== 'key' && key === 'Enter') return tap('#ini .save');
    return keyPress(key);
  }
  const btn = key === 'ArrowLeft' ? 'A' : 'B';
  const s = await state();
  if (s?.screen === 'title') return tap(`.pick[data-btn="${btn}"]`);
  if (s?.screen === 'play') return tap(`#play .btn[data-btn="${btn}"]`);
  return tap('#cont');
};
const state = () => evaluate('window.__updraft?.state()');
async function waitFor(pred, ms = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await state();
    if (s && pred(s)) return s;
    await sleep(40);
  }
  throw new Error(`timed out; last state ${JSON.stringify(await state())}`);
}

const seen = { rounds: [], skies: [] };
const TAG = 'xX Sky Ace Xx';
try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < H });
  if (INPUT === 'touch') await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate', { url: URL_ });
  await sleep(1500);
  await evaluate('localStorage.clear()');
  await send('Page.reload');
  await sleep(1800);
  await shot('1-title');

  // Left button = VALORANT
  await press('ArrowLeft');
  let s = await waitFor((s) => s.screen === 'play');
  await sleep(450);
  await shot('2-play');

  for (let n = 0; n < PERFECT; n++) {
    s = await waitFor((s) => s.screen === 'play' && s.score === n && !s.busy);
    const last = seen.rounds.at(-1);
    if (!last || last.round !== s.round) { seen.rounds.push({ round: s.round, stat: s.stat, answers: 0 }); seen.skies.push(s.sky); }
    seen.rounds.at(-1).answers++;
    await sleep(120);
    await press(s.higher ? 'ArrowLeft' : 'ArrowRight');
    if (n === 0) { await sleep(450); await shot('3-reveal-right'); }
    if (n === 4) { await waitFor((t) => t.score === 5); await sleep(350); await shot('3c-milestone'); }
    if (!seen.roundShot && s.left === 1) {
      seen.roundShot = true;
      await waitFor((t) => t.round === s.round + 1); // the round card has started
      await sleep(800);
      await shot('3b-round-change');
    }
  }
  s = await waitFor((s) => s.score === PERFECT && !s.busy, 8000);
  await sleep(700);
  await shot('4-play-later');

  // Deliberately wrong
  await press(s.higher ? 'ArrowRight' : 'ArrowLeft');
  await sleep(500);
  await shot('5-wrong');
  s = await waitFor((s) => s.screen === 'over');
  await sleep(1000);
  await shot('6-over-tag');

  // An offensive tag is refused and the box stays open.
  if (INPUT !== 'key') await tap('#tag');
  await send('Input.insertText', { text: 'sh1t' });
  await press('Enter');
  await sleep(300);
  seen.badTagRefused = (await state()).naming === true;
  await evaluate('document.getElementById("tag").value = ""');

  // Type a full gamer tag (letters a/s/d/w must not count as buttons) and press Enter.
  await send('Input.insertText', { text: TAG });
  await sleep(150);
  await press('Enter');
  await waitFor((s) => !s.naming);
  await sleep(700);
  await shot('7-saved');
  await press('ArrowRight');
  s = await waitFor((s) => s.screen === 'title');
  await sleep(700);
  await shot('8-title-with-board');

  // Right button = League of Legends; let the clock run out.
  await press('ArrowRight');
  s = await waitFor((s) => s.screen === 'play');
  seen.lolFirstLevel = s.stat;
  await waitFor((s) => s.screen === 'over', 14000);
  await sleep(1000);
  await shot('9-timeout');
  seen.board = JSON.parse(await evaluate('localStorage.getItem("updraft.board.v1")'));
  seen.qrShown = await evaluate('!document.getElementById("qr").hidden || !document.getElementById("sharebtn").hidden');

  // A scanned result card.
  const code = Buffer.from(JSON.stringify({ g: 'VAL', s: 14, n: TAG, d: '2026-12-13' })).toString('base64url');
  await send('Page.navigate', { url: `${URL_}?r=${code}` });
  await sleep(1500);
  seen.sharedScreen = (await state())?.screen;
  await shot('10-result-card');
} catch (err) {
  problems.push(String(err));
  await shot('error').catch(() => {});
} finally {
  console.log(JSON.stringify({ viewport: `${W}x${H}`, ...seen, problems }, null, 1));
  ws.close();
  chrome.kill();
}
process.exit(problems.length ? 1 : 0);
