import type { Who } from '@/lib/app/characters';

/** How each character moves. Everything is worked out from the time, so it never repeats exactly and needs no recordings. */

export type Act = 'hello' | 'poke' | 'cheer' | 'trick' | 'nod';
interface Body { turn: (name: string, x?: number, y?: number, z?: number) => void; move: (name: string, x?: number, y?: number, z?: number) => void; size: (name: string, x: number, y?: number, z?: number) => void }
/** p: how far the movement is, 0 to 1. acting: it does something, and is not just there. calm: 0 for people who do not want movement, less than 1 when asleep. */
export interface Frame { t: number; dt: number; p: number; acting: boolean; calm: number; asleep: boolean; look: { x: number; y: number }; rig: Body; mouth: number; joy: number }
interface Move { long: number; go: (f: Frame) => void; joy?: boolean; squint?: number; bits?: ['cap' | 'drop' | 'spark', string[], number] }
interface Moves { idle: (f: Frame) => void; acts: Record<Act, Move> }

const { sin, cos, PI, min, max } = Math;
/** Up and down again, with a soft start and end. */
const swell = (p: number, edge = 0.2) => { const s = min(1, p / edge, (1 - p) / edge); return s * s * (3 - 2 * s); };
const smooth = (p: number) => { const s = max(0, min(1, p)); return s * s * (3 - 2 * s); };
/** A jump: bend, fly, land. Height 0 to 1, and how much the body is squeezed (below 1) or stretched (above). */
const jump = (p: number) => {
  if (p < 0.18) return { up: 0, tall: 1 - 0.13 * sin((p / 0.18) * PI * 0.5) };
  if (p < 0.82) { const q = (p - 0.18) / 0.64; return { up: 4 * q * (1 - q), tall: 1 + 0.07 * cos(q * PI) ** 2 }; }
  return { up: 0, tall: 1 - 0.10 * sin(((p - 0.82) / 0.18) * PI) };
};
const squeeze = (f: Frame, tall: number) => f.rig.size('root', 1 / Math.sqrt(tall), tall, 1 / Math.sqrt(tall));
const nod: Move = { long: 0.9, go: (f) => f.rig.turn('head', 0.26 * sin(f.p * PI * 4) * swell(f.p, 0.25)) };

const dolphin: Moves = {
  idle({ t, calm, look, rig, mouth, asleep }) {
    rig.move('root', 0, (0.045 * sin(t * 1.7) + 0.02) * calm, 0);
    rig.turn('root', 0.03 * sin(t * 1.7 + 1) * calm, 0, 0.035 * sin(t * 0.9) * calm);
    ['tail1', 'tail2', 'tail3'].forEach((b, i) => rig.turn(b, (0.10 + 0.07 * i) * sin(t * 1.7 - i * 0.7) * calm, 0, 0.05 * sin(t * 0.9 - i * 0.5) * calm));
    for (const [s, k] of [['L', 1], ['R', -1]] as const) { rig.turn(`arm${s}`, 0.10 * sin(t * 1.7 + 0.6) * calm, 0, k * (0.08 + 0.13 * sin(t * 1.7 - 0.4)) * calm); rig.turn(`hand${s}`, 0, 0, k * 0.12 * sin(t * 1.7 - 1.1) * calm); }
    rig.turn('chest', -look.y * 0.05, look.x * 0.10, 0);
    rig.turn('head', -look.y * 0.16 + (asleep ? 0.20 + 0.03 * sin(t * 1.2) : 0), look.x * 0.22, -look.x * 0.06 + 0.03 * sin(t * 0.7) * calm);
    rig.turn('jaw', mouth * 0.36);
  },
  acts: {
    nod,
    hello: { long: 1.9, joy: true, go({ p, rig }) { const s = swell(p); rig.turn('armL', 0, 0, s * 1.55); rig.turn('handL', 0, 0, s * (0.25 + 0.55 * sin(p * PI * 7))); rig.turn('head', 0, 0, -0.14 * s); } },
    poke: { long: 0.95, joy: true, squint: 1, go(f) { const s = swell(f.p, 0.15); squeeze(f, 1 + 0.09 * sin(f.p * PI * 5) * (1 - f.p)); f.rig.turn('head', -0.10 * s, 0, 0.16 * sin(f.p * PI * 6) * s); f.rig.turn('armL', 0, 0, 0.5 * s); f.rig.turn('armR', 0, 0, -0.5 * s); } },
    cheer: { long: 2.3, joy: true, go(f) { const j = jump((f.p * 2) % 1); f.rig.move('root', 0, 0.24 * j.up, 0); squeeze(f, j.tall); const s = swell(f.p, 0.12); f.rig.turn('armL', 0, 0, s * (1.45 + 0.3 * sin(f.t * 16))); f.rig.turn('armR', 0, 0, -s * (1.45 + 0.3 * sin(f.t * 16))); f.rig.turn('head', -0.16 * s); f.rig.turn('tail2', 0.3 * j.up); } },
    // A somersault out of the water.
    trick: { long: 1.7, joy: true, bits: ['drop', ['#7CC6F7', '#BFE4FB', '#3E9BE8'], 34], go(f) { const j = jump(f.p); f.rig.move('root', 0, 0.34 * j.up, 0); squeeze(f, j.tall); f.rig.turn('root', -2 * PI * smooth((f.p - 0.18) / 0.64)); for (const b of ['tail1', 'tail2', 'tail3']) f.rig.turn(b, -0.28 * j.up); f.rig.turn('chest', -0.12 * j.up); } },
  },
};

