// BLACKOUT mission rules. Pure functions over a Mission document: the API loads
// a mission, applies one of these, and saves it back with compare-and-set.
import type { AbilityKind, Mission, Riddle, Stage, StageKind, Team } from './types.ts';
import { newSeaDuel, seaDeploy, seaFire, seaView, SEA_WIN_POINTS, type SeaView } from './sea.ts';
import { newRocketDuel, rocketSubmit, rocketTimeouts, rocketView, ROCKET_DRAW_POINTS, ROCKET_WIN_POINTS, type RocketView } from './rocket.ts';

export const MAX_TEAMS = 16;
export const JAM_MS = 45000;
export const RIDDLE_POINTS = 2;
export const FIRST_SOLVE_BONUS = 1;
export const HINT_COST = 1;
export const STAGE_NAMES: Record<StageKind, string> = { riddles: 'Riddle & logic', sea: 'Sea Battle', rocket: 'Rocket Shootout' };

export const FRAGMENTS = [
  { name: 'NOVA', start: 0, end: 3, hint: 'Every call begins with me.' },
  { name: 'ECHO', start: 3, end: 6, hint: 'I sit between the first and the last.' },
  { name: 'VOID', start: 6, end: 10, hint: 'My four digits end the number.' },
];

// Abilities handed out at BLACKOUT by leaderboard position.
export const RANK_AWARDS: Record<number, AbilityKind[]> = { 1: ['reveal', 'jam'], 2: ['jam', 'shield'], 3: ['shield'] };

export const DEFAULT_RIDDLES: Riddle[] = [
  { title: 'The silent witness', question: 'I have cities but no houses, mountains but no trees, and water but no fish. What am I?', hint: 'You might unfold one to find your way.', answer: 'map' },
  { title: 'Repair the sequence', question: 'One value is missing from the signal:\n3, 7, 15, 31, ?', hint: 'Double the previous value, then add one.', answer: '63' },
  { title: 'Footprints', question: 'The more of me you take, the more of me you leave behind. What am I?', hint: 'You make them on a beach.', answer: 'footsteps' },
];

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function randomCode(length: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
export function randomPin() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 900000;
  return String(100000 + n);
}
const coin = () => crypto.getRandomValues(new Uint8Array(1))[0] % 2 === 0;
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

type Err = { error: string; status?: number };
type Ok = { message?: string };
export type Outcome = Err | Ok;
const fail = (error: string, status = 400): Err => ({ error, status });

export function normaliseAnswer(s: unknown) {
  return String(s ?? '').toLowerCase().trim().replace(/[.!?]+$/, '').replace(/^(a|an|the)\s+/, '').replace(/\s+/g, ' ');
}

export function createMission(input: { name: string; phone: string; duration: number; practice: boolean; pin: string; hostKeyHash: string }, now = Date.now()): Mission {
  return {
    id: crypto.randomUUID(),
    pin: input.pin,
    name: input.name,
    phone: input.phone,
    practice: input.practice,
    hostKeyHash: input.hostKeyHash,
    createdAt: now,
    phase: 'lobby',
    duration: input.duration,
    startedAt: null,
    pausedAt: null,
    teams: [],
    stage: null,
    stages: [],
    riddles: structuredClone(DEFAULT_RIDDLES),
    qr: FRAGMENTS.map(() => randomCode(6)),
    winner: null,
    log: [{ at: now, text: input.practice ? 'Practice event created' : 'Event created' }],
    awarded: false,
  };
}

export function timeLeft(m: Mission, now = Date.now()) {
  if (m.startedAt === null) return m.duration * 60;
  return Math.max(0, Math.ceil((m.duration * 60000 - ((m.pausedAt ?? now) - m.startedAt)) / 1000));
}
function closedReason(m: Mission, now: number): string | null {
  if (m.phase === 'lobby') return 'The organiser hasn’t started the round yet.';
  if (m.phase === 'ended' || m.winner) return 'This round has finished.';
  if (m.pausedAt) return 'The organiser has paused the round.';
  if (timeLeft(m, now) <= 0) return 'Time is up for this round.';
  return null;
}
function log(m: Mission, text: string, now: number) {
  m.log.unshift({ at: now, text });
  m.log = m.log.slice(0, 200);
}
const nameOf = (m: Mission) => (id: string) => m.teams.find((t) => t.id === id)?.name ?? 'Unknown team';
function addPoints(t: Team, n: number) { t.points = Math.max(0, t.points + n); }

