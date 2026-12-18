# BLACKOUT: round two

A live team game for college events. Teams join on their phones with a PIN, battle through mini games the organiser picks, and climb a leaderboard. Then the organiser cuts the power. Games stop on every screen, the top teams get abilities, and everyone races to find three QR cards hidden around the venue, rebuild the coordinator’s phone number and make the first call.

## How a round runs

1. **Host:** open `/host`, create an event (or a practice event with a dummy number), and put the big screen (`/screen/<PIN>`) on the projector.
2. **Join:** teams go to `/play`, type the 6-digit PIN and pick a team name. Teammates add more phones with the team’s 5-character team code.
3. **Games:** from the desk, choose a game and who plays whom, then start it. Every phone switches at once. Switch again whenever you like; the running game finishes first.
4. **BLACKOUT:** the desk’s red button stops all games, hands out abilities from the leaderboard and opens the hunt.
5. **Hunt:** teams scan the three printed QR cards inside the game (or type the 6-character code under each card), put the digits in order and verify the number. Then they call.
6. **Winner:** the organiser checks the call log and confirms the first correct caller.

## Mini games

| Game | Format | Points |
| --- | --- | --- |
| Riddle & logic | Every team plays the organiser’s riddles at once | 2 per solve, +1 for solving first, −1 per hint |
| Sea Battle | Two teams, five hidden ships each, one shot per turn | 3 for the winner |
| Rocket Shootout | Car-football penalties. The striker picks aim and boost, the keeper picks a position and a dive, both in secret. Five kicks each, then sudden death | 3 for the winner, 1 each for a draw |

Rocket Shootout runs one deterministic simulation on the server when both teams have chosen. Every phone replays the same kick by running the same code. A turn that times out after 30 seconds is played with safe defaults, so a duel never stalls.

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
npm test         # game rules
npm run typecheck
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