const baby: Moves = {
  idle({ t, calm, look, rig, asleep }) {
    const breath = sin(t * (asleep ? 1.3 : 1.9)) * calm;
    rig.size('chest', 1 + 0.012 * breath, 1 + 0.010 * breath, 1 + 0.018 * breath);
    rig.size('head', 1 - 0.011 * breath, 1 - 0.009 * breath, 1 - 0.016 * breath);
    rig.turn('body', 0, look.x * 0.06, 0.028 * sin(t * 0.8) * calm);
    rig.turn('head', -look.y * 0.18 + (asleep ? 0.24 : 0), look.x * 0.32, -look.x * 0.06 + 0.055 * sin(t * 0.8 + 0.9) * calm + (asleep ? 0.10 : 0));
    // Feet are never quite still.
    rig.turn('legL', 0.05 * sin(t * 2.3) * calm, 0.05 * sin(t * 1.1) * calm, 0.09 * max(0, sin(t * 0.55)) * sin(t * 7) * calm);
    rig.turn('legR', 0.05 * sin(t * 2.0 + 2) * calm, -0.05 * sin(t * 1.3) * calm, 0.09 * max(0, sin(t * 0.55 + 2.5)) * sin(t * 7) * calm);
    rig.turn('armL', 0.07 * sin(t * 1.3) * calm, 0, 0.06 * sin(t * 1.1 + 1) * calm);
    rig.turn('armR', 0.09 * sin(t * 1.2 + 2) * calm, 0.06 * sin(t * 0.9) * calm, 0);
    rig.turn('browL', 0, 0, look.y * 0.08); rig.turn('browR', 0, 0, -look.y * 0.08);
    rig.move('browL', 0, look.y * 0.014 + (asleep ? -0.01 : 0)); rig.move('browR', 0, look.y * 0.014 + (asleep ? -0.01 : 0));
  },
  acts: {
    nod,
    hello: { long: 2, joy: true, go({ p, rig }) { const s = swell(p); rig.turn('armL', -0.55 * s, 0, 0.95 * s); rig.turn('handL', 0, 0, s * (0.45 + 0.5 * sin(p * PI * 7))); rig.turn('head', 0, 0, -0.13 * s); lift(rig, 0.03 * s); } },
    poke: { long: 1, joy: true, squint: 1, go(f) { const s = swell(f.p, 0.15); squeeze(f, 1 + 0.07 * sin(f.p * PI * 6) * (1 - f.p)); f.rig.turn('head', -0.08 * s, 0, 0.15 * sin(f.p * PI * 6) * s); f.rig.turn('armL', -0.7 * s, 0.45 * s, 0.2 * s); f.rig.turn('armR', -0.7 * s, -0.45 * s, -0.2 * s); f.rig.turn('legL', -0.22 * s * (1 + sin(f.t * 22) * 0.5)); f.rig.turn('legR', -0.22 * s * (1 - sin(f.t * 22) * 0.5)); } },
    cheer: { long: 2.3, joy: true, go(f) { const j = jump((f.p * 3) % 1); f.rig.move('root', 0, 0.17 * j.up, 0); squeeze(f, 1 + (j.tall - 1) * 0.8); const s = swell(f.p, 0.12); f.rig.turn('armL', -0.45 * s, 0, s * (1.05 + 0.25 * sin(f.t * 15))); f.rig.turn('armR', -0.45 * s, 0, -s * (1.05 + 0.25 * sin(f.t * 15))); f.rig.turn('handL', 0, 0, 0.35 * s); f.rig.turn('handR', 0, 0, -0.35 * s); f.rig.turn('head', -0.10 * s); f.rig.turn('legL', -0.3 * j.up); f.rig.turn('legR', -0.3 * j.up); lift(f.rig, 0.03 * s); } },
    // Paints a big round thing in the air.
    trick: { long: 2.5, joy: true, bits: ['drop', ['#D6009A', '#F2B705', '#1F8FE0', '#2E9F57'], 22], go({ p, rig }) { const s = swell(p, 0.18); const a = p * PI * 6; rig.turn('armR', -0.75 * s + 0.36 * s * sin(a), 0.36 * s * cos(a), -0.5 * s); rig.turn('handR', -0.2 * s * sin(a), 0, 0.35 * s * cos(a)); rig.turn('head', -0.08 * s * sin(a), -0.20 * s + 0.09 * s * cos(a), 0.10 * s); lift(rig, 0.03 * s); } },
  },
};
function lift(rig: Body, by: number) { rig.move('browL', 0, by); rig.move('browR', 0, by); }

