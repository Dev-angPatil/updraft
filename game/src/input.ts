/**
 * The whole game runs on two inputs.
 * A = left button  (title: VALORANT, play: Higher)
 * B = right button (title: League of Legends, play: Lower)
 * The gamer-tag box on the run-over screen takes normal typing; keys typed there never count as buttons.
 *
 * Booth arcade buttons on a USB encoder send arrow keys, so they arrive here as keyboard input.
 */
export type Btn = 'A' | 'B';
export type Source = 'key' | 'click' | 'swipe';

const KEYS: Record<string, Btn> = {
  ArrowLeft: 'A', ArrowUp: 'A', a: 'A', w: 'A', A: 'A', W: 'A',
  ArrowRight: 'B', ArrowDown: 'B', d: 'B', s: 'B', D: 'B', S: 'B',
};

export function listen(onButton: (b: Btn, src: Source) => void, onOperator: (key: string) => void): void {
  addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey) {
      onOperator(e.key.toUpperCase());
      e.preventDefault();
      return;
    }
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const b = KEYS[e.key];
    if (!b || e.repeat || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    onButton(b, 'key');
  });

  // Mouse and touch: any element with data-btn="A" or "B".
  addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-btn]');
    if (el && !(el as HTMLButtonElement).disabled) onButton(el.dataset.btn as Btn, 'click');
  });

  // Swipe up = A (Higher), swipe down = B (Lower), for phones.
  let y0 = 0;
  let x0 = 0;
  addEventListener('touchstart', (e) => {
    y0 = e.touches[0].clientY;
    x0 = e.touches[0].clientX;
  }, { passive: true });
  addEventListener('touchend', (e) => {
    const dy = e.changedTouches[0].clientY - y0;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dy) > 50 && Math.abs(dy) > Math.abs(dx) * 1.5) onButton(dy < 0 ? 'A' : 'B', 'swipe');
  });
}
