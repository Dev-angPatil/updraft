/**
 * Particle effects on one full-screen canvas: confetti with gravity and flutter, sparks, and soft rings.
 * Runs only while something is alive, so an idle booth spends no frames here.
 */

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** gravity, px/s² */
  g: number;
  /** air drag per second (0 = none, 1 = stops at once) */
  drag: number;
  life: number;
  age: number;
  size: number;
  color: string;
  kind: 'confetti' | 'spark' | 'ring' | 'dot';
  rot: number;
  spin: number;
  /** flutter phase, for confetti */
  ph: number;
}

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let bits: Bit[] = [];
let frame = 0;
let last = 0;
let dpr = 1;
const off = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const COLOURS = ['#1ea7ff', '#ffe2b8', '#19c37d', '#ffffff', '#f39a4f', '#c4e9ff', '#ffd166'];

function ensure(): CanvasRenderingContext2D | null {
  if (ctx) return ctx;
  canvas = document.createElement('canvas');
  canvas.id = 'fx';
  canvas.setAttribute('aria-hidden', 'true');
  document.getElementById('app')!.append(canvas);
  ctx = canvas.getContext('2d');
  resize();
  addEventListener('resize', resize);
  return ctx;
}

function resize(): void {
  if (!canvas) return;
  dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
}

/** Unit for sizes and speeds: scales with the screen so a TV and a phone look alike. */
const unit = () => Math.min(innerWidth, innerHeight * 1.78) / 100;

function add(b: Partial<Bit> & Pick<Bit, 'x' | 'y' | 'kind'>): void {
  bits.push({ vx: 0, vy: 0, g: 0, drag: 0, life: 1, age: 0, size: 1, color: '#fff', rot: 0, spin: 0, ph: Math.random() * 6.3, ...b });
}

function run(): void {
  if (!frame) {
    last = performance.now();
    frame = requestAnimationFrame(loop);
  }
}

function loop(now: number): void {
  const c = ctx!;
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, innerWidth, innerHeight);
  bits = bits.filter((b) => (b.age += dt) < b.life);
  for (const b of bits) {
    const k = b.age / b.life;
    const damp = Math.pow(1 - b.drag, dt);
    b.vx *= damp;
    b.vy = b.vy * damp + b.g * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += b.spin * dt;
    const fade = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    c.globalAlpha = fade;
    if (b.kind === 'confetti') {
      // A paper strip: it turns in 3D, so its width swings with the flutter.
      const flip = Math.cos(b.ph + b.age * 9);
      c.save();
      c.translate(b.x + Math.sin(b.ph + b.age * 4) * b.size * 0.6, b.y);
      c.rotate(b.rot);
      c.scale(flip, 1);
      c.fillStyle = b.color;
      c.fillRect(-b.size / 2, -b.size * 0.8, b.size, b.size * 1.6);
      c.restore();
    } else if (b.kind === 'spark') {
      const len = Math.hypot(b.vx, b.vy) * 0.045;
      const a = Math.atan2(b.vy, b.vx);
      c.strokeStyle = b.color;
      c.lineWidth = b.size * (1 - k * 0.6);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(b.x, b.y);
      c.lineTo(b.x - Math.cos(a) * len, b.y - Math.sin(a) * len);
      c.stroke();
    } else if (b.kind === 'ring') {
      const ease = 1 - (1 - k) ** 3;
      c.globalAlpha = (1 - k) * 0.9;
      c.strokeStyle = b.color;
      c.lineWidth = b.size * (1 - k) + 1;
      c.beginPath();
      c.arc(b.x, b.y, b.vx * ease, 0, Math.PI * 2);
      c.stroke();
    } else {
      c.fillStyle = b.color;
      c.beginPath();
      c.arc(b.x, b.y, b.size * (1 - k * 0.5), 0, Math.PI * 2);
      c.fill();
    }
  }
  c.globalAlpha = 1;
  frame = bits.length ? requestAnimationFrame(loop) : 0;
  if (!frame) c.clearRect(0, 0, innerWidth, innerHeight);
}

/** Centre of an element, in viewport pixels. */
export function centreOf(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** A shower of paper confetti from a point: the streak milestones. */
export function confetti(x: number, y: number, count = 110): void {
  if (off || !ensure()) return;
  const u = unit();
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
    const v = u * (28 + Math.random() * 52);
    add({
      kind: 'confetti', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - u * 10,
      g: u * 55, drag: 0.82, life: 2.2 + Math.random() * 1.2, size: u * (0.55 + Math.random() * 0.5),
      color: COLOURS[i % COLOURS.length], rot: Math.random() * 6.3, spin: (Math.random() - 0.5) * 14,
    });
  }
  ring(x, y, '#ffffff', 34);
  run();
}

/** A quick radial burst of light streaks: a right answer landing. */
export function sparks(x: number, y: number, color = '#19c37d', count = 22): void {
  if (off || !ensure()) return;
  const u = unit();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
    const v = u * (24 + Math.random() * 30);
    add({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: u * 20, drag: 0.97, life: 0.45 + Math.random() * 0.3, size: u * 0.32, color: i % 3 ? color : '#ffffff' });
  }
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = u * (8 + Math.random() * 18);
    add({ kind: 'dot', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - u * 6, g: u * 30, drag: 0.9, life: 0.7 + Math.random() * 0.4, size: u * (0.18 + Math.random() * 0.22), color });
  }
  ring(x, y, color, 14);
  run();
}

/** Heavy shards falling away: a miss. */
export function shatter(x: number, y: number, color = '#ff4757'): void {
  if (off || !ensure()) return;
  const u = unit();
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = u * (10 + Math.random() * 26);
    add({
      kind: 'confetti', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - u * 8, g: u * 90, drag: 0.6,
      life: 0.9 + Math.random() * 0.4, size: u * (0.35 + Math.random() * 0.45), color: i % 4 ? color : '#0b1b2e',
      rot: Math.random() * 6.3, spin: (Math.random() - 0.5) * 18,
    });
  }
  ring(x, y, color, 18);
  run();
}

/** An expanding ring of light. radius in screen units (1 = 1% of the 16:9 frame width). */
export function ring(x: number, y: number, color: string, radius: number): void {
  if (off || !ensure()) return;
  add({ kind: 'ring', x, y, vx: unit() * radius, life: 0.7, size: unit() * 0.9, color });
  run();
}
