import qrcode from 'qrcode-generator';
import { TITLE_NAME, type Title } from './types';

/**
 * Result cards. A finished run becomes a short link (…/?r=…) holding the game, score, gamer tag
 * and date. At the booth it shows as a QR code: players scan it and keep the card on their phone,
 * where they can save it as an image or share it. Nothing is stored on a server.
 */
export interface Result {
  g: Title;
  s: number;
  n?: string;
  d: string;
}

export const TITLE_LABEL = (g: Title) => TITLE_NAME[g];

export const RANKS = ['Ground crew', 'Cloud chaser', 'Sky scout', 'Night pilot', 'Orbit analyst'];
export const rankOf = (score: number, setSize: number) => RANKS[Math.min(Math.floor(score / setSize), RANKS.length - 1)];

const b64url = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function unb64url(code: string): string {
  const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function link(base: string, r: Result): string {
  const url = new URL(base, location.href);
  url.search = `?r=${b64url(JSON.stringify(r))}`;
  url.hash = '';
  return url.toString();
}

/** The result in this page's address, or null. Anything malformed is ignored. */
export function fromLocation(): Result | null {
  const code = new URLSearchParams(location.search).get('r');
  if (!code || code.length > 400) return null;
  try {
    const r = JSON.parse(unb64url(code)) as Result;
    const ok = (r.g === 'VAL' || r.g === 'LOL') && Number.isInteger(r.s) && r.s >= 0 && r.s < 1000
      && typeof r.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.d)
      && (r.n === undefined || (typeof r.n === 'string' && r.n.length <= 16));
    return ok ? r : null;
  } catch {
    return null;
  }
}

/** QR code as an SVG element (dark modules on a white quiet zone). */
export function qrSvg(text: string): SVGSVGElement {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const pad = 2;
  const size = n + pad * 2;
  let path = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + pad} ${y + pad}h1v1h-1z`;
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR code for your result card');
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', String(size));
  bg.setAttribute('height', String(size));
  bg.setAttribute('fill', '#fff');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', path);
  p.setAttribute('fill', '#0b1b2e');
  svg.append(bg, p);
  return svg;
}

const SKIES: [string, string][] = [['#3fa9f5', '#c4e9ff'], ['#f39a4f', '#ffe2b8'], ['#2e3a8c', '#f4845f'], ['#0a1433', '#1f3a7a'], ['#03040b', '#121a3a']];

/** Draw the result card as a 1080×1350 PNG (a portrait social post). */
export async function image(r: Result, setSize: number): Promise<Blob> {
  await document.fonts.ready;
  const W = 1080;
  const H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d')!;
  const tier = Math.min(Math.floor(r.s / setSize), SKIES.length - 1);
  const sky = x.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, SKIES[tier][0]);
  sky.addColorStop(1, SKIES[tier][1]);
  x.fillStyle = sky;
  x.fillRect(0, 0, W, H);

  // A few soft clouds.
  x.fillStyle = tier >= 3 ? 'rgb(255 255 255 / .07)' : 'rgb(255 255 255 / .3)';
  for (const [cx, cy, s] of [[40, 300, .8], [880, 300, .7], [700, 1250, 1], [60, 1180, .7]]) {
    x.beginPath();
    x.arc(cx, cy, 70 * s, 0, Math.PI * 2);
    x.arc(cx + 80 * s, cy - 30 * s, 85 * s, 0, Math.PI * 2);
    x.arc(cx + 170 * s, cy, 65 * s, 0, Math.PI * 2);
    x.fill();
  }

  const center = (text: string, y: number, font: string, color = '#fff', max = W - 160) => {
    x.font = font;
    x.fillStyle = color;
    x.textAlign = 'center';
    x.fillText(text, W / 2, y, max);
  };

  center('Updraft', 190, '700 110px Unbounded, sans-serif');
  center(`${TITLE_NAME[r.g]} · higher or lower`, 265, '600 40px Outfit, sans-serif', 'rgb(255 255 255 / .9)');

  // The card.
  const cx = 110;
  const cy = 350;
  const cw = W - 220;
  const ch = 720;
  x.fillStyle = 'rgb(11 27 46 / .18)';
  x.beginPath();
  x.roundRect(cx, cy + 22, cw, ch, 56);
  x.fill();
  x.fillStyle = '#fff';
  x.beginPath();
  x.roundRect(cx, cy, cw, ch, 56);
  x.fill();
  center(r.n ? r.n : 'A sky climber', cy + 120, '700 64px Unbounded, sans-serif', '#0b1b2e', cw - 80);
  center('reached a streak of', cy + 205, '500 42px Outfit, sans-serif', '#5b6b80');
  center(String(r.s), cy + 470, '800 280px "JetBrains Mono", monospace', '#0b1b2e');
  center(rankOf(r.s, setSize), cy + 580, '700 56px Unbounded, sans-serif', '#0577c2', cw - 80);
  center(r.d, cy + 660, '500 36px Outfit, sans-serif', '#5b6b80');

  center('Real tier-1 pro stats · Can you climb higher?', 1170, '600 40px Outfit, sans-serif');
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'));
}

/** Share the image where the phone supports it; otherwise download it. */
export async function saveImage(r: Result, setSize: number, url: string): Promise<void> {
  const blob = await image(r, setSize);
  const file = new File([blob], `updraft-${r.g.toLowerCase()}-${r.s}.png`, { type: 'image/png' });
  const text = `I hit a ${r.s} streak on Updraft (${TITLE_NAME[r.g]}). Can you beat it?`;
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text, url });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
