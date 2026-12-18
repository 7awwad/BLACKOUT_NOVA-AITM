// Sea Battle: five hidden ships on a 10×10 grid, one shot per turn.
// Rules carried over from the original BLACKOUT build, which were already tested.
import type { SeaDuel, SeaShot } from './types.ts';

export const SEA_SIZE = 10;
export const SEA_SHIPS = [
  { name: 'Carrier', size: 5 },
  { name: 'Battleship', size: 4 },
  { name: 'Cruiser', size: 3 },
  { name: 'Submarine', size: 3 },
  { name: 'Destroyer', size: 2 },
];
export const SEA_WIN_POINTS = 3;

export type SeaView = {
  id: string;
  opponent: string;
  ownFleet: number[][] | null;
  opponentReady: boolean;
  shots: SeaShot[];
  incoming: SeaShot[];
  yourTurn: boolean;
  started: boolean;
  winner: string | null;
  won: boolean;
  remaining: number;
  opponentRemaining: number;
};

export function newSeaDuel(id: string, a: string, b: string, firstIsA: boolean): SeaDuel {
  return { id, teams: [a, b], fleets: {}, shots: [], turn: firstIsA ? a : b, winner: null, startedAt: null, finishedAt: null };
}

export function validFleet(fleet: unknown): fleet is number[][] {
  if (!Array.isArray(fleet) || fleet.length !== SEA_SHIPS.length) return false;
  const used = new Set<number>();
  return fleet.every((ship, i) => {
    if (!Array.isArray(ship) || ship.length !== SEA_SHIPS[i].size) return false;
    if (ship.some((c) => !Number.isInteger(c) || c < 0 || c >= SEA_SIZE * SEA_SIZE || used.has(c))) return false;
    const cells = [...ship].sort((a, b) => a - b);
    if (new Set(cells).size !== cells.length) return false;
    const row = Math.floor(cells[0] / SEA_SIZE);
    const horizontal = cells.every((c, n) => Math.floor(c / SEA_SIZE) === row && c === cells[0] + n);
    const vertical = cells.every((c, n) => c === cells[0] + n * SEA_SIZE);
    if (!horizontal && !vertical) return false;
    cells.forEach((c) => used.add(c));
    return true;
  });
}

export function randomFleet(random: () => number = Math.random): number[][] {
  const fleet: number[][] = [];
  const used = new Set<number>();
  for (const { size } of SEA_SHIPS) {
    let cells: number[];
    do {
      const vertical = random() < 0.5;
      const row = Math.floor(random() * (vertical ? SEA_SIZE - size + 1 : SEA_SIZE));
      const col = Math.floor(random() * (vertical ? SEA_SIZE : SEA_SIZE - size + 1));
      cells = Array.from({ length: size }, (_, i) => (row + (vertical ? i : 0)) * SEA_SIZE + col + (vertical ? 0 : i));
    } while (cells.some((c) => used.has(c)));
    fleet.push(cells);
    cells.forEach((c) => used.add(c));
  }
  return fleet;
}

export function seaView(g: SeaDuel, teamId: string, nameOf: (id: string) => string): SeaView {
  const opponentId = g.teams.find((id) => id !== teamId)!;
  const shots = g.shots.filter((s) => s.by === teamId);
  const incoming = g.shots.filter((s) => s.by !== teamId);
  return {
    id: g.id,
    opponent: nameOf(opponentId),
    ownFleet: g.fleets[teamId] ?? null,
    opponentReady: !!g.fleets[opponentId],
    shots,
    incoming,
    yourTurn: g.turn === teamId,
    started: g.startedAt !== null,
    winner: g.winner ? nameOf(g.winner) : null,
    won: g.winner === teamId,
    remaining: SEA_SHIPS.length - incoming.filter((s) => s.sunk).length,
    opponentRemaining: SEA_SHIPS.length - shots.filter((s) => s.sunk).length,
  };
}

export function seaDeploy(g: SeaDuel, teamId: string, fleet: unknown, now: number): { error?: string; message?: string; started?: boolean } {
  if (g.winner) return { error: 'This battle has finished.' };
  if (g.fleets[teamId]) return { error: 'Your fleet is already locked.' };
  if (!validFleet(fleet)) return { error: 'Place all five ships in straight lines inside the grid, with no overlaps.' };
  g.fleets[teamId] = fleet.map((s) => [...s]);
  const opponent = g.teams.find((id) => id !== teamId)!;
  if (g.fleets[opponent]) {
    g.startedAt = now;
    return { message: 'Both fleets are locked. The battle has started.', started: true };
  }
  return { message: 'Fleet locked. Waiting for the other team.' };
}

export function seaFire(g: SeaDuel, teamId: string, cell: unknown, now: number): { error?: string; message?: string; won?: boolean } {
  if (g.winner) return { error: 'This battle has finished.' };
  const opponent = g.teams.find((id) => id !== teamId)!;
  if (!g.startedAt || !g.fleets[teamId] || !g.fleets[opponent]) return { error: 'Both teams must lock their fleets first.' };
  if (g.turn !== teamId) return { error: 'It’s the other team’s turn.' };
  if (!Number.isInteger(cell) || (cell as number) < 0 || (cell as number) >= SEA_SIZE * SEA_SIZE) return { error: 'Choose a square on the grid.' };
  const c = cell as number;
  if (g.shots.some((s) => s.by === teamId && s.cell === c)) return { error: 'You already fired at that square.' };
  const ship = g.fleets[opponent].find((s) => s.includes(c));
  const hits = new Set(g.shots.filter((s) => s.by === teamId && s.hit).map((s) => s.cell));
  hits.add(c);
  const sunk = !!ship && ship.every((x) => hits.has(x));
  g.shots.push({ by: teamId, cell: c, hit: !!ship, sunk, at: now });
  g.turn = opponent; // every shot passes the turn, hit or miss
  if (g.fleets[opponent].every((s) => s.every((x) => hits.has(x)))) {
    g.winner = teamId;
    g.finishedAt = now;
    return { message: 'Enemy fleet destroyed. You win Sea Battle.', won: true };
  }
  return { message: sunk ? 'Sunk! Turn passes to the other team.' : ship ? 'Hit! Turn passes to the other team.' : 'Miss. Turn passes to the other team.' };
}
