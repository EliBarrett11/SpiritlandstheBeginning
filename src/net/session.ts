/**
 * Step 160: one visit to an online lobby: the connection to it, the lobby as the relay last told it, and (from `start`)
 * the match's Lockstep (moved here from the old game's stage 13). It lives on from the title into the match: the page
 * is the same one. No DOM; the title and the match set `on` in turn. A connection that breaks is made again with the
 * token from `welcome`, and the relay puts us back in our place.
 */
import { clearRejoin, loadRejoin, RelayConnection, saveRejoin, type KeyValueStore, type RejoinInfo, type SocketFactory } from './connection';
import { Lockstep } from './lockstep';
import { CODE_ALPHABET, CODE_LENGTH, type ClientMessage, type LobbyView, type RefuseReason, type RelayMessage } from './protocol';

export interface SessionHooks {
  /** The lobby changed (view, slot). */
  lobby?(): void;
  countdown?(n: number): void;
  /** The match is on: `session.net` is there. */
  start?(net: Lockstep): void;
  /** A message of the running match, after Lockstep has taken it. */
  match?(msg: RelayMessage): void;
  /** After a match: someone took the group back to the lobby. */
  over?(): void;
  /** Not let in, or sent away. */
  refused?(reason: RefuseReason, text: string): void;
  /** The connection broke: trying again, or gone for good. */
  lost?(text: string, retrying: boolean): void;
  back?(): void;
}

export interface SessionOptions {
  url: string;
  code: string;
  name: string;
  socketFactory?: SocketFactory;
  /** Where the token is kept for a refresh of this tab, and for a browser that was closed. */
  store?: KeyValueStore;
  lasting?: KeyValueStore | null;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => void;
}

/** Waits between tries to connect again (ms); after the last the session gives up. */
export const RECONNECT_WAITS = [500, 1000, 2000, 4000, 8000, 8000, 8000];

function browserStore(): KeyValueStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The match this browser was in when it was closed, if any (the title offers it). */
export function lastingRejoin(): RejoinInfo | null {
  const s = browserStore();
  return s && loadRejoin(s);
}
export function forgetLasting(): void {
  const s = browserStore();
  if (s) clearRejoin(s);
}

export class OnlineSession {
  readonly conn: RelayConnection;
  on: SessionHooks = {};
  view: LobbyView | null = null;
  net: Lockstep | null = null;
  /** We left, or the relay said no or closed: no more tries. */
  done = false;
  private everIn = false;
  private broken = false;
  private tries = 0;
  private readonly lasting: KeyValueStore | null;

  constructor(private readonly o: SessionOptions) {
    this.lasting = o.lasting === undefined ? browserStore() : o.lasting;
    this.conn = new RelayConnection({ url: o.url, code: o.code, name: o.name, socketFactory: o.socketFactory, store: o.store, now: o.now });
    this.conn.onMessage = (m) => this.onMessage(m);
    this.conn.onClose = () => this.onClose();
    this.conn.connect();
  }

  get code(): string {
    return this.conn.code;
  }
  /** My place in the lobby (0 .. 3). */
  get slot(): number {
    return this.conn.slot;
  }
  get isHost(): boolean {
    return !!this.view && this.view.host === this.slot;
  }

  send(m: ClientMessage): boolean {
    return this.conn.send(m);
  }

  /** Every frame (or now and then): lets waiting messages out. */
  pump(): void {
    this.conn.pump();
  }

  /** Leaves the lobby, or the match (the computer plays the tribe on; no way back). */
  leave(): void {
    this.done = true;
    this.forget();
    this.conn.leave(!!this.net);
  }

  /** The match is over: nothing to come back to after the browser is closed. */
  forget(): void {
    if (this.lasting) clearRejoin(this.lasting);
  }

  private onMessage(m: RelayMessage): void {
    switch (m.t) {
      case 'welcome':
        this.everIn = true;
        this.tries = 0;
        if (this.broken) this.on.back?.();
        this.broken = false;
        return;
      case 'lobby':
        this.view = m.lobby;
        if (this.net && m.lobby.phase === 'lobby') this.on.over?.();
        else this.on.lobby?.();
        return;
      case 'countdown':
        this.on.countdown?.(m.n);
        return;
      case 'start':
        // (The same match, after the connection came back: it goes on.)
        if (this.net) {
          this.net.reconnected();
          return;
        }
        this.net = new Lockstep(m.start, this.slot, (msg) => { this.conn.send(msg); }, this.o.now);
        if (this.lasting) saveRejoin(this.lasting, { code: this.code, slot: this.slot, token: this.conn.token });
        this.on.start?.(this.net);
        return;
      case 'refused':
        this.done = m.reason !== 'flood';
        if (this.done) this.forget();
        this.on.refused?.(m.reason, m.message);
        return;
      case 'closed':
        this.done = true;
        this.forget();
        this.on.lost?.(m.message, false);
        return;
    }
    this.net?.receive(m);
    this.on.match?.(m);
  }

  private onClose(): void {
    if (this.done) return;
    if (!this.everIn || this.tries >= RECONNECT_WAITS.length) {
      this.done = true;
      this.on.lost?.(this.everIn ? 'The connection to the online server is lost.' : 'The online server does not answer. Check your connection and try again.', false);
      return;
    }
    this.broken = true;
    this.net?.disconnected();
    this.on.lost?.('Connection lost. Trying again…', true);
    (this.o.setTimer ?? ((fn, ms) => { setTimeout(fn, ms); }))(() => { if (!this.done) this.conn.reconnect(); }, RECONNECT_WAITS[this.tries++]);
  }
}

/** The session of this page, from the title into the match. */
export const online: { session: OnlineSession | null } = { session: null };

/** A lobby code as typed (spaces, dashes and case forgiven), or null if it can't be one. */
export function cleanCode(raw: string | null | undefined): string | null {
  const v = (raw ?? '').toUpperCase().replace(/[\s-]/g, '');
  return v.length === CODE_LENGTH && [...v].every((ch) => CODE_ALPHABET.includes(ch)) ? v : null;
}

/** The invite link for a code: this page's own address, without anything else in it but a relay picked for testing. */
export function inviteLink(href: string, code: string): string {
  const u = new URL(href), relay = u.searchParams.get('relay');
  u.search = '';
  u.hash = '';
  u.searchParams.set('join', code);
  if (relay) u.searchParams.set('relay', relay);
  return u.toString();
}

/** The live relay, and this computer's (`npm run relay:dev`). */
export const LIVE_RELAY = 'wss://spiritlands-online.spiritlands.workers.dev';
export const DEV_RELAY = 'ws://localhost:8787';

/** Which relay to use: ?relay=dev or one on this computer (testing), else the live one. */
export function relayUrl(search: string): string {
  const q = new URLSearchParams(search).get('relay');
  if (q === 'dev') return DEV_RELAY;
  return q && /^ws:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(q) ? q : LIVE_RELAY;
}
