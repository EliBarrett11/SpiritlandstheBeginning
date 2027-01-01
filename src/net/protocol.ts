/**
 * Step 160: the messages between the game and the online relay (server/relay/room.ts). Moved here from the old game's
 * stage 13. The relay knows nothing of the rules: a command is any small object of integers, so it need not be deployed
 * again when the rules change. It imports nothing.
 *
 * Every message is a JSON object with a `t` field. Connecting: POST {relay}/lobby makes a lobby and answers { code };
 * the game then opens {relay(ws)}/lobby/CODE and sends `hello` first.
 *
 * Turn T holds the orders given to the rules for the tick after T: every game runs that tick once it has turn T, so all
 * of them run the same orders on the same ticks. Computer tribes send nothing: every game works them out for itself.
 */

/** A game command as the relay sees it. */
export type Order = { readonly kind: string } & Record<string, unknown>;
/** One entry of a turn: a player's command (`v` its village), or the computer taking a village over (1) or giving it back (0). */
export type TurnEntry = { readonly v: number; readonly c: Order } | { readonly v: number; readonly ai: 0 | 1 };

/** Bumped whenever a message changes shape or meaning. */
export const PROTOCOL_VERSION = 1;

export const MAX_MESSAGE_BYTES = 4096;
/** Most messages a socket may send in one second (the rest are dropped). */
export const MAX_MESSAGES_PER_SECOND = 30;
export const MAX_PLAYERS = 4;
export const MAX_SPECTATORS = 8;
/** Lobby codes: 5 characters, no look-alikes (no 0, O, 1, I, L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;
/** Checksums are reported every this many ticks. */
export const SUM_EVERY = 50;
/** A tribe whose player has been dropped this long is handed to the AI (ms). */
export const AI_TAKEOVER_MS = 30_000;
/** A socket that sends nothing for this long is dropped (ms). Clients send `ping`/`pong` well inside it. */
export const SILENT_DROP_MS = 20_000;
/** ... but this long while its match is loading: the page is busy for seconds at a time and answers nothing. */
export const SILENT_LOADING_MS = 120_000;
/** Each player may pause this many times a match, for at most PAUSE_MS each. */
export const PAUSES_PER_PLAYER = 3;
export const PAUSE_MS = 60_000;
/** After `start`, clients have this long to report `loaded`; later ones count as dropped (ms). */
export const LOAD_TIMEOUT_MS = 5 * 60_000;
/** Countdown before a match starts (seconds, one `countdown` message each). */
export const COUNTDOWN_SECONDS = 3;
// Added by the relay (server/relay/room.ts):
/** The relay pings every socket this often (ms); the round trip shows as `ping` in the lobby and players views. */
export const PING_EVERY_MS = 2_000;
/** In the lobby, a player whose socket closed keeps their slot this long for a rejoin with the token (ms). */
export const LOBBY_HOLD_MS = 30_000;
/** A lobby (or running match) with nobody connected for this long is closed (ms). */
export const EMPTY_CLOSE_MS = 10 * 60_000;
/** A lobby open for longer than this is closed, match or not (ms). */
export const MAX_LOBBY_MS = 4 * 60 * 60_000;
/** A socket that goes over MAX_MESSAGES_PER_SECOND in this many seconds running is closed (refused 'flood'). */
export const FLOOD_CLOSE_SECONDS = 3;
/** A rejoin's turn log comes in `turns` messages of at most this many ticks each. */
export const TURNS_CHUNK = 2_000;
/** A player's name has at most this many characters. */
export const MAX_NAME = 20;
/** The lobby chat keeps this many lines; new joiners get them as `chat` messages. */
export const CHAT_LINES = 50;

/** The four villages (and tribes) of a planet: 0 Bison, 1 Lion, 2 Serpent, 3 Owl. */
export const VILLAGE_COUNT = 4;

// --- the lobby

export type SlotKind = 'human' | 'open' | 'closed' | 'ai';

