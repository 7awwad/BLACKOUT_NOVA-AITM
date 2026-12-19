import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMission, hostAction, hostView, joinTeam, playerAction, playerView, screenView } from '../lib/rules/mission.ts';
import type { Mission, Team } from '../lib/rules/types.ts';

const COORDS = [
  { name: 'Ayesha', phone: '9876543210' },
  { name: '', phone: '8765432109' },
  { name: 'Rahul', phone: '7654321098' },
];

function setup(n: number, now = 1_000_000) {
  const m = createMission({ name: 'Multi', coordinators: COORDS, duration: 60, practice: false, pin: '444444', hostKeyHash: 'k' }, now);
  const teams: Team[] = [];
  for (let i = 0; i < n; i++) {
    const r = joinTeam(m, `Team ${i + 1}`, 'tok' + i, now);
    assert.ok('team' in r); teams.push(r.team);
  }
  return { m, teams, now };
}
const huntOpen = (m: Mission, now: number) => { hostAction(m, 'start', {}, now); hostAction(m, 'blackout', {}, now); };

test('teams are spread evenly over the coordinators', () => {
  const { m, teams } = setup(7);
  assert.deepEqual(teams.map((t) => t.coord), [0, 1, 2, 0, 1, 2, 0]);
  assert.equal(m.phone, COORDS[0].phone, 'phone stays the first number for older code');
});

test('a team rebuilds and verifies only its own coordinator’s number', () => {
  const { m, teams, now } = setup(3);
  huntOpen(m, now);
  for (const token of m.qr) playerAction(m, teams[1], 'scan', { token }, now + 1);
  const clues = playerView(m, teams[1], now + 2).team.clues.sort((a, b) => a.index - b.index).map((c) => c.digits).join('');
  assert.equal(clues, COORDS[1].phone);
  const wrong = playerAction(m, teams[1], 'decode', { number: COORDS[0].phone }, now + 3);
  assert.ok('error' in wrong, 'another coordinator’s number must not verify');
  const right = playerAction(m, teams[1], 'decode', { number: COORDS[1].phone }, now + 6000) as { message: string };
  assert.match(right.message, /Call Coordinator 2/);
  const v = playerView(m, teams[1], now + 6001);
  assert.equal(v.phone, COORDS[1].phone);
  assert.equal(v.caller, 'Coordinator 2');
});

test('the desk sees every coordinator and each team’s assignment; screens see no numbers', () => {
  const { m, now } = setup(4);
  const hv = hostView(m, now);
  assert.deepEqual(hv.coordinatorList.map((c) => c.label), ['Ayesha', 'Coordinator 2', 'Rahul']);
  assert.deepEqual(hv.teams.map((t) => t.coord), [0, 1, 2, 0]);
  const sv = JSON.stringify(screenView(m, now));
  for (const c of COORDS) assert.ok(!sv.includes(c.phone));
});

test('events made before coordinators existed still work', () => {
  const now = 1_000_000;
  const m = createMission({ name: 'Old', phone: '9876543210', duration: 60, practice: false, pin: '555555', hostKeyHash: 'k' }, now);
  delete m.coordinators;
  const r = joinTeam(m, 'Legacy', 'tok', now);
  assert.ok('team' in r);
  delete r.team.coord;
  joinTeam(m, 'Second', 'tok2', now);
  huntOpen(m, now);
  for (const token of m.qr) playerAction(m, r.team, 'scan', { token }, now + 1);
  const ok = playerAction(m, r.team, 'decode', { number: '9876543210' }, now + 6000) as { message: string };
  assert.match(ok.message, /Call now/);
  assert.equal(playerView(m, r.team, now + 6001).caller, null);
});