// ---------- teams ----------
export function cleanTeamName(raw: unknown) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
}

export function joinTeam(m: Mission, rawName: unknown, tokenHash: string, now: number): Err | { team: Team } {
  if (m.phase === 'hunt' || m.phase === 'ended') return fail('Registration has closed for this event.', 409);
  const name = cleanTeamName(rawName);
  if (name.length < 2) return fail('Give your team a name of at least 2 characters.');
  if (m.teams.length >= MAX_TEAMS) return fail(`This event is full (${MAX_TEAMS} teams).`, 409);
  if (m.teams.some((t) => t.name.toLowerCase() === name.toLowerCase())) return fail('Another team already has that name. Pick a different one.', 409);
  let rejoin = randomCode(5);
  while (m.teams.some((t) => t.rejoin === rejoin)) rejoin = randomCode(5);
  const team: Team = {
    id: crypto.randomUUID(), name, rejoin, tokens: [tokenHash], joinedAt: now, points: 0, clues: [], revealed: [], readyAt: null,
    abilities: { jam: 0, shield: 0, reveal: 0 }, shield: false, jammedUntil: 0, lastTry: 0, hints: 0,
  };
  m.teams.push(team);
  log(m, `${name} joined`, now);
  return { team };
}

export function rejoinTeam(m: Mission, code: unknown, tokenHash: string): Err | { team: Team } {
  const c = String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const team = m.teams.find((t) => t.rejoin === c);
  if (!team) return fail('That team code doesn’t match any team in this event.', 404);
  if (!team.tokens.includes(tokenHash)) team.tokens = [...team.tokens, tokenHash].slice(-8);
  return { team };
}

export function teamForToken(m: Mission, tokenHash: string) {
  return m.teams.find((t) => t.tokens.includes(tokenHash)) ?? null;
}

