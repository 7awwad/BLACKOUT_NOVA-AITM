import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, createMission, hostAction, joinTeam, leaderboard, playerAction, playerView, rejoinTeam, screenView, hostView, FRAGMENTS, JAM_MS } from '../lib/rules/mission.ts';
import { randomFleet, SEA_SHIPS } from '../lib/rules/sea.ts';
import { simulate, TURN_MS, REGULATION } from '../lib/rules/rocket.ts';
import type { Mission, Team } from '../lib/rules/types.ts';

function setup(n = 4, now = 1_000_000) {
  const m = createMission({ name: 'Test', phone: '9876543210', duration: 60, practice: false, pin: '123456', hostKeyHash: 'k' }, now);
  const teams: Team[] = [];
  for (let i = 0; i < n; i++) {
    const r = joinTeam(m, `Team ${i + 1}`, 'tok' + i, now);
    assert.ok('team' in r); teams.push(r.team);
  }
  return { m, teams, now };
}
const ok = (r: object) => assert.ok(!('error' in r), JSON.stringify(r));
const err = (r: object, re?: RegExp) => { assert.ok('error' in r, 'expected an error'); if (re) assert.match((r as { error: string }).error, re); };

test('joining: names are unique, codes rejoin the same team, registration closes at BLACKOUT', () => {
  const { m, teams, now } = setup(2);
  err(joinTeam(m, 'team 1', 'x', now), /already has that name/);
  err(joinTeam(m, ' a ', 'x', now), /at least 2/);
  const back = rejoinTeam(m, teams[0].rejoin.toLowerCase(), 'second-device');
  assert.ok('team' in back && back.team.id === teams[0].id);
  assert.equal(teams[0].tokens.length, 2);
  err(rejoinTeam(m, 'ZZZZZ', 'x'), /doesn’t match/);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'blackout', {}, now));
  err(joinTeam(m, 'Late', 'y', now), /closed/);
});

test('the round needs two teams, and games need the round running', () => {
  const { m, now } = setup(1);
  err(hostAction(m, 'start', {}, now), /two teams/);
  err(hostAction(m, 'stage', { kind: 'riddles' }, now), /Start the round/);
});

test('riddles: points, first-solve bonus, hint cost, no answers sent to players', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'stage', { kind: 'riddles' }, now));
  const v = playerView(m, teams[0], now);
  assert.equal(v.game?.kind, 'riddles');
  assert.ok(!JSON.stringify(v).includes('footsteps'), 'answer leaked');
  err(playerAction(m, teams[0], 'answer', { index: 0, answer: 'globe' }, now), /Not quite/);
  err(playerAction(m, teams[0], 'answer', { index: 0, answer: 'A Map.' }, now + 1000), /couple of seconds/);
  ok(playerAction(m, teams[0], 'answer', { index: 0, answer: 'A Map.' }, now + 3000));
  assert.equal(teams[0].points, 3);
  ok(playerAction(m, teams[1], 'answer', { index: 0, answer: 'map' }, now + 3000));
  assert.equal(teams[1].points, 2);
  ok(playerAction(m, teams[1], 'hint', { index: 1 }, now + 6000));
  assert.equal(teams[1].points, 1);
});

test('sea battle: full duel, winner gets 3 points, the loser’s fleet stays private', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'stage', { kind: 'sea', pairs: [[teams[0].id, teams[1].id]] }, now));
  const fleets = [randomFleet(), randomFleet()];
  err(playerAction(m, teams[0], 'sea-deploy', { fleet: [[0, 1]] }, now), /five ships/);
  ok(playerAction(m, teams[0], 'sea-deploy', { fleet: fleets[0] }, now));
  ok(playerAction(m, teams[1], 'sea-deploy', { fleet: fleets[1] }, now));
  const view = playerView(m, teams[0], now);
  assert.ok(view.game?.kind === 'sea' && view.game.sea);
  assert.ok(!JSON.stringify(view).includes(JSON.stringify(fleets[1])), 'enemy fleet leaked');
  const g = m.stage!.sea![0];
  const targets: Record<string, number[]> = { [teams[0].id]: fleets[1].flat(), [teams[1].id]: [] };
  for (let c = 0; c < 100; c++) if (!fleets[0].flat().includes(c)) targets[teams[1].id].push(c);
  let t = now;
  while (!g.winner) {
    const shooter = teams.find((x) => x.id === g.turn)!;
    ok(playerAction(m, shooter, 'sea-fire', { cell: targets[shooter.id].shift() }, ++t));
  }
  assert.equal(g.winner, teams[0].id);
  assert.equal(teams[0].points, 3);
  assert.equal(SEA_SHIPS.length, 5);
});

