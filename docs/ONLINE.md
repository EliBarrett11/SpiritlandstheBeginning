# Online play (step 160)

**How it works.** Every player's game runs the whole match itself, from the same start and the same orders on the same
ticks. A small server (the *relay*) only passes orders along: it keeps the clock (one turn per 0.1 s tick), stamps each
order with its sender's tribe and sends the turn to everyone. It knows nothing about the rules.

- `server/relay/room.ts`: a lobby and its match, plain code with no server parts (tested in `test/net/relayRoom.test.ts`).
  `worker.ts` runs it on Cloudflare Workers (one Durable Object per lobby, free plan); `dev.ts` on this computer.
- `src/net/protocol.ts`: the messages and limits. `connection.ts`: the socket, reconnecting, the way back in after a
  refresh. `session.ts`: the lobby, from the title into the match. `lockstep.ts`: turns, waiting, checksums.
  `onlineGame.ts`: the world fed by turns, with the computer tribes, which every game runs alike. `orders.ts`: what a
  player may order (only their own tribe, no debug commands).
- `src/ui/lobby.ts`: the lobby. `src/ui/onlineMatch.ts`: waiting, pausing, notes and messages during a match.

**Same rules.** Two games can only share a lobby when `RULES_ID` is the same (`tools/rulesId.mjs`: a hash of `src/sim`,
`src/ai`, `src/ui/matchSetup.ts` and the shared part of `src/net`). Updates that only change looks do not change it.
After an update to the rules, both players refresh. A match that is running keeps going on the old page, but a refresh
during it would load the new version, so do not put a rules update live in the middle of a match.

**What the rules must keep to.** Every change to the world goes through `world.issue`; a new order the interface gives
must be added to `src/net/orders.ts`, or it does nothing online (`test/net/online160.test.ts`).

**Dropping out.** The match goes on; after 30 s the computer plays the tribe until the player is back. Coming back
(also after a refresh) plays the match forward quickly to the present. Every 5 s the games compare checksums; if they
differ, both stop and offer a report.

**Trying it here.** `npm run relay:dev`, then `npm run dev`, and open the game twice with `?relay=dev`.

**The live relay** is `wss://spiritlands-online.spiritlands.workers.dev` (`LIVE_RELAY` in `src/net/session.ts`), on
Elliott's Cloudflare account. The key is a secret of the old game's repository, so the deploy runs there: workflow
"Deploy the new game's relay" on its branch `online-relay`, which takes `server/relay` from this repository. To deploy
again (always before the game that needs it goes live), push a change to `RELAY_REF` on that branch, or run the workflow by hand. It checks the relay after.