// ---------- organiser ----------
export function hostAction(m: Mission, action: string, b: Record<string, unknown>, now = Date.now()): Outcome {
  const team = (id: unknown) => m.teams.find((t) => t.id === id);
  switch (action) {
    case 'rename': {
      const t = team(b.teamId); if (!t) return fail('Team not found.', 404);
      const name = cleanTeamName(b.name);
      if (name.length < 2) return fail('Team names need at least 2 characters.');
      if (m.teams.some((x) => x !== t && x.name.toLowerCase() === name.toLowerCase())) return fail('Another team already has that name.');
      log(m, `${t.name} renamed to ${name}`, now); t.name = name; return { message: 'Team renamed.' };
    }
    case 'remove': {
      if (m.phase !== 'lobby') return fail('Teams can only be removed before the round starts.');
      const t = team(b.teamId); if (!t) return fail('Team not found.', 404);
      m.teams = m.teams.filter((x) => x !== t); log(m, `${t.name} removed`, now); return { message: `${t.name} removed.` };
    }
    case 'start': {
      if (m.phase !== 'lobby') return fail('The round has already started.');
      if (m.teams.length < 2) return fail('Wait for at least two teams to join.');
      m.phase = 'games'; m.startedAt = now; log(m, 'Round started', now); return { message: 'Round started. Choose the first game.' };
    }
    case 'pause': {
      if (!m.startedAt || m.phase === 'ended') return fail('There is no running round to pause.');
      if (!m.pausedAt) { m.pausedAt = now; log(m, 'Round paused', now); }
      return { message: 'Round paused. Every screen shows the pause.' };
    }
    case 'resume': {
      if (!m.pausedAt || m.startedAt === null) return fail('The round isn’t paused.');
      const gap = now - m.pausedAt;
      m.startedAt += gap; m.pausedAt = null;
      // Shift per-turn clocks so nobody loses time to the pause.
      for (const g of m.stage?.rocket ?? []) if (g.turn) g.turn.openedAt += gap;
      for (const t of m.teams) if (t.jammedUntil > now - gap) t.jammedUntil += gap;
      log(m, 'Round resumed', now); return { message: 'Round resumed.' };
    }
    case 'extend': {
      const minutes = Number(b.minutes);
      if (![1, 5, 10].includes(minutes)) return fail('Add 1, 5 or 10 minutes.');
      if (m.phase === 'ended') return fail('The round has finished.');
      m.duration = Math.min(180, m.duration + minutes); log(m, `Clock extended by ${minutes} min`, now);
      return { message: `Added ${minutes} minute${minutes > 1 ? 's' : ''}.` };
    }
    case 'stage': return startStage(m, b.kind, b.pairs, now);
    case 'end-stage': {
      if (!m.stage) return fail('No game is running.');
      const name = STAGE_NAMES[m.stage.kind]; endStage(m, now); return { message: `${name} finished. Points are on the leaderboard.` };
    }
    case 'riddles': {
      if (!Array.isArray(b.riddles) || b.riddles.length < 1 || b.riddles.length > 8) return fail('Add between 1 and 8 riddles.');
      const fields = ['title', 'question', 'hint', 'answer'] as const;
      const bad = (b.riddles as Riddle[]).some((r) => !r || fields.some((k) => typeof r[k] !== 'string' || !r[k].trim() || r[k].length > (k === 'question' ? 1000 : 200)));
      if (bad) return fail('Fill in every riddle field. Questions can be 1000 characters; other fields 200.');
      if (m.stage?.kind === 'riddles') return fail('Finish the running riddle game before editing riddles.');
      m.riddles = (b.riddles as Riddle[]).map((r) => ({ title: r.title.trim(), question: r.question.trim(), hint: r.hint.trim(), answer: normaliseAnswer(r.answer) }));
      return { message: 'Riddles saved.' };
    }
    case 'points': {
      const t = team(b.teamId); const n = Number(b.delta);
      if (!t || !Number.isInteger(n) || Math.abs(n) > 10) return fail('Choose a team and an adjustment from −10 to 10.');
      addPoints(t, n); log(m, `Organiser ${n > 0 ? 'added' : 'removed'} ${Math.abs(n)} pt for ${t.name}`, now);
      return { message: `${t.name}: ${t.points} pts.` };
    }
    case 'blackout': return blackout(m, now);
    case 'grant': {
      const t = team(b.teamId); const kind = b.kind as AbilityKind; const n = Number(b.delta);
      if (!t || !['jam', 'shield', 'reveal'].includes(kind) || ![1, -1].includes(n)) return fail('Choose a team and an ability.');
      t.abilities[kind] = Math.max(0, t.abilities[kind] + n);
      log(m, `Organiser ${n > 0 ? 'gave' : 'took'} ${kind} ${n > 0 ? 'to' : 'from'} ${t.name}`, now); return { message: 'Abilities updated.' };
    }
    case 'winner': {
      const t = team(b.teamId);
      if (!t?.readyAt) return fail('Only a team that has verified the number can win.');
      if (m.winner) return fail('A winner is already confirmed.');
      m.winner = t.id; m.phase = 'ended'; if (m.stage) endStage(m, now);
      log(m, `Winning call confirmed: ${t.name}`, now); return { message: `${t.name} wins BLACKOUT.` };
    }
    case 'end': {
      if (m.phase === 'ended') return fail('The round has already finished.');
      if (m.stage) endStage(m, now);
      m.phase = 'ended'; log(m, 'Round ended by the organiser', now); return { message: 'Round ended.' };
    }
    default: return fail('Unknown organiser action.');
  }
}