export interface SlotInfo {
  kind: SlotKind;
  /** The player's name ('' for open and closed; 'Easy AI' and so on for AI). */
  name: string;
  /** 0 .. 3; -1 for open and closed slots. */
  village: number;
  /** AI difficulty (0 Gentle .. 5 Spirit's Wrath: LEVEL_NAMES in src/sim/matchOptions.ts) for kind 'ai'; -1 otherwise. */
  ai: number;
  ready: boolean;
  /** Round trip to the relay in ms (-1 unknown; AI and empty slots -1). */
  ping: number;
  /** A human's socket is connected. */
  connected: boolean;
}

export interface LobbySettings {
  /** The match's choices as the part of a page address that src/ui/matchSetup.ts writes (map, planet, limits ...). */
  setup: string;
  /** 1 or 2 (10 or 20 ticks a second, for the whole match). */
  speed: number;
}

export interface LobbyView {
  code: string;
  /** The host's slot. */
  host: number;
  slots: SlotInfo[];
  settings: LobbySettings;
  /** 'lobby' before start, 'countdown', 'loading' and 'running' during a match, 'ended' after it. */
  phase: 'lobby' | 'countdown' | 'loading' | 'running' | 'ended';
  spectators: string[];
}

/** One tribe of a match: tribe id = its index in StartInfo.tribes. */
export interface StartTribe {
  /** The lobby slot it came from (0 to 3). */
  slot: number;
  village: number;
  /** AI difficulty, or null for a human. */
  ai: number | null;
  name: string;
}

/** Everything every client needs to build the same match. */
export interface StartInfo {
  tribes: StartTribe[];
  setup: string;
  speed: number;
  build: string;
  proto: number;
}

/** A tribe's state in a running match, for the players panel. */
export type TribeStatus = 'playing' | 'dropped' | 'ai' | 'defeated' | 'left';

export interface PlayerView {
  tribe: number;
  status: TribeStatus;
  /** Round trip in ms, -1 for AI or unknown. */
  ping: number;
  /** Whether this tribe's player is the host now. */
  host: boolean;
}

/** One client's checksum report (relay to clients in `desync`). */
export interface SumReport {
  tribe: number;
  /** -1 for a client with no tribe (spectators never report). */
  sum: number;
  /** Section hashes, in SECTION_NAMES order (src/sim/checksum sections). */
  sections: number[];
}

// --- client to relay

export type ClientMessage =
  /** First message on a socket. `token` rejoins a slot held before (from `welcome`). `watch` joins as a spectator. */
  | { t: 'hello'; proto: number; build: string; name: string; token?: string; village?: number; watch?: boolean }
  | { t: 'ping'; id: number }
  | { t: 'pong'; id: number }
  // lobby
  /** Host: set a slot open, closed or AI (`ai` 0 to 5). */
  | { t: 'setSlot'; slot: number; kind: 'open' | 'closed' | 'ai'; ai?: number }
  /** Host: kick the player in a slot (it goes back to open). */
  | { t: 'kick'; slot: number }
  | { t: 'settings'; settings: LobbySettings }
  /** Pick a village: your own, or (host) an AI slot's. */
  | { t: 'village'; village: number; slot?: number }
  | { t: 'ready'; on: boolean }
  | { t: 'chat'; text: string }
  | { t: 'start' }
  | { t: 'leave' }
  // match
  | { t: 'loaded' }
  /** A command for the next turn. */
  | { t: 'cmd'; cmd: Order }
  | { t: 'sum'; tick: number; sum: number; sections: number[] }
  | { t: 'pause' }
  | { t: 'resume' }
  /** Leave the match on purpose: the tribe goes to the AI, no rejoin. */
  | { t: 'leaveMatch' }
  /** A rejoined or late client has replayed every turn and plays again. */
  | { t: 'caughtUp' }
  /** After the end screen: back to the same lobby. */
  | { t: 'backToLobby' }
  // Added by the relay (server/relay/room.ts):
  /**
   * Your tribe was defeated: the relay stops expecting its `sum`s and drops its commands.
   * A defeated player stays connected as a spectator and keeps getting turns.
   */
  | { t: 'defeated' }
  /**
   * Your sim ended the match on `tick` (`winner` a tribe id, -1 a draw or no
   * winner). The relay doesn't judge it (the end goes into the checksums); once
   * every connected, undropped player tribe (playing or defeated) has sent
   * `ended`, or every human tribe has left, the lobby phase becomes 'ended',
   * turns stop, and `backToLobby` is accepted.
   */
  | { t: 'ended'; tick: number; winner: number };

