/*
 * The hat as a small body under gravity: it falls, bounces with what is left
 * of its speed, squashes by how hard it lands, and rocks on its brim like a
 * weighted toy until friction stops it. Plain numbers, stepped 240 times a
 * second whatever the screen's rate, so it moves the same everywhere.
 */

export interface HatState {
  /** Pixels above its place: 0 is resting, negative is up. */
  y: number;
  vy: number;
  /** Lean in degrees, and how fast it is changing. */
  lean: number;
  vl: number;
  /** How squashed: 0 is its own shape, positive is flatter. */
  squash: number;
  vs: number;
}

export const REST: HatState = { y: 0, vy: 0, lean: 0, vl: 0, squash: 0, vs: 0 };

/** Pixels a second, each second. */
const GRAVITY = 2900;
/** The share of its speed a landing gives back. */
const BOUNCE = 0.34;
/** Slower than this it has landed for good. */
const SETTLE = 46;
/** Rocking on the brim: a stiff, lightly damped spring; freer in the air. */
const ROCK = { stiffness: 150, damping: 5.2 };
const AIR = { stiffness: 26, damping: 1.6 };
const FELT = { stiffness: 900, damping: 26 };
const STEP = 1 / 240;

/** Moves `s` on by `dt` seconds. Returns how fast it hit the page, or 0. */
export function stepHat(s: HatState, dt: number): number {
  let hit = 0;
  for (let t = Math.min(dt, 0.05); t > 0; t -= STEP) {
    const h = Math.min(STEP, t);
    const up = s.y < 0 || s.vy < 0;
    if (up) {
      s.vy += GRAVITY * h;
      s.y += s.vy * h;
      if (s.y >= 0) {
        const speed = s.vy;
        s.y = 0;
        s.vy = speed * BOUNCE > SETTLE ? -speed * BOUNCE : 0;
        s.vs += speed * 0.0042;
        // It never lands dead level: the brim's edge touches first and turns it over its weight.
        s.vl += (s.lean >= 0 ? -1 : 1) * speed * 0.055;
        hit = Math.max(hit, speed);
      }
    }
    const k = s.y < 0 ? AIR : ROCK;
    s.vl += (-k.stiffness * s.lean - k.damping * s.vl) * h;
    s.lean += s.vl * h;
    s.vs += (-FELT.stiffness * s.squash - FELT.damping * s.vs) * h;
    s.squash += s.vs * h;
  }
  return hit;
}

/** Nothing left that an eye would see. */
export function atRest(s: HatState): boolean {
  return s.y === 0 && s.vy === 0 && Math.abs(s.lean) < 0.04 && Math.abs(s.vl) < 0.4 && Math.abs(s.squash) < 0.001 && Math.abs(s.vs) < 0.02;
}

/** As CSS, turning and squashing about the foot of the hat. */
export function hatTransform(s: HatState): string {
  const q = Math.max(-0.12, Math.min(0.16, s.squash));
  return `translateY(${s.y.toFixed(2)}px) rotate(${s.lean.toFixed(3)}deg) scale(${(1 + q * 0.55).toFixed(4)}, ${(1 - q).toFixed(4)})`;
}
