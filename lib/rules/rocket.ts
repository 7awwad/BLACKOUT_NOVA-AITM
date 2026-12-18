// Rocket Shootout: a turn-based car-football penalty duel.
// Each kick, the attacking team secretly picks an aim and a boost; the defending
// team secretly picks where its keeper car waits and which way it dives.
// When both have chosen, the server runs one deterministic simulation and both
// teams watch the same replay, because the client runs this same function.
import type { RocketDuel, RocketKeep, RocketKick, RocketResult } from './types.ts';

export const PITCH = { w: 1000, h: 560 };
export const BALL = { x: 600, y: 280, r: 13 };
export const GOAL = { x: 960, top: 190, bottom: 370 };
export const KEEPER = { x: 934, w: 20, h: 76, speed: 300, reach: 110, delay: 0.12 };
export const AIM_LIMIT = 16;          // degrees either side of straight
export const REGULATION = 5;          // kicks per team
export const SUDDEN_DEATH = 3;        // extra pairs before it's called a draw
export const TURN_MS = 30000;
export const ROCKET_WIN_POINTS = 3;
export const ROCKET_DRAW_POINTS = 1;

export type Frame = { bx: number; by: number; ky: number };
export type Simulation = { frames: Frame[]; outcome: RocketResult['outcome']; deviation: number };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function keeperStartY(pos: number) {
  return GOAL.top + KEEPER.h / 2 + clamp(pos, 0, 1) * (GOAL.bottom - GOAL.top - KEEPER.h);
}

// A hard kick is harder to keep on target. The seed is drawn by the server when
// the turn opens and stays secret until the kick is played.
export function deviationFor(power: number, seed: number) {
  return (seed * 2 - 1) * 5 * Math.pow(clamp(power, 0, 1), 3);
}

export function simulate(kick: RocketKick, keep: RocketKeep, seed: number): Simulation {
  const deviation = deviationFor(kick.power, seed);
  const angle = ((clamp(kick.aim, -AIM_LIMIT, AIM_LIMIT) + deviation) * Math.PI) / 180;
  const speed0 = 620 + clamp(kick.power, 0, 1) * 780;
  const friction = 260;
  const dt = 1 / 120;
  let bx = BALL.x, by = BALL.y, vx = Math.cos(angle) * speed0, vy = Math.sin(angle) * speed0;
  const ky0 = keeperStartY(keep.pos);
  let ky = ky0;
  const frames: Frame[] = [];
  let outcome: RocketResult['outcome'] = 'short';

  for (let step = 0, t = 0; step < 120 * 3; step++, t += dt) {
    if (step % 2 === 0) frames.push({ bx: round(bx), by: round(by), ky: round(ky) });

    // Keeper reacts after a short delay and dives at a fixed speed, up to its reach.
    if (t > KEEPER.delay && keep.dive !== 0) {
      const travel = Math.min(KEEPER.reach, (t - KEEPER.delay) * KEEPER.speed);
      ky = clamp(ky0 + keep.dive * travel, GOAL.top + KEEPER.h / 2 - 14, GOAL.bottom - KEEPER.h / 2 + 14);
    }

    const speed = Math.hypot(vx, vy);
    if (speed < 25) { outcome = 'short'; break; }
    const slow = Math.max(0, speed - friction * dt) / speed;
    vx *= slow; vy *= slow;
    bx += vx * dt; by += vy * dt;

    // Side walls of the pitch.
    if (by < BALL.r) { by = BALL.r; vy = -vy * 0.8; }
    if (by > PITCH.h - BALL.r) { by = PITCH.h - BALL.r; vy = -vy * 0.8; }

    // Keeper car: a circle against an axis-aligned box.
    const nx = clamp(bx, KEEPER.x, KEEPER.x + KEEPER.w);
    const ny = clamp(by, ky - KEEPER.h / 2, ky + KEEPER.h / 2);
    if (Math.hypot(bx - nx, by - ny) <= BALL.r) { outcome = 'save'; frames.push({ bx: round(bx), by: round(by), ky: round(ky) }); break; }

    if (bx >= GOAL.x) {
      if (Math.abs(by - GOAL.top) < 9 || Math.abs(by - GOAL.bottom) < 9) outcome = 'post';
      else outcome = by > GOAL.top && by < GOAL.bottom ? 'goal' : 'wide';
      frames.push({ bx: round(bx), by: round(by), ky: round(ky) });
      break;
    }
  }
  return { frames, outcome, deviation: Math.round(deviation * 10) / 10 };
}

const round = (n: number) => Math.round(n * 10) / 10;

export function validKick(k: unknown): k is RocketKick {
  const v = k as RocketKick;
  return !!v && Number.isFinite(v.aim) && Math.abs(v.aim) <= AIM_LIMIT && Number.isFinite(v.power) && v.power >= 0 && v.power <= 1;
}
export function validKeep(k: unknown): k is RocketKeep {
  const v = k as RocketKeep;
  return !!v && Number.isFinite(v.pos) && v.pos >= 0 && v.pos <= 1 && [-1, 0, 1].includes(v.dive);
}

type TurnWithSeed = NonNullable<RocketDuel['turn']> & { seed: number };

export function newRocketDuel(id: string, a: string, b: string, firstIsA: boolean, now: number, seed: number): RocketDuel {
  const first = firstIsA ? a : b;
  return {
    id, teams: [a, b], kicks: [], goals: { [a]: 0, [b]: 0 }, winner: null, draw: false, finishedAt: null,
    turn: { attacker: first, kick: null, keep: null, openedAt: now, seed } as TurnWithSeed,
  };
}

function kicksBy(g: RocketDuel, id: string) { return g.kicks.filter((k) => k.attacker === id).length; }

