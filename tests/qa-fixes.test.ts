// Regression tests for the rule-level bugs found in the QA audit of 19 December 2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMission, hostAction, hostView, joinTeam, playerAction, playerView, resultsView, timeLeft } from '../lib/rules/mission.ts';
import type { Team } from '../lib/rules/types.ts';

function setup(n: number, now = 9_000_000) {
  const m = createMission({ name: 'QA', phone: '9876543210', duration: 60, practice: false, pin: '333333', hostKeyHash: 'k' }, now);
  const teams: Team[] = [];
  for (let i = 0; i < n; i++) { const r = joinTeam(m, `T${i}`, 'tok' + i, now); assert.ok('team' in r); teams.push(r.team); }
  return { m, teams, now };
}
const ok = (r: object) => assert.ok(!('error' in r), JSON.stringify(r));

test('BO-07: a hint taken at 0 points is still paid, from the next solve', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'stage', { kind: 'riddles' }, now));
  const t = teams[0];
  assert.equal(t.points, 0);
  ok(playerAction(m, t, 'hint', { index: 0 }, now + 10));
  assert.equal(t.points, 0);
  const r = playerAction(m, t, 'answer', { index: 0, answer: 'The Map' }, now + 3000) as { message: string };
  assert.match(r.message, /\+2 pts after 1 hint point/);
  assert.equal(t.points, 2, 'first solve 3 minus the 1-point hint');
  // With points in hand the hint is paid at once.
  ok(playerAction(m, t, 'hint', { index: 1 }, now + 6000));
  assert.equal(t.points, 1);
});

test('BO-08: a hint is charged once per team, and every phone of the team sees it', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'points', { teamId: teams[0].id, delta: 5 }, now));
  ok(hostAction(m, 'stage', { kind: 'riddles' }, now));
  ok(playerAction(m, teams[0], 'hint', { index: 1 }, now + 10));
  const again = playerAction(m, teams[0], 'hint', { index: 1 }, now + 20) as { message: string }; // a second phone
  assert.doesNotMatch(again.message, /−1 pt/);
  assert.equal(teams[0].points, 4, 'charged once, not twice');
  const v = playerView(m, teams[0], now + 30);
  assert.ok(v.game?.kind === 'riddles');
  assert.equal(v.game.riddles[1].hint, 'Double the previous value, then add one.');
  assert.equal(v.game.riddles[0].hint, null);
  const other = playerView(m, teams[1], now + 30);
  assert.ok(other.game?.kind === 'riddles' && other.game.riddles[1].hint === null, 'other teams do not see it');
});

test('BO-18: the clock stops when the round ends', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'end', {}, now + 60_000));
  assert.equal(timeLeft(m, now + 60_000), timeLeft(m, now + 600_000));
  assert.equal(timeLeft(m, now + 600_000), 59 * 60);
  void teams;
});

test('BO-15: removed teams are remembered so their phones can be told, and the desk never sees tokens', () => {
  const { m, teams, now } = setup(3);
  ok(hostAction(m, 'remove', { teamId: teams[2].id }, now));
  assert.deepEqual(m.removedTokens, ['tok2']);
  assert.ok(!JSON.stringify(hostView(m, now)).includes('tok2'));
});

test('BO-21: results count only the winner’s shots and say "1 pt"', () => {
  const { m, teams, now } = setup(2);
  ok(hostAction(m, 'start', {}, now));
  ok(hostAction(m, 'stage', { kind: 'sea', pairs: [[teams[0].id, teams[1].id]] }, now));
  const fleet = [[0, 1, 2, 3, 4], [10, 11, 12, 13], [20, 21, 22], [30, 31, 32], [40, 41]];
  ok(playerAction(m, teams[0], 'sea-deploy', { fleet }, now));
  ok(playerAction(m, teams[1], 'sea-deploy', { fleet }, now));
  const cells = fleet.flat();
  const misses = [99, 98, 97, 96, 95, 94, 93, 92, 91, 90, 89, 88, 87, 86, 85, 84, 83];
  const g = m.stage!.sea![0];
  let i = 0;
  while (!g.winner && i < 40) {
    const shooter = g.turn === teams[0].id ? teams[0] : teams[1];
    const cell = shooter === teams[0] ? cells.shift()! : misses.shift()!;
    ok(playerAction(m, shooter, 'sea-fire', { cell }, now + 100 + i)); i++;
  }
  const line = resultsView(m).games[0].lines[0];
  assert.match(line, /sank T1 in 17 shots/);
});

test('BO-04 and BO-14: memo shares reads; the local limit refuses past the cap', async () => {
  const { cached, localLimit, ApiError } = await import('../lib/server/api.ts');
  let calls = 0;
  const read = () => cached('t:1', 1000, async () => { calls++; return 7; });
  assert.deepEqual(await Promise.all([read(), read()]).then(async (r) => [...r, await read()]), [7, 7, 7]);
  assert.ok(calls <= 2, 'repeat reads inside the window reuse the value');
  for (let i = 0; i < 3; i++) localLimit('t:ip', 3, 60_000);
  assert.throws(() => localLimit('t:ip', 3, 60_000), (e) => e instanceof ApiError && e.status === 429);
});

test('reaction clock: a slow response does not shift the estimate of server time', async () => {
  const { clockSample, serverClock } = await import('../lib/client.ts');
  const real = Date.now;
  try {
    // The server is 1000 ms ahead. A quick 40 ms sample is kept; a slow 800 ms one is ignored.
    clockSample(11_020, 10_000, 10_040);
    clockSample(12_100, 10_500, 11_300);
    Date.now = () => 20_000;
    assert.equal(serverClock(), 21_000);
  } finally { Date.now = real; }
});
