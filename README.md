# BLACKOUT Event

Built by [Jawwad Nagarmat](https://github.com/7awwad).

A live team game for college events. Teams join on their phones with a PIN, battle through mini games the organiser picks, and climb a leaderboard. Then the organiser cuts the power. Games stop on every screen, the top teams get abilities, and everyone races to find five QR cards hidden around the venue (two more are bluffs that lock a team’s scanner for 30 seconds), rebuild their coordinator’s phone number two digits at a time and make the first call. Each printed card has its own QR style and card shape.

An event can have 1 to 5 coordinators. Teams are split evenly between them, and the same QR cards give each team the digits of its own coordinator’s number, so calls are spread out and no line gets jammed. The organiser’s desk shows who calls whom and the order in which teams verified their number.

## How a round runs

1. **Host:** open `/host`, create an event (or a practice event with a dummy number), and put the big screen (`/screen/<PIN>`) on the projector.
2. **Join:** teams go to `/play`, type the 6-digit PIN and pick a team name. Teammates add more phones with the team’s 5-character team code.
3. **Games:** from the desk, choose a game and who plays whom, then start it. Every phone switches at once. Switch again whenever you like; the running game finishes first.
4. **BLACKOUT:** the desk’s red button stops all games, hands out abilities from the leaderboard and opens the hunt.
5. **Hunt:** teams scan the three printed QR cards inside the game (or type the 6-character code under each card), put the digits in order and verify the number. Then they call.
6. **Winner:** the organiser checks the call log and confirms the first correct caller.
7. **Results:** share `/results/<PIN>`: the winner, final standings, a line for every game and the hunt timeline. Players get a link to it from their finale screen.

### Co-host desk

From the desk’s Links panel, create a co-host link for a helper. A co-host can confirm calls, adjust points and abilities, rename teams and pause or extend the clock. They can’t start games, trigger BLACKOUT or end the round, and the server enforces that, not just the buttons. The link is shown once; making a new one or turning it off cuts the old one.

### Big screen

The screen has a **Turn sound on** button (browsers need one click before a page can play sound). With sound on, it plays a power-down at BLACKOUT, a chime for each new game, a horn for every Rocket goal, the Reaction round lights, a ticking last minute and a fanfare for the winner. The sound is synthesised in the browser, so there are no audio files.

### Live updates

Every desk, phone and screen checks a tiny version number about once a second and only downloads the full state when it changed, so a game switch reaches every phone in about a second without a websocket service. Hidden tabs check five times less often, and nothing polls once the event has ended. Each server instance shares one version read across all the phones it serves for 0.4 seconds, which keeps database commands low.

For an event with many phones, move Upstash from the free plan (500,000 commands a month) to pay-as-you-go before the day.

## Mini games

| Game | Format | Points |
| --- | --- | --- |
| Riddle & logic | Every team plays the organiser’s riddles at once | 2 per solve, +1 for solving first, −1 per hint |
| Sea Battle | Two teams, five hidden ships each, one shot per turn | 3 for the winner |
| Rocket Shootout | Car-football penalties. The striker picks aim and boost, the keeper picks a position and a dive, both in secret. Five kicks each, then sudden death | 3 for the winner, 1 each for a draw |
| Reaction round | Every team at once. Tap when the light turns green; a red flash is a trap. 3 to 10 rounds | 3, 2 and 1 for the fastest three each round |

Rocket Shootout runs one deterministic simulation on the server when both teams have chosen. Every phone replays the same kick by running the same code. A turn that times out after 30 seconds is played with safe defaults, so a duel never stalls.

The Reaction round’s timing is set by the server, so every phone and the big screen turn green together. Each phone times its own tap from the moment it showed green, but the server only accepts that reading within 250 ms of what it saw itself. Taps that reach the server before green are false starts, and anything faster than 130 ms is refused as too fast; neither scores for that round.

## Abilities

At BLACKOUT, positions on the leaderboard pay out (tied teams share a place; teams on 0 points get nothing):

| Place | Abilities |
| --- | --- |
| 1st | Reveal + Jam |
| 2nd | Jam + Shield |
| 3rd | Shield |

- **Jam:** freezes another team’s scanner and decoder for 45 seconds.
- **Shield:** blocks the next Jam aimed at your team.
- **Reveal:** gives you the digits of one fragment you haven’t found.

Abilities belong to the team, so they work on every phone the team has signed in. The organiser can give or take abilities from the desk.

## Security

- **Organiser desk:** every request needs the event’s organiser key. Only a SHA-256 hash of the key is stored. Players never receive it, so editing a URL can’t open the desk.
- **Player devices:** each device gets its own random token, stored as a hash. The API only ever returns that team’s own view. Enemy fleets, hidden kicks, riddle answers, the phone number and QR tokens never reach players who shouldn’t see them.
- **Concurrent moves:** every change is a compare-and-set on the event document, retried on conflict, so simultaneous moves from many phones can’t overwrite each other.

## Development

Requires Node.js 22.18 or newer.

```sh
npm install
npm run dev      # http://localhost:3000, uses an in-memory store
npm test         # game rules, including the QA regression tests
npm run typecheck
npm run lint       # ESLint with the Next.js rules
```

Browser regression checks for every bug from the December 2026 QA audit (BO-01 to BO-28) and the final review (FR-*) run against a production build:

```sh
npm run build && npx next start -p 3100
npm i --no-save axe-core          # for the contrast check
npm run test:e2e                  # needs Python Playwright and Chrome (CHROME_PATH)
```

## Deploying to Vercel

1. Import the repository in Vercel (framework: Next.js).
2. In the project’s **Storage** tab, add **Upstash for Redis** and connect it to the project. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Redeploy.

Events are kept for seven days.

## Project layout

```
lib/rules/       game rules: mission.ts, sea.ts, rocket.ts (pure functions, unit tested)
lib/server/      storage (Upstash Redis / memory) and API helpers
app/api/         route handlers: events, join, play, screen
app/             pages: landing, /play, /host, /host/[id], /screen/[pin]
components/      games, QR scanner, hunt, overlays, leaderboard
tests/           node:test suite for the rules
```