function startStage(m: Mission, rawKind: unknown, rawPairs: unknown, now: number): Outcome {
  if (m.phase !== 'games') return fail(m.phase === 'lobby' ? 'Start the round first.' : 'Games are over once BLACKOUT is triggered.');
  if (m.pausedAt) return fail('Resume the round before switching games.');
  const kind = rawKind as StageKind;
  if (!['riddles', 'sea', 'rocket'].includes(kind)) return fail('Choose a game.');
  let pairs: [string, string][] = [];
  if (kind !== 'riddles') {
    if (!Array.isArray(rawPairs) || rawPairs.length < 1) return fail('Pair up at least two teams.');
    const seen = new Set<string>();
    for (const p of rawPairs) {
      if (!Array.isArray(p) || p.length !== 2 || p[0] === p[1]) return fail('Each duel needs two different teams.');
      for (const id of p) {
        if (typeof id !== 'string' || !m.teams.some((t) => t.id === id)) return fail('One of the paired teams no longer exists.');
        if (seen.has(id)) return fail('A team can only be in one duel per game.');
        seen.add(id);
      }
      pairs.push([p[0], p[1]]);
    }
  }
  const previous = m.stage ? STAGE_NAMES[m.stage.kind] : null;
  if (m.stage) endStage(m, now);
  const stage: Stage = { id: crypto.randomUUID(), kind, number: m.stages.length + 1, status: 'live', startedAt: now, endedAt: null };
  if (kind === 'riddles') { stage.riddles = structuredClone(m.riddles); stage.solves = []; }
  if (kind === 'sea') stage.sea = pairs.map(([a, b]) => newSeaDuel(crypto.randomUUID(), a, b, coin()));
  if (kind === 'rocket') stage.rocket = pairs.map(([a, b]) => newRocketDuel(crypto.randomUUID(), a, b, coin(), now, seed()));
  m.stage = stage;
  log(m, `Game ${stage.number}: ${STAGE_NAMES[kind]} started` + (previous ? ` (replacing ${previous})` : ''), now);
  return { message: `${STAGE_NAMES[kind]} is live on every team’s screen.` };
}

function endStage(m: Mission, now: number) {
  const s = m.stage; if (!s) return;
  s.status = 'done'; s.endedAt = now;
  m.stages.unshift(s); m.stage = null;
  log(m, `${STAGE_NAMES[s.kind]} finished`, now);
}

// ---------- leaderboard & abilities ----------
export function leaderboard(m: Mission) {
  const sorted = [...m.teams].sort((a, b) => b.points - a.points || a.joinedAt - b.joinedAt);
  let rank = 0, prev = -1;
  return sorted.map((t, i) => {
    if (t.points !== prev) { rank = i + 1; prev = t.points; }
    return { id: t.id, name: t.name, points: t.points, rank };
  });
}

function blackout(m: Mission, now: number): Outcome {
  if (m.phase !== 'games') return fail(m.phase === 'lobby' ? 'Start the round before triggering BLACKOUT.' : 'BLACKOUT has already happened.');
  if (m.stage) endStage(m, now);
  m.phase = 'hunt';
  if (!m.awarded) {
    for (const row of leaderboard(m)) {
      if (row.points <= 0) continue;
      const awards = RANK_AWARDS[row.rank]; if (!awards) continue;
      const t = m.teams.find((x) => x.id === row.id)!;
      for (const a of awards) t.abilities[a] += 1;
      log(m, `${t.name} (rank ${row.rank}) earned ${awards.join(' + ')}`, now);
    }
    m.awarded = true;
  }
  log(m, 'BLACKOUT triggered. The QR hunt is open.', now);
  return { message: 'BLACKOUT is live. Abilities have been handed out.' };
}

