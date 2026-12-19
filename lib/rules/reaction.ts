// Reaction round: every team plays at once. Each round the light turns green at
// a random moment; sometimes a red decoy flashes first. Tapping before green is
// a false start. The three fastest valid taps score 3, 2 and 1 points.
import type { ReactionGame, ReactionRound } from './types.ts';

export const REACTION_READY_MS = 4000;   // countdown before the first round
export const REACTION_CLOSE_MS = 3000;   // taps accepted for this long after green
export const REACTION_BREAK_MS = 3500;   // results shown before the next round
export const REACTION_POINTS = [3, 2, 1];
export const MIN_REACTION_MS = 130;      // faster than this isn't a human reaction: the tap is refused
export const CLOCK_SLACK_MS = 250;       // tolerance for phone clocks drifting from the server (round start only)
/** The most a phone's own reading may undercut what the server saw: clock error plus upload time. */
export const NETWORK_ALLOWANCE_MS = 250;
export const DECOY_MS = 650;

export function newReactionGame(start: number, rounds: number, random: () => number): ReactionGame {
  const list: ReactionRound[] = [];
  let t = start + REACTION_READY_MS;
  for (let i = 0; i < rounds; i++) {
    const wait = 1500 + random() * 3500;
    const goAt = Math.round(t + wait);
    const decoyAt = random() < 0.45 ? Math.round(t + 700 + random() * Math.max(0, wait - 700 - DECOY_MS - 400)) : null;
    list.push({ start: Math.round(t), decoyAt, goAt, closeAt: goAt + REACTION_CLOSE_MS, taps: [], scored: false });
    t = goAt + REACTION_CLOSE_MS + REACTION_BREAK_MS;
  }
  return { rounds: list, endsAt: Math.round(t) };
}

export function shiftReaction(g: ReactionGame, gap: number) {
  for (const r of g.rounds) {
    r.start += gap; r.goAt += gap; r.closeAt += gap;
    if (r.decoyAt !== null) r.decoyAt += gap;
  }
  g.endsAt += gap;
}

export function currentRound(g: ReactionGame, now: number) {
  const i = g.rounds.findIndex((r) => now < r.closeAt + REACTION_BREAK_MS);
  return i;
}

/** A team taps. `ms` is the reaction the phone measured from the light it showed. */
export function reactionTap(g: ReactionGame, teamId: string, round: unknown, ms: unknown, early: unknown, now: number): { error?: string; message?: string } {
  const i = Number(round);
  const r = g.rounds[i];
  if (!Number.isInteger(i) || !r) return { error: 'That round doesn’t exist.' };
  if (now < r.start - CLOCK_SLACK_MS) return { error: 'That round hasn’t started.' };
  if (now > r.closeAt + 1500 || r.scored) return { error: 'Too late: that round has closed.' };
  if (r.taps.some((t) => t.team === teamId)) return { error: 'Your team already tapped this round.' };
  // A tap the server receives before green is a false start. A human tap can't reach the
  // server before the light: it takes a reaction plus the upload. Only round starts get clock slack.
  if (early === true || now < r.goAt) {
    r.taps.push({ team: teamId, ms: null, at: now });
    return { message: 'False start! You tapped before green.' };
  }
  const elapsed = now - r.goAt;               // what the server saw, never faked
  let claimed = Math.round(Number(ms));
  if (!Number.isFinite(claimed)) claimed = elapsed;
  // The phone's reading is trusted only within the network allowance of the server's own timing,
  // so a phone can't claim to be faster than it actually was by more than the upload could explain.
  const reaction = Math.min(Math.max(claimed, elapsed - NETWORK_ALLOWANCE_MS), REACTION_CLOSE_MS + 1500);
  if (reaction < MIN_REACTION_MS) {
    r.taps.push({ team: teamId, ms: null, at: now });
    return { message: `Too fast to be a real reaction (${Math.max(0, reaction)} ms). No points this round.` };
  }
  r.taps.push({ team: teamId, ms: reaction, at: now });
  return { message: `${reaction} ms` };
}

/** Scores every round that has closed. Returns points per team awarded now. */
export function scoreReaction(g: ReactionGame, now: number): Record<string, number> {
  const awards: Record<string, number> = {};
  for (const r of g.rounds) {
    if (r.scored || now < r.closeAt + 1500) continue;
    r.scored = true;
    const valid = r.taps.filter((t) => t.ms !== null).sort((a, b) => a.ms! - b.ms! || a.at - b.at);
    valid.slice(0, REACTION_POINTS.length).forEach((t, n) => { awards[t.team] = (awards[t.team] ?? 0) + REACTION_POINTS[n]; });
  }
  return awards;
}

export type ReactionView = {
  rounds: number;
  /** Public timing for rounds that have started; future rounds stay hidden. */
  timeline: { start: number; decoyAt: number | null; goAt: number; closeAt: number }[];
  firstStart: number;
  endsAt: number;
  results: { round: number; top: { name: string; ms: number }[]; you: number | null | 'false' | 'none' }[];
  stagePoints: { name: string; points: number }[];
  yourTaps: number[];
};

export function reactionView(g: ReactionGame, teamId: string | null, nameOf: (id: string) => string, now: number): ReactionView {
  // Reveal the round in play plus the next one, so every screen can show the light
  // on time without waiting for a refresh. Later rounds stay hidden.
  let latest = -1;
  g.rounds.forEach((r, i) => { if (now >= r.start) latest = i; });
  const started = g.rounds.slice(0, latest + 2);
  const totals = new Map<string, number>();
  const results = g.rounds.map((r, i) => ({ r, i })).filter(({ r }) => r.scored).map(({ r, i }) => {
    const valid = r.taps.filter((t) => t.ms !== null).sort((a, b) => a.ms! - b.ms! || a.at - b.at);
    valid.slice(0, REACTION_POINTS.length).forEach((t, n) => totals.set(t.team, (totals.get(t.team) ?? 0) + REACTION_POINTS[n]));
    const mine = teamId ? r.taps.find((t) => t.team === teamId) : undefined;
    return {
      round: i,
      top: valid.slice(0, 3).map((t) => ({ name: nameOf(t.team), ms: t.ms! })),
      you: !teamId ? null : !mine ? 'none' as const : mine.ms === null ? 'false' as const : mine.ms,
    };
  });
  return {
    rounds: g.rounds.length,
    timeline: started.map(({ start, decoyAt, goAt, closeAt }) => ({ start, decoyAt, goAt, closeAt })),
    firstStart: g.rounds[0]?.start ?? 0,
    endsAt: g.endsAt,
    results,
    stagePoints: [...totals].map(([id, points]) => ({ name: nameOf(id), points })).sort((a, b) => b.points - a.points),
    yourTaps: teamId ? g.rounds.map((r, i) => (r.taps.some((t) => t.team === teamId) ? i : -1)).filter((i) => i >= 0) : [],
  };
}