// Decide whether the duel is over after a kick.
function settle(g: RocketDuel, now: number): boolean {
  const [a, b] = g.teams;
  const ka = kicksBy(g, a), kb = kicksBy(g, b), ga = g.goals[a], gb = g.goals[b];
  if (ka <= REGULATION && kb <= REGULATION) {
    const leftA = REGULATION - ka, leftB = REGULATION - kb;
    if (ga > gb + leftB) return finish(g, a, now);
    if (gb > ga + leftA) return finish(g, b, now);
    if (leftA > 0 || leftB > 0) return false;
  }
  // Sudden death: compare after each full pair.
  if (ka === kb) {
    if (ga !== gb) return finish(g, ga > gb ? a : b, now);
    if (ka >= REGULATION + SUDDEN_DEATH) { g.draw = true; g.finishedAt = now; g.turn = null; return true; }
  }
  return false;
}
function finish(g: RocketDuel, winner: string, now: number) { g.winner = winner; g.finishedAt = now; g.turn = null; return true; }

export function rocketResolve(g: RocketDuel, now: number, nextSeed: number): RocketResult & { attacker: string } | null {
  const turn = g.turn as TurnWithSeed | null;
  if (!turn || !turn.kick || !turn.keep) return null;
  const sim = simulate(turn.kick, turn.keep, turn.seed);
  const entry = { kick: turn.kick, keep: turn.keep, outcome: sim.outcome, attacker: turn.attacker, at: now, seed: turn.seed };
  g.kicks.push(entry);
  if (sim.outcome === 'goal') g.goals[turn.attacker] += 1;
  if (!settle(g, now)) {
    const next = g.teams.find((id) => id !== turn.attacker)!;
    g.turn = { attacker: next, kick: null, keep: null, openedAt: now, seed: nextSeed } as TurnWithSeed;
  }
  return entry;
}

// Fill in a choice for a team that ran out of time, so a duel never stalls.
export function rocketTimeouts(g: RocketDuel, now: number, nextSeed: () => number): boolean {
  let changed = false;
  for (let guard = 0; guard < 4 && g.turn && now - g.turn.openedAt >= TURN_MS; guard++) {
    const opened = g.turn.openedAt;
    if (!g.turn.kick) g.turn.kick = { aim: 0, power: 0.35 };
    if (!g.turn.keep) g.turn.keep = { pos: 0.5, dive: 0 };
    rocketResolve(g, opened + TURN_MS, nextSeed());
    changed = true;
  }
  return changed;
}

export function rocketSubmit(g: RocketDuel, teamId: string, body: { kick?: unknown; keep?: unknown }, now: number, nextSeed: number): { error?: string; message?: string; resolved?: boolean } {
  if (g.winner || g.draw) return { error: 'This shootout has finished.' };
  const turn = g.turn;
  if (!turn) return { error: 'Waiting for the next kick.' };
  if (turn.attacker === teamId) {
    if (turn.kick) return { error: 'Your kick is locked in. Waiting for the keeper.' };
    if (!validKick(body.kick)) return { error: `Aim between −${AIM_LIMIT}° and ${AIM_LIMIT}° and choose a boost.` };
    turn.kick = { aim: Math.round(body.kick.aim * 10) / 10, power: Math.round(body.kick.power * 100) / 100 };
  } else {
    if (turn.keep) return { error: 'Your keeper is set. Waiting for the kick.' };
    if (!validKeep(body.keep)) return { error: 'Place your keeper and choose a dive.' };
    turn.keep = { pos: Math.round(body.keep.pos * 100) / 100, dive: body.keep.dive };
  }
  const resolved = rocketResolve(g, now, nextSeed);
  if (resolved) return { message: resolved.outcome === 'goal' ? 'Goal!' : resolved.outcome === 'save' ? 'Saved!' : 'Off target.', resolved: true };
  return { message: turn.attacker === teamId ? 'Kick locked in.' : 'Keeper set.' };
}

export type RocketView = {
  id: string;
  opponent: string;
  you: string;
  role: 'attack' | 'defend' | null;
  waitingForYou: boolean;
  turnLeft: number;
  kickNumber: number;
  goals: { you: number; them: number };
  history: { by: 'you' | 'them'; outcome: RocketResult['outcome'] }[];
  last: (RocketResult & { by: 'you' | 'them'; seed: number }) | null;
  replayId: number;
  winner: string | null;
  won: boolean;
  draw: boolean;
  finished: boolean;
};

export function rocketView(g: RocketDuel, teamId: string, nameOf: (id: string) => string, now: number): RocketView {
  const them = g.teams.find((id) => id !== teamId)!;
  const turn = g.turn;
  const role = turn ? (turn.attacker === teamId ? 'attack' : 'defend') : null;
  const mine = role === 'attack' ? turn?.kick : turn?.keep;
  const last = g.kicks.at(-1) as (RocketResult & { attacker: string; seed: number }) | undefined;
  return {
    id: g.id,
    opponent: nameOf(them),
    you: nameOf(teamId),
    role,
    waitingForYou: !!turn && !mine,
    turnLeft: turn ? Math.max(0, Math.ceil((turn.openedAt + TURN_MS - now) / 1000)) : 0,
    kickNumber: g.kicks.length + 1,
    goals: { you: g.goals[teamId] ?? 0, them: g.goals[them] ?? 0 },
    history: g.kicks.map((k) => ({ by: k.attacker === teamId ? 'you' : 'them', outcome: k.outcome })),
    last: last ? { kick: last.kick, keep: last.keep, outcome: last.outcome, seed: last.seed, by: last.attacker === teamId ? 'you' : 'them' } : null,
    replayId: g.kicks.length,
    winner: g.winner ? nameOf(g.winner) : null,
    won: g.winner === teamId,
    draw: g.draw,
    finished: !!g.winner || g.draw,
  };
}