// ---------- players ----------
export function playerAction(m: Mission, t: Team, action: string, b: Record<string, unknown>, now = Date.now()): Outcome {
  const closed = closedReason(m, now);
  if (closed) return fail(closed, 409);

  if (action === 'scan' || action === 'decode' || action === 'ability') {
    if (m.phase !== 'hunt') return fail('The QR hunt opens when the organiser triggers BLACKOUT.', 409);
    if (action === 'ability') return useAbility(m, t, b.kind, b.target, now);
    if (t.jammedUntil > now) return fail(`Your team is jammed for ${Math.ceil((t.jammedUntil - now) / 1000)} more seconds.`, 423);
    if (action === 'scan') {
      const token = String(b.token ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const i = m.qr.indexOf(token);
      if (i < 0) return fail('That code isn’t one of this event’s QR cards. Check you scanned a BLACKOUT card.');
      if (t.clues.includes(i)) return { message: `You already have ${FRAGMENTS[i].name}.` };
      t.clues.push(i); log(m, `${t.name} recovered ${FRAGMENTS[i].name}`, now);
      return { message: `${FRAGMENTS[i].name} recovered.` };
    }
    if (t.clues.length < 3) return fail('Recover all three fragments first.');
    if (t.readyAt) return { message: 'Your number is already verified. Make the call.' };
    if (now - t.lastTry < 2000) return fail('Wait a moment before trying again.', 429);
    t.lastTry = now;
    if (String(b.number ?? '').replace(/\D/g, '') !== m.phone) return fail('That number doesn’t connect. Check the order of the fragments.');
    t.readyAt = now; log(m, `${t.name} verified the number`, now);
    return { message: m.practice ? 'Number verified. In practice mode, the organiser simulates the call.' : 'Number verified. Call now and say your team name.' };
  }

  if (m.phase !== 'games') return fail('The games have stopped. Follow the QR hunt.', 409);
  const s = m.stage;
  if (!s) return fail('Waiting for the organiser to start the next game.', 409);

  if (s.kind === 'riddles' && (action === 'answer' || action === 'hint')) {
    const i = Number(b.index); const r = s.riddles?.[i];
    if (!r) return fail('Unknown riddle.');
    if (s.solves!.some((x) => x.team === t.id && x.riddle === i)) return { message: 'Already solved.' };
    if (now - t.lastTry < 2500) return fail('Wait a couple of seconds before trying again.', 429);
    t.lastTry = now;
    if (action === 'hint') {
      t.hints += 1; addPoints(t, -HINT_COST);
      log(m, `${t.name} used a hint on “${r.title}”`, now);
      return { message: `Hint: ${r.hint} (−${HINT_COST} pt)` };
    }
    if (normaliseAnswer(b.answer) !== r.answer) return fail('Not quite. Try again.');
    const first = !s.solves!.some((x) => x.riddle === i);
    s.solves!.push({ team: t.id, riddle: i, at: now });
    addPoints(t, RIDDLE_POINTS + (first ? FIRST_SOLVE_BONUS : 0));
    log(m, `${t.name} solved “${r.title}”${first ? ' first' : ''}`, now);
    return { message: first ? `Correct, and first! +${RIDDLE_POINTS + FIRST_SOLVE_BONUS} pts` : `Correct! +${RIDDLE_POINTS} pts` };
  }

  if (s.kind === 'sea' && (action === 'sea-deploy' || action === 'sea-fire')) {
    const g = s.sea!.find((d) => d.teams.includes(t.id));
    if (!g) return fail('Your team is sitting out this game.');
    if (action === 'sea-deploy') {
      const r = seaDeploy(g, t.id, b.fleet, now);
      if (r.started) log(m, `Sea Battle: ${nameOf(m)(g.teams[0])} vs ${nameOf(m)(g.teams[1])} begins`, now);
      return r.error ? fail(r.error) : { message: r.message };
    }
    const r = seaFire(g, t.id, b.cell, now);
    if (r.error) return fail(r.error);
    if (r.won) { addPoints(t, SEA_WIN_POINTS); log(m, `${t.name} won Sea Battle (+${SEA_WIN_POINTS})`, now); }
    return { message: r.message };
  }

  if (s.kind === 'rocket' && action === 'rocket') {
    const g = s.rocket!.find((d) => d.teams.includes(t.id));
    if (!g) return fail('Your team is sitting out this game.');
    const r = rocketSubmit(g, t.id, { kick: b.kick, keep: b.keep }, now, seed());
    if (r.error) return fail(r.error);
    if (r.resolved) settleRocket(m, g, now);
    return { message: r.message };
  }

  return fail(`That move isn’t part of ${STAGE_NAMES[s.kind]}.`);
}

function settleRocket(m: Mission, g: NonNullable<Stage['rocket']>[number], now: number) {
  if (!g.finishedAt) return;
  const [a, b] = g.teams.map((id) => m.teams.find((t) => t.id === id)!);
  if (g.draw) { addPoints(a, ROCKET_DRAW_POINTS); addPoints(b, ROCKET_DRAW_POINTS); log(m, `Rocket Shootout: ${a.name} and ${b.name} drew`, now); }
  else if (g.winner) { const w = g.winner === a.id ? a : b; addPoints(w, ROCKET_WIN_POINTS); log(m, `${w.name} won Rocket Shootout (+${ROCKET_WIN_POINTS})`, now); }
}

function useAbility(m: Mission, t: Team, rawKind: unknown, target: unknown, now: number): Outcome {
  const kind = rawKind as AbilityKind;
  if (!['jam', 'shield', 'reveal'].includes(kind)) return fail('Unknown ability.');
  if (t.abilities[kind] < 1) return fail('Your team doesn’t have that ability.');
  if (kind === 'shield') {
    if (t.shield) return fail('Your shield is already up.');
    t.abilities.shield -= 1; t.shield = true; log(m, `${t.name} raised a shield`, now);
    return { message: 'Shield up. It blocks the next Jam aimed at your team.' };
  }
  if (kind === 'reveal') {
    const missing = FRAGMENTS.findIndex((_, i) => !t.clues.includes(i));
    if (missing < 0) return fail('You already have all three fragments.');
    t.abilities.reveal -= 1; t.clues.push(missing); t.revealed.push(missing);
    log(m, `${t.name} used Reveal and got ${FRAGMENTS[missing].name}`, now);
    return { message: `${FRAGMENTS[missing].name} revealed. Its digits are in your fragments.` };
  }
  const victim = m.teams.find((x) => x.id === target);
  if (!victim || victim.id === t.id) return fail('Choose another team to jam.');
  if (victim.readyAt) return fail(`${victim.name} has already verified the number. Jamming them won’t stop the call.`);
  if (victim.jammedUntil > now) return fail(`${victim.name} is already jammed.`);
  t.abilities.jam -= 1;
  if (victim.shield) {
    victim.shield = false; log(m, `${t.name} jammed ${victim.name}, but their shield held`, now);
    return { message: `${victim.name}’s shield blocked your Jam.` };
  }
  victim.jammedUntil = now + JAM_MS; log(m, `${t.name} jammed ${victim.name} for 45 s`, now);
  return { message: `${victim.name} is jammed for 45 seconds.` };
}

// Server-owned clocks: rocket turns that ran out of time.
export function advance(m: Mission, now = Date.now()): boolean {
  if (m.phase !== 'games' || m.pausedAt || !m.stage || m.stage.kind !== 'rocket') return false;
  let changed = false;
  for (const g of m.stage.rocket ?? []) {
    const before = g.kicks.length;
    if (rocketTimeouts(g, now, seed)) { changed = true; if (g.kicks.length > before) settleRocket(m, g, now); }
  }
  return changed;
}

// ---------- views ----------
export type StageSummary = { kind: StageKind; name: string; number: number; status: Stage['status'] };

export function stageSummary(s: Stage): StageSummary { return { kind: s.kind, name: STAGE_NAMES[s.kind], number: s.number, status: s.status }; }

export function playerView(m: Mission, t: Team, now = Date.now()) {
  const s = m.stage;
  const name = nameOf(m);
  let game: null | { kind: 'riddles'; riddles: { title: string; question: string; solved: boolean; solvedBy: number }[] }
    | { kind: 'sea'; sea: SeaView | null } | { kind: 'rocket'; rocket: RocketView | null } = null;
  if (s?.kind === 'riddles') game = { kind: 'riddles', riddles: s.riddles!.map((r, i) => ({ title: r.title, question: r.question, solved: s.solves!.some((x) => x.team === t.id && x.riddle === i), solvedBy: s.solves!.filter((x) => x.riddle === i).length })) };
  if (s?.kind === 'sea') { const g = s.sea!.find((d) => d.teams.includes(t.id)); game = { kind: 'sea', sea: g ? seaView(g, t.id, name) : null }; }
  if (s?.kind === 'rocket') { const g = s.rocket!.find((d) => d.teams.includes(t.id)); game = { kind: 'rocket', rocket: g ? rocketView(g, t.id, name, now) : null }; }
  return {
    event: { name: m.name, pin: m.pin, practice: m.practice },
    phase: m.phase,
    paused: !!m.pausedAt,
    left: timeLeft(m, now),
    serverNow: now,
    winner: m.winner ? name(m.winner) : null,
    stage: s ? { ...stageSummary(s), id: s.id } : null,
    game,
    team: {
      id: t.id, name: t.name, rejoin: t.rejoin, points: t.points, abilities: t.abilities, shield: t.shield,
      jammedFor: Math.max(0, Math.ceil((t.jammedUntil - now) / 1000)), readyAt: t.readyAt,
      clues: t.clues.map((i) => ({ index: i, name: FRAGMENTS[i].name, hint: FRAGMENTS[i].hint, digits: m.phone.slice(FRAGMENTS[i].start, FRAGMENTS[i].end), revealed: t.revealed.includes(i) })),
    },
    phone: t.readyAt ? m.phone : null,
    leaderboard: leaderboard(m),
    rivals: m.teams.filter((x) => x.id !== t.id).map((x) => ({ id: x.id, name: x.name, jammed: x.jammedUntil > now, ready: !!x.readyAt })),
    practiceTokens: m.practice && m.phase === 'hunt' ? m.qr : null,
  };
}

export function hostView(m: Mission, now = Date.now()) {
  const { hostKeyHash: _k, teams, ...rest } = m;
  return {
    ...rest,
    teams: teams.map(({ tokens, ...t }) => ({ ...t, devices: tokens.length, jammedFor: Math.max(0, Math.ceil((t.jammedUntil - now) / 1000)) })),
    left: timeLeft(m, now),
    serverNow: now,
    leaderboard: leaderboard(m),
    fragments: FRAGMENTS,
  };
}

export function screenView(m: Mission, now = Date.now()) {
  const name = nameOf(m);
  const s = m.stage;
  const duels = s?.sea?.map((g) => ({ a: name(g.teams[0]), b: name(g.teams[1]), status: g.winner ? `${name(g.winner)} won` : g.startedAt ? `${g.shots.length} shots fired` : `${Object.keys(g.fleets).length}/2 fleets ready` }))
    ?? s?.rocket?.map((g) => ({ a: name(g.teams[0]), b: name(g.teams[1]), status: g.winner ? `${name(g.winner)} won ${g.goals[g.winner]}–${g.goals[g.teams.find((x) => x !== g.winner)!]}` : g.draw ? 'Draw' : `${g.goals[g.teams[0]]} – ${g.goals[g.teams[1]]}` })) ?? [];
  return {
    event: { name: m.name, pin: m.pin, practice: m.practice },
    phase: m.phase, paused: !!m.pausedAt, left: timeLeft(m, now), serverNow: now,
    winner: m.winner ? name(m.winner) : null,
    stage: s ? stageSummary(s) : null,
    duels,
    riddles: s?.kind === 'riddles' ? s.riddles!.map((r, i) => ({ title: r.title, solvedBy: s.solves!.filter((x) => x.riddle === i).length })) : [],
    leaderboard: leaderboard(m),
    teamCount: m.teams.length,
    hunt: m.phase === 'hunt' || m.phase === 'ended' ? m.teams.map((t) => ({ name: t.name, fragments: t.clues.length, ready: !!t.readyAt, jammed: t.jammedUntil > now, shield: t.shield })) : [],
    feed: m.log.slice(0, 6),
  };
}