test('switching games ends the live one and every player sees the new game', () => {
  const { m, teams, now } = setup(4);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'stage', { kind: 'sea', pairs: [[teams[0].id, teams[1].id], [teams[2].id, teams[3].id]] }, now));
  ok(hostAction(m, 'stage', { kind: 'rocket', pairs: [[teams[0].id, teams[2].id]] }, now + 5));
  assert.equal(m.stages[0].kind, 'sea');
  assert.equal(m.stages[0].status, 'done');
  for (const t of teams) assert.equal(playerView(m, t, now).stage?.kind, 'rocket');
  const benched = playerView(m, teams[1], now);
  assert.ok(benched.game?.kind === 'rocket' && benched.game.rocket === null);
  err(playerAction(m, teams[1], 'rocket', { kick: { aim: 0, power: 1 } }, now), /sitting out/);
  err(hostAction(m, 'stage', { kind: 'sea', pairs: [[teams[0].id, teams[0].id]] }, now), /two different/);
  err(hostAction(m, 'stage', { kind: 'sea', pairs: [[teams[0].id, teams[1].id], [teams[1].id, teams[2].id]] }, now), /one duel/);
});

test('rocket shootout: secret choices, deterministic replay, early finish and points', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'stage', { kind: 'rocket', pairs: [[teams[0].id, teams[1].id]] }, now));
  const g = m.stage!.rocket![0];
  let t = now;
  // The attacker always scores into the far corner while the keeper dives the wrong way,
  // except team B, whose keeper never moves and kicks wide.
  while (!g.winner && !g.draw) {
    const att = teams.find((x) => x.id === g.turn!.attacker)!;
    const def = teams.find((x) => x !== att)!;
    const strong = att === teams[0];
    ok(playerAction(m, att, 'rocket', { kick: strong ? { aim: 11, power: 0.6 } : { aim: 16, power: 1 } }, ++t));
    const v = playerView(m, def, t);
    assert.ok(v.game?.kind === 'rocket' && v.game.rocket);
    assert.ok(!JSON.stringify(v).includes('"aim":11') || g.kicks.length > 0, 'kick leaked before the keeper chose');
    ok(playerAction(m, def, 'rocket', { keep: { pos: 0.5, dive: -1 } }, ++t));
  }
  assert.equal(g.winner, teams[0].id);
  assert.ok(g.kicks.length < REGULATION * 2, 'should finish early once it is decided');
  assert.equal(teams[0].points, 3);
  const last = g.kicks.at(-1)! as typeof g.kicks[number] & { seed: number };
  assert.equal(simulate(last.kick, last.keep, last.seed).outcome, last.outcome);
});

test('rocket turns time out with default choices, and pause stops the clock', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'stage', { kind: 'rocket', pairs: [[teams[0].id, teams[1].id]] }, now));
  const g = m.stage!.rocket![0];
  ok(hostAction(m, 'pause', {}, now + 1000));
  assert.equal(advance(m, now + TURN_MS * 3), false);
  ok(hostAction(m, 'resume', {}, now + TURN_MS * 3));
  assert.equal(advance(m, now + TURN_MS * 3 + 500), false);
  assert.equal(advance(m, now + TURN_MS * 4 + 2000), true);
  assert.equal(g.kicks.length, 1);
});

test('BLACKOUT hands out abilities by rank, ties share a rank, zero points earn nothing', () => {
  const { m, teams, now } = setup(5);
  ok(hostAction(m, 'start', {}, now));
  teams[0].points = 6; teams[1].points = 6; teams[2].points = 3; teams[3].points = 1; teams[4].points = 0;
  ok(hostAction(m, 'blackout', {}, now));
  assert.deepEqual(leaderboard(m).map((r) => r.rank), [1, 1, 3, 4, 5]);
  assert.deepEqual(teams[0].abilities, { jam: 1, shield: 0, reveal: 1 });
  assert.deepEqual(teams[1].abilities, { jam: 1, shield: 0, reveal: 1 });
  assert.deepEqual(teams[2].abilities, { jam: 0, shield: 1, reveal: 0 });
  assert.deepEqual(teams[3].abilities, { jam: 0, shield: 0, reveal: 0 });
  assert.equal(m.phase, 'hunt');
  err(hostAction(m, 'blackout', {}, now), /already/);
});

