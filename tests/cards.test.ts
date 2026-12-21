import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLUFF_MS, cardsOf, createMission, hostAction, hostView, joinTeam, playerAction, playerView, resultsView, screenView } from '../lib/rules/mission.ts';
import type { Team } from '../lib/rules/types.ts';

function setup(practice = false, now = 1_000_000) {
  const m = createMission({ name: 'Cards', phone: '9876543210', duration: 60, practice, pin: '777777', hostKeyHash: 'k' }, now);
  const teams: Team[] = [];
  for (const n of ['Alpha', 'Bravo']) { const r = joinTeam(m, n, 'tok' + n, now); assert.ok('team' in r); teams.push(r.team); }
  hostAction(m, 'start', {}, now); hostAction(m, 'blackout', {}, now);
  return { m, teams, now };
}

test('new events have five 2-digit cards and two bluff cards, all with different codes', () => {
  const { m } = setup();
  assert.equal(m.layout, 'pairs');
  assert.equal(m.qr.length, 5); assert.equal(m.bluff!.length, 2);
  assert.equal(new Set([...m.qr, ...m.bluff!]).size, 7);
  const cards = cardsOf(m);
  assert.equal(cards.length, 7); assert.equal(cards.filter((c) => c.bluff).length, 2);
  assert.deepEqual(cards.map((c) => c.token), [...cards.map((c) => c.token)].sort(), 'printed in code order, so the bluffs sit anywhere');
});

test('five pairs rebuild the number; the view tells the phone to draw five 2-digit boxes', () => {
  const { m, teams: [a], now } = setup();
  for (const token of [...m.qr].reverse()) assert.ok(!('error' in playerAction(m, a, 'scan', { token }, now + 1)));
  const v = playerView(m, a, now + 2);
  assert.deepEqual(v.layout, [2, 2, 2, 2, 2]);
  assert.deepEqual(v.team.clues.map((c) => c.digits), ['10', '32', '54', '76', '98'], 'shown in the order found');
  assert.equal([...v.team.clues].sort((x, y) => x.index - y.index).map((c) => c.digits).join(''), '9876543210');
  assert.ok(!('error' in playerAction(m, a, 'decode', { number: '9876543210' }, now + 3000)));
});

test('a bluff card locks the team for 30 seconds, once per card', () => {
  const { m, teams: [a], now } = setup();
  const r = playerAction(m, a, 'scan', { token: m.bluff![0].toLowerCase() }, now) as { message: string };
  assert.match(r.message, /SPARK was a bluff card/);
  assert.equal(a.jammedUntil, now + BLUFF_MS);
  assert.equal(playerView(m, a, now + 1).team.lockKind, 'bluff');
  assert.equal(a.clues.length, 0, 'a bluff gives no fragment');
  const locked = playerAction(m, a, 'scan', { token: m.qr[0] }, now + 1000);
  assert.ok('error' in locked);
  const again = playerAction(m, a, 'scan', { token: m.bluff![0] }, now + BLUFF_MS + 1) as { message: string };
  assert.match(again.message, /already know/);
  assert.equal(a.jammedUntil, now + BLUFF_MS, 'no second penalty for the same card');
  assert.ok(!('error' in playerAction(m, a, 'scan', { token: m.qr[0] }, now + BLUFF_MS + 2)));
  assert.ok(resultsView(m, now).hunt.some((l) => /bluff card SPARK/.test(l.text)));
});

test('a jam after a bluff shows as a jam', () => {
  const { m, teams: [a, b], now } = setup();
  playerAction(m, a, 'scan', { token: m.bluff![1] }, now);
  b.abilities.jam = 1;
  playerAction(m, b, 'ability', { kind: 'jam', target: a.id }, now + BLUFF_MS + 5);
  assert.equal(playerView(m, a, now + BLUFF_MS + 6).team.lockKind, 'jam');
});

test('reveal works across five fragments; secrets stay off phones and screens', () => {
  const { m, teams: [a], now } = setup();
  a.abilities.reveal = 1;
  assert.ok(!('error' in playerAction(m, a, 'ability', { kind: 'reveal' }, now)));
  assert.equal(a.clues.length, 1);
  const pv = JSON.stringify(playerView(m, a, now));
  const sv = JSON.stringify(screenView(m, now));
  for (const t of [...m.qr, ...m.bluff!]) { assert.ok(!pv.includes(t)); assert.ok(!sv.includes(t)); }
  assert.equal(screenView(m, now).totalFragments, 5);
  assert.equal(hostView(m, now).cards.length, 7);
});

test('practice phones get a button for all seven cards, bluffs included', () => {
  const { m, teams: [a], now } = setup(true);
  assert.equal(playerView(m, a, now).practiceTokens!.length, 7);
});
