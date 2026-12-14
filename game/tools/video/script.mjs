/**
 * The demo video's narration. One entry per subtitle cue, in the order they are spoken.
 * record.mjs shows each line while the matching footage plays, and holds the footage long enough
 * for the line to be read aloud at a relaxed pace (WPS words per second, plus a breath).
 *
 * Edit a line here, run `npm run video`, and the cuts and subtitles follow.
 */
export const WPS = 2.55; // ~150 words per minute: clear, energetic, not rushed
export const BREATH = 0.35; // seconds of silence after each line

export const LINES = {
  hook: 'Esports booths need a game you get in three seconds and can finish in thirty.',
  name: 'This is Updraft: higher or lower on real pro stats, with just two buttons.',

  pick: 'Left button for VALORANT, right for League. Every card is a real 2026 tier-one pro.',
  play: "Here's a player and their real number. Is the next one higher, or lower?",
  c9: 'Cloud9 players glow, so the home team always stands out.',
  clock: 'Every question is on a clock. Every right answer lifts you into the sky.',
  round: 'Every few answers the stat changes: kills per map, headshot percentage, kills at Champions.',
  streak: 'Every five in a row it gets harder: closer numbers, a shorter clock, and a higher sky.',
  miss: 'One miss, or running out of time, ends the run.',
  tag: "Made today's top ten? Type your gamer tag for the board.",
  qr: 'Then scan the QR code to take your result card home.',

  noapp: 'Save it or share it. No app, no account, no server.',
  phone: 'It plays on phones too. Tap, or swipe up and down.',

  data: 'Every name and number is real: tier-one stats from Leaguepedia and vlr.gg, loaded into SQLite by a Python pipeline.',
  bake: "It bakes over five thousand cards ahead of time, so the booth never calls an API, and bad Wi-Fi can't break it.",
  dealer: 'The dealer flips a coin for the direction, and measures difficulty by ranking, not raw ratios.',
  fair: 'So answers never just alternate, and close calls feel fair in every stat.',
  built: 'We built it all in JetBrains Rider: the TypeScript game, the Python pipeline, and the database.',
  tests: 'Nineteen tests guard the dealer, and a headless browser plays full runs by keyboard, mouse and touch.',

  outro: 'Two buttons. Real stats. One more go.',
  play_now: "That's Updraft. Play it now at updraft-navy dot vercel dot app.",
};

/** Seconds a line needs on screen. */
export const needs = (id) => LINES[id].split(/\s+/).length / WPS + BREATH;