test('hunt (older three-card events): scanning, jam blocks scanning, shields absorb a jam, reveal gives a fragment, then the call', () => {
  const { m, teams, now } = setup(3);
  // Events made before 22 December 2026 have three cards and no bluffs.
  delete m.layout; delete m.bluff; m.qr = m.qr.slice(0, 3);
  ok(hostAction(m, 'start', {}, now));
  teams[0].points = 5; teams[1].points = 3; teams[2].points = 1;
  ok(hostAction(m, 'blackout', {}, now));
  const [a, b, c] = teams;
  err(playerAction(m, b, 'scan', { token: 'NOPE' }, now), /isn’t one/);
  ok(playerAction(m, b, 'scan', { token: m.qr[1].toLowerCase() }, now));
  assert.deepEqual(b.clues, [1]);
  // c raises its shield (rank 3), a jams c: shield absorbs it.
  ok(playerAction(m, c, 'ability', { kind: 'shield' }, now));
  ok(playerAction(m, a, 'ability', { kind: 'jam', target: c.id }, now));
  assert.equal(c.shield, false); assert.equal(c.jammedUntil, 0);
  // b jams a: a is locked out of scanning for 45 s.
  ok(playerAction(m, b, 'ability', { kind: 'jam', target: a.id }, now));
  err(playerAction(m, a, 'scan', { token: m.qr[0] }, now + 1000), /jammed/);
  ok(playerAction(m, a, 'scan', { token: m.qr[0] }, now + JAM_MS + 1));
  // a reveals a fragment instead of finding its card.
  ok(playerAction(m, a, 'ability', { kind: 'reveal' }, now + JAM_MS + 2));
  ok(playerAction(m, a, 'scan', { token: m.qr[2] }, now + JAM_MS + 3));
  assert.equal(a.clues.length, 3);
  err(playerAction(m, a, 'ability', { kind: 'reveal' }, now + JAM_MS + 4), /doesn’t have/);
  err(playerAction(m, a, 'decode', { number: '0000000000' }, now + JAM_MS + 5), /doesn’t connect/);
  ok(playerAction(m, a, 'decode', { number: '987 654 3210' }, now + JAM_MS + 9000));
  assert.ok(a.readyAt);
  assert.equal(playerView(m, a, now + JAM_MS + 9000).phone, '9876543210');
  assert.equal(playerView(m, b, now).phone, null);
  err(hostAction(m, 'winner', { teamId: b.id }, now), /verified/);
  ok(hostAction(m, 'winner', { teamId: a.id }, now));
  assert.equal(m.phase, 'ended');
  err(playerAction(m, b, 'scan', { token: m.qr[0] }, now), /finished/);
});

test('views never expose secrets', () => {
  const { m, teams, now } = setup(2);
  const hv = JSON.stringify(hostView(m, now));
  assert.ok(!hv.includes('hostKeyHash') && !hv.includes('tok0'));
  const sv = JSON.stringify(screenView(m, now));
  assert.ok(!sv.includes(m.qr[0]) && !sv.includes(m.phone) && !sv.includes(teams[0].rejoin));
  const pv = JSON.stringify(playerView(m, teams[0], now));
  assert.ok(!pv.includes(m.qr[0]) && !pv.includes(m.bluff![0]) && !pv.includes(m.phone) && !pv.includes(teams[1].rejoin) && !pv.includes('tok'));
  assert.equal(FRAGMENTS.length, 3);
});

test('pause freezes the clock and shifts jams; extend adds time', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'blackout', {}, now));
  teams[0].jammedUntil = now + 10000;
  ok(hostAction(m, 'pause', {}, now + 5000));
  err(playerAction(m, teams[1], 'scan', { token: m.qr[0] }, now + 6000), /paused/);
  ok(hostAction(m, 'resume', {}, now + 65000));
  assert.equal(teams[0].jammedUntil, now + 70000);
  const before = (m as Mission).duration;
  ok(hostAction(m, 'extend', { minutes: 5 }, now));
  assert.equal(m.duration, before + 5);
});