// Notes on the relay's rules (server/relay/room.ts, docs/ONLINE.md):
// - `start` is the host's own "ready": the host need not send `ready`; every other human must be ready.
// - `backToLobby` works after the match ended or after a desync, from any player; it brings everyone back.
// - Any lobby change (slots, kick, settings, villages, someone joining or leaving) un-readies everyone.

// --- relay to client

export type RefuseReason =
  | 'outdated' // the client's protocol is older: "Your game is out of date: refresh the page"
  | 'serverOld' // the relay's is older: "The server is being updated: try again in a minute"
  | 'build' // another build id in this lobby
  | 'full'
  | 'noLobby'
  | 'running' // a match is running (the client may send hello again with watch: true)
  | 'kicked'
  | 'origin'
  | 'flood'
  | 'closed';

export type RelayMessage =
  /** You are in: your slot (-1 for a spectator) and a token to rejoin it with. */
  | { t: 'welcome'; slot: number; token: string; code: string }
  | { t: 'refused'; reason: RefuseReason; message: string }
  | { t: 'ping'; id: number }
  | { t: 'pong'; id: number }
  | { t: 'lobby'; lobby: LobbyView }
  | { t: 'chat'; name: string; village: number; text: string }
  | { t: 'countdown'; n: number }
  | { t: 'start'; start: StartInfo }
  /** One tick's commands (each stamped with tick and player). */
  | { t: 'turn'; tick: number; cmds: TurnEntry[] }
  /** Many turns at once, for a rejoin or a spectator: turns[k] is tick `from + k`. */
  | { t: 'turns'; from: number; turns: TurnEntry[][] }
  | { t: 'players'; players: PlayerView[] }
  /** `by` the tribe that paused (-1 the relay), `ms` left before it resumes itself, pauses left per tribe. */
  | { t: 'paused'; by: number; ms: number; left: number[] }
  | { t: 'resumed'; by: number }
  /** A player's connection changed: for the "Red (Bison Clan) lost connection" note. */
  | { t: 'note'; tribe: number; what: 'dropped' | 'back' | 'ai' | 'left' }
  | { t: 'desync'; tick: number; sums: SumReport[] }
  | { t: 'closed'; message: string };

/** Added by the relay: the `message` it sends with each `refused` reason. */
export const REFUSE_MESSAGES: Record<RefuseReason, string> = {
  outdated: 'Your game is out of date: refresh the page',
  serverOld: 'The server is being updated: try again in a minute',
  build: 'Your game is a different version from the one this lobby was made with: refresh the page. If that does not help, the host refreshes too and makes a new lobby',
  full: 'This lobby is full',
  noLobby: 'There is no lobby with that code',
  running: 'A match is already running in this lobby',
  kicked: 'The host removed you from the lobby',
  origin: 'This page may not use the relay',
  flood: 'Too many messages: disconnected',
  closed: 'This lobby has closed',
};

/** True for a JSON value made only of objects, arrays, strings, booleans and integers (what commands may hold). */
export function plainIntegerJson(v: unknown, depth = 0): boolean {
  if (depth > 6) return false;
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return true;
  if (typeof v === 'number') return Number.isSafeInteger(v);
  if (Array.isArray(v)) return v.length <= 512 && v.every((x) => plainIntegerJson(x, depth + 1));
  if (typeof v === 'object') {
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return false;
    return Object.values(v as Record<string, unknown>).every((x) => plainIntegerJson(x, depth + 1));
  }
  return false;
}
