import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, COHOST_ACTIONS, createMission, hostAction, hostView, joinTeam, playerAction, playerView, resultsView, screenView } from '../lib/rules/mission.ts';
import { newReactionGame, REACTION_CLOSE_MS } from '../lib/rules/reaction.ts';
import type { Team } from '../lib/rules/types.ts';

function setup(n: number, now = 5_000_000) {
  const m = createMission({ name: 'R', phone: '9876543210', duration: 60, practice: false, pin: '222222', hostKeyHash: 'k' }, now);
  const teams: Team[] = [];
  for (let i = 0; i < n; i++) { const r = joinTeam(m, `T${i}`, 'tok' + i, now); assert.ok('team' in r); teams.push(r.team); }
  hostAction(m, 'start', {}, now);
  return { m, teams, now };
}
const ok = (r: object) => assert.ok(!('error' in r), JSON.stringify(r));

test('reaction timeline: rounds in order, decoys before green, future rounds hidden', () => {
  let x = 0; const rnd = () => (x = (x * 9301 + 49297) % 233280) / 233280;
  const g = newReactionGame(1000, 6, rnd);
  assert.equal(g.rounds.length, 6);
  for (const [i, r] of g.rounds.entries()) {
    assert.ok(r.goAt > r.start && r.closeAt === r.goAt + REACTION_CLOSE_MS);
    if (r.decoyAt !== null) assert.ok(r.decoyAt > r.start && r.decoyAt + 650 < r.goAt, 'decoy must finish before green');
    if (i) assert.ok(r.start > g.rounds[i - 1].closeAt);
  }
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'stage', { kind: 'reaction', rounds: 4 }, now));
  const v = playerView(m, teams[0], now);
  assert.ok(v.game?.kind === 'reaction');
  assert.equal(v.game.reaction.timeline.length, 1, 'only the first round is known before play starts');
  const later = playerView(m, teams[0], m.stage!.reaction!.rounds[1].start + 10);
  assert.ok(later.game?.kind === 'reaction' && later.game.reaction.timeline.length === 3, 'current round plus the next');
  assert.equal(v.game.reaction.rounds, 4);
});

test('reaction scoring: fastest valid taps get 3/2/1, false starts and decoys score nothing', () => {
  const { m, teams, now } = setup(5);
  ok(hostAction(m, 'stage', { kind: 'reaction', rounds: 3 }, now));
  const r = m.stage!.reaction!.rounds[0];
  // T4 jumps the light by the server's clock; T3 says it tapped on the decoy.
  ok(playerAction(m, teams[4], 'react', { round: 0, ms: 50 }, r.goAt - 1000));
  ok(playerAction(m, teams[3], 'react', { round: 0, ms: 0, early: true }, r.goAt + 50));
  ok(playerAction(m, teams[0], 'react', { round: 0, ms: 240 }, r.goAt + 300));
  ok(playerAction(m, teams[1], 'react', { round: 0, ms: 180 }, r.goAt + 260));
  ok(playerAction(m, teams[2], 'react', { round: 0, ms: 160 }, r.goAt + 400));     // fastest real tap
  assert.match(String((playerAction(m, teams[0], 'react', { round: 0, ms: 200 }, r.goAt + 500) as { error: string }).error), /already tapped/);
  // A phone can't claim 150 ms when 4 s have passed on the server.
  ok(playerAction(m, teams[0], 'react', { round: 1, ms: 150 }, m.stage!.reaction!.rounds[1].goAt + 4000));
  assert.equal(m.stage!.reaction!.rounds[1].taps[0].ms, 3750, 'capped at the close plus grace, never the claim');
  assert.equal(advance(m, r.closeAt + 1000), false, 'not scored until the grace period ends');
  assert.equal(advance(m, r.closeAt + 1600), true);
  assert.deepEqual(teams.map((t) => t.points), [1, 2, 3, 0, 0]);
  const v = playerView(m, teams[3], r.closeAt + 1600);
  assert.ok(v.game?.kind === 'reaction');
  assert.equal(v.game.reaction.results[0].you, 'false');
  assert.deepEqual(v.game.reaction.results[0].top.map((x) => x.name), ['T2', 'T1', 'T0']);
});

test('reaction: a faked reaction time cannot win (BO-02)', () => {
  const { m, teams, now } = setup(3);
  ok(hostAction(m, 'stage', { kind: 'reaction', rounds: 3 }, now));
  const r = m.stage!.reaction!.rounds[0];
  // A script claims 20 ms: refused, not rounded up to the minimum.
  const cheat = playerAction(m, teams[0], 'react', { round: 0, ms: 20 }, r.goAt + 350) as { message: string };
  assert.match(cheat.message, /Too fast/);
  // A script that fires just before green, inside the old clock slack, is a false start.
  assert.match((playerAction(m, teams[1], 'react', { round: 0, ms: 150 }, r.goAt - 200) as { message: string }).message, /False start/);
  // A phone claiming 150 ms that the server saw arrive after 700 ms is held to 450 ms.
  ok(playerAction(m, teams[2], 'react', { round: 0, ms: 150 }, r.goAt + 700));
  assert.equal(r.taps.find((t) => t.team === teams[2].id)!.ms, 450);
  advance(m, r.closeAt + 1600);
  assert.deepEqual(teams.map((t) => t.points), [0, 0, 3], 'only the honest-looking tap scores');
});

test('reaction: pause shifts the timeline; ending early scores only closed rounds', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'stage', { kind: 'reaction', rounds: 3 }, now));
  const g = m.stage!.reaction!;
  const go0 = g.rounds[0].goAt;
  ok(hostAction(m, 'pause', {}, now + 1000));
  ok(hostAction(m, 'resume', {}, now + 11000));
  assert.equal(g.rounds[0].goAt, go0 + 10000);
  ok(playerAction(m, teams[0], 'react', { round: 0, ms: 300 }, g.rounds[0].goAt + 320));
  ok(playerAction(m, teams[1], 'react', { round: 1, ms: 300 }, g.rounds[1].goAt + 320));
  ok(hostAction(m, 'end-stage', {}, g.rounds[0].closeAt + 2000));
  assert.equal(teams[0].points, 3);
  assert.equal(teams[1].points, 0, 'round 2 never closed, so it scores nothing');
  assert.match(String((hostAction(m, 'stage', { kind: 'reaction', rounds: 12 }, now) as { error: string }).error), /between 3 and 10/);
});

test('results page and big screen expose no secrets; co-host actions are limited', () => {
  const { m, teams, now } = setup(2);
  m.cohostKeyHash = 'secret-cohost-hash';
  ok(hostAction(m, 'stage', { kind: 'reaction', rounds: 3 }, now));
  ok(hostAction(m, 'blackout', {}, now + 1000));
  const res = JSON.stringify(resultsView(m, now + 2000));
  for (const secret of [m.phone, m.qr[0], teams[0].rejoin, 'tok0', 'secret-cohost-hash']) assert.ok(!res.includes(secret), 'leaked ' + secret);
  const hv = JSON.stringify(hostView(m, now));
  assert.ok(!hv.includes('secret-cohost-hash') && hv.includes('"hasCohost":true'));
  assert.ok(!JSON.stringify(screenView(m, now)).includes(m.phone));
  for (const forbidden of ['end', 'blackout', 'stage', 'end-stage', 'remove', 'riddles', 'start']) assert.ok(!COHOST_ACTIONS.includes(forbidden));
  assert.ok(COHOST_ACTIONS.includes('winner') && COHOST_ACTIONS.includes('points'));
  assert.equal(resultsView(m, now).games[0].name, 'Reaction round');
});