/** Wings go down faster than they come up. */
const flap = (a: number) => 0.42 + 0.55 * sin(a + 0.45 * sin(a));
function wings(rig: Body, open: number, a: number) { for (const [s, k] of [['L', 1], ['R', -1]] as const) { rig.turn(`wing${s}`, 0, k * open * flap(a), 0); rig.turn(`hind${s}`, 0, k * open * flap(a - 0.55) * 0.9, 0); } }

const butterfly: Moves = {
  idle(f) {
    const { t, calm, look, rig, asleep } = f;
    const a = t * (asleep ? 1.6 : 5.4);
    const busy = calm ? (asleep ? 0.35 : 0.55 + 0.45 * sin(t * 0.6) ** 2) : 0;
    if (!f.acting) wings(rig, calm ? busy : 0.35, a);
    rig.move('root', 0.05 * sin(t * 0.8) * calm, (0.055 * sin(t * 1.5) + 0.018 * sin(a)) * calm, 0);
    rig.turn('root', 0.05 * sin(t * 1.1) * calm, 0, -0.06 * sin(t * 0.8 + 1) * calm);
    rig.turn('tail', 0.16 * sin(t * 1.5 - 0.8) * calm, 0, 0.06 * sin(t * 0.8) * calm);
    rig.turn('head', -look.y * 0.18 + (asleep ? 0.22 : 0), look.x * 0.30, -look.x * 0.05 + 0.04 * sin(t * 0.9) * calm);
    rig.turn('feelers', 0.06 * sin(t * 2.1) * calm, 0, 0.04 * sin(t * 1.6) * calm);
    rig.turn('armL', 0.10 * sin(t * 1.4) * calm, 0, 0.08 * sin(t * 1.2) * calm); rig.turn('armR', 0.10 * sin(t * 1.3 + 1) * calm, 0, -0.08 * sin(t * 1.2) * calm);
  },
  acts: {
    nod: { ...nod, go: (f) => { nod.go(f); wings(f.rig, 0.6, f.t * 5.4); } },
    hello: { long: 1.9, joy: true, go({ p, t, rig }) { const s = swell(p); wings(rig, 0.8, t * 9); rig.turn('armL', -0.9 * s, 0, s * (0.75 + 0.55 * sin(p * PI * 8))); rig.turn('head', 0, 0, -0.14 * s); } },
    poke: { long: 0.95, joy: true, squint: 1, go(f) { const s = swell(f.p, 0.15); wings(f.rig, 1, f.t * 20); squeeze(f, 1 + 0.07 * sin(f.p * PI * 5) * (1 - f.p)); f.rig.turn('head', 0, 0, 0.16 * sin(f.p * PI * 6) * s); f.rig.turn('feelers', 0.25 * sin(f.t * 24) * s); } },
    cheer: { long: 2.3, joy: true, go({ p, t, rig }) { const s = swell(p, 0.2); wings(rig, 1, t * 19); rig.move('root', 0, 0.30 * s + 0.07 * sin(t * 9) * s, 0); rig.turn('armL', -1.0 * s, 0, s * (0.7 + 0.3 * sin(t * 15))); rig.turn('armR', -1.0 * s, 0, -s * (0.7 + 0.3 * sin(t * 15))); rig.turn('head', -0.12 * s); } },
    // Once round, and back.
    trick: { long: 2.6, joy: true, bits: ['spark', ['#FFC93C', '#FF86C8', '#FFFFFF', '#C79BFF'], 30], go({ p, t, rig }) { const a = smooth(p) * 2 * PI; wings(rig, 1, t * 17); rig.move('root', 0.42 * sin(a), 0.30 * sin(p * PI) + 0.05 * sin(t * 8), 0.55 * (cos(a) - 1)); rig.turn('root', 0.10 * sin(p * PI), a, 0); } },
  },
};

export const MOVES: Record<Who, Moves> = { dolphin, baby, butterfly };
