// Shared shapes for a BLACKOUT mission. Everything here is plain JSON so a
// mission can be stored as one document and updated with compare-and-set.

export type AbilityKind = 'jam' | 'shield' | 'reveal';

export type Team = {
  id: string;
  name: string;
  rejoin: string;          // short code a second device types to join the same team
  tokens: string[];        // SHA-256 hashes of device session tokens
  joinedAt: number;
  points: number;
  clues: number[];         // indexes of recovered number fragments
  revealed: number[];      // fragments obtained with the Reveal ability
  readyAt: number | null;  // when the team verified the full number
  abilities: Record<AbilityKind, number>;
  shield: boolean;         // an active shield absorbs the next Jam
  jammedUntil: number;     // epoch ms; scanning and decoding are blocked until then
  lastTry: number;
  hints: number;
  /** Hint points owed when the hint was taken at 0 points; paid from the next riddle solve. */
  hintDebt?: number;
  /** Which coordinator this team calls (index into Mission.coordinators). Missing on older events: 0. */
  coord?: number;
  /** Bluff cards this team has already scanned (indexes into Mission.bluff). */
  bluffs?: number[];
  /** Why the team is locked: another team's Jam or a bluff card it scanned. */
  lockKind?: 'jam' | 'bluff';
};

export type Riddle = { title: string; question: string; hint: string; answer: string };

export type SeaShot = { by: string; cell: number; hit: boolean; sunk: boolean; at: number };
export type SeaDuel = {
  id: string;
  teams: [string, string];
  fleets: Record<string, number[][]>;
  shots: SeaShot[];
  turn: string;
  winner: string | null;
  startedAt: number | null;
  finishedAt: number | null;
};

export type RocketKick = { aim: number; power: number };       // degrees, 0..1
export type RocketKeep = { pos: number; dive: -1 | 0 | 1 };      // 0..1 along the goal, dive up/down/stay
export type RocketResult = { kick: RocketKick; keep: RocketKeep; outcome: 'goal' | 'save' | 'post' | 'wide' | 'short' };
export type RocketTurn = { attacker: string; kick: RocketKick | null; keep: RocketKeep | null; openedAt: number };
export type RocketDuel = {
  id: string;
  teams: [string, string];
  kicks: (RocketResult & { attacker: string; at: number })[];
  turn: RocketTurn | null;
  goals: Record<string, number>;
  winner: string | null;
  draw: boolean;
  finishedAt: number | null;
};

export type ReactionRound = {
  start: number;
  decoyAt: number | null;    // a red flash that punishes jumpy fingers
  goAt: number;              // the moment the light turns green
  closeAt: number;
  taps: { team: string; ms: number | null; at: number }[];   // ms null = false start
  scored: boolean;
};
export type ReactionGame = { rounds: ReactionRound[]; endsAt: number };

export type StageKind = 'riddles' | 'sea' | 'rocket' | 'reaction';
export type Stage = {
  id: string;
  kind: StageKind;
  number: number;            // 1, 2, 3… in the order the organiser ran them
  status: 'live' | 'done';
  startedAt: number;
  endedAt: number | null;
  riddles?: Riddle[];
  solves?: { team: string; riddle: number; at: number }[];
  /** Hints taken, one entry per team and riddle, so every phone of the team sees it and pays once. */
  hinted?: { team: string; riddle: number }[];
  sea?: SeaDuel[];
  rocket?: RocketDuel[];
  reaction?: ReactionGame;
};

export type Coordinator = { name: string; phone: string };

export type LogEntry = { at: number; text: string };

export type Mission = {
  id: string;
  pin: string;
  name: string;
  phone: string;             // first coordinator's number, kept for older events
  /** 1 to 5 coordinators. Each team rebuilds and calls its own coordinator's number. */
  coordinators?: Coordinator[];
  practice: boolean;
  hostKeyHash: string;
  finishedAt?: number | null; // when the round ended; the clock stops here (BO-18)
  removedTokens?: string[]; // device tokens of removed teams, so their phones can be told why
  cohostKeyHash?: string | null; // a helper's desk key: can confirm calls and adjust points, can't end the round
  createdAt: number;
  phase: 'lobby' | 'games' | 'hunt' | 'ended';
  duration: number;          // minutes for the whole round
  startedAt: number | null;
  pausedAt: number | null;
  teams: Team[];
  stage: Stage | null;
  stages: Stage[];           // finished stages, newest first
  riddles: Riddle[];         // the organiser's riddle set, used by riddle stages
  qr: string[];              // tokens printed on the real QR cards, one per fragment
  /** 'pairs': five 2-digit fragments plus bluff cards. Missing on older events: three fragments, no bluffs. */
  layout?: 'pairs';
  /** Tokens printed on the bluff cards. Scanning one locks the team for BLUFF_MS. */
  bluff?: string[];
  winner: string | null;
  log: LogEntry[];
  awarded: boolean;          // abilities have been handed out at BLACKOUT
};

export type Result<T = object> = ({ ok: true; message?: string } & T) | { ok: false; error: string; status?: number };
