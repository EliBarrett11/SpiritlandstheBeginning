/**
 * Step 160: what an online match shows over the game: who lost the connection or came back, a pause that holds for
 * everyone, two games that no longer match, and the way back to the lobby. The match itself is src/net/lockstep.ts and
 * onlineGame.ts; this only watches it. The DOM is touched only when something shown changes.
 */
import { named } from './names';
import { RULES_ID } from '../net/build';
import type { Lockstep } from '../net/lockstep';
import type { RelayMessage } from '../net/protocol';
import type { OnlineSession } from '../net/session';
import { SECTION_NAMES } from '../sim/world';
import { TRIBE_NAMES } from '../sim/matchOptions';
import { lobbyUrl } from './lobby';

const NOTE_MS = 8000;

const el = (tag: string, cls: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (text: string, cls: string, fn: () => void): HTMLButtonElement => {
  const b = el('button', `match-btn ${cls}`, text) as HTMLButtonElement;
  b.addEventListener('click', fn);
  return b;
};

export class OnlineMatch {
  readonly net: Lockstep;
  private readonly notes = el('div', 'online-notes');
  private readonly cover = el('div', 'match-screen online-cover');
  private covered = '';
  private clock: HTMLElement | null = null;
  /** The connection broke for good, or everyone went back to the lobby. */
  private gone = '';
  private lobbyOpen = '';
  private dismissed = false;
  private retry: HTMLElement | null = null;

  constructor(readonly session: OnlineSession) {
    this.net = session.net!;
    for (const e of [this.notes, this.cover]) {
      for (const t of ['pointerdown', 'pointerup', 'wheel', 'contextmenu'] as const) e.addEventListener(t, (ev) => ev.stopPropagation());
      document.body.append(e);
    }
    this.cover.style.display = 'none';
    session.on = {
      match: (m) => this.onMatch(m),
      lost: (text, retrying) => {
        if (!retrying) this.gone = text;
        else this.retry ??= this.say(text, true);
      },
      back: () => { this.retry?.remove(); this.retry = null; this.say('Connected again.'); },
      refused: (_r, text) => { this.gone = `${text}.`; },
      over: () => { this.lobbyOpen = 'The group is back in the lobby.'; },
    };
    // (What happened while the game was loading.)
    if (session.done) this.gone = 'The connection to the online server is lost.';
    else if (session.view?.phase === 'lobby') this.lobbyOpen = 'The group is back in the lobby.';
  }

  /** A tribe's player: their name, or the computer. */
  nameOf(village: number): string {
    const t = this.net.start.tribes.find((x) => x.village === village);
    return t ? (t.ai === null ? t.name : `${named(TRIBE_NAMES[village])} (computer)`) : named(TRIBE_NAMES[village % 4]);
  }

  /** "Ann (Bison)" for a place in start.tribes. */
  private who(tribe: number): string {
    const t = this.net.start.tribes[tribe];
    return t ? `${t.name} (${named(TRIBE_NAMES[t.village])})` : 'The server';
  }

  /** The words while this game is ready and the others are not. */
  get waiting(): string {
    const others = this.net.start.tribes.filter((t, k) => t.ai === null && k !== this.net.me);
    return others.length === 1 ? `Waiting for ${others[0].name} to finish loading` : 'Waiting for the other players to finish loading';
  }

  get pausesLeft(): number {
    return this.net.pausesLeft;
  }

  /** Leaves for good: the computer plays my tribe on. */
  leave(): void {
    this.session.leave();
    location.href = lobbyUrl(location.href, null);
  }

  /** After the match: the group goes back to the lobby together. */
  toLobby(): void {
    if (!this.lobbyOpen) this.session.send({ t: 'backToLobby' });
    this.session.forget();
    location.href = lobbyUrl(location.href, this.session.code);
  }

  private onMatch(m: RelayMessage): void {
    if (m.t === 'note') {
      if (m.tribe === this.net.me) return;
      const name = this.who(m.tribe);
      this.say(m.what === 'dropped' ? `${name} lost the connection. The computer takes over in half a minute.`
        : m.what === 'ai' ? `The computer plays for ${name} until they are back.`
        : m.what === 'back' ? `${name} is back.` : `${name} left the match. The computer plays on.`);
    } else if (m.t === 'resumed') this.say(m.by < 0 ? 'The pause is over.' : `${m.by === this.net.me ? 'You' : this.who(m.by)} ended the pause.`);
  }

  /** A line at the top of the screen for a while (`stay`: until it is removed). */
  say(text: string, stay = false): HTMLElement {
    const e = el('div', 'online-note hud-wood', text);
    this.notes.append(e);
    while (this.notes.childElementCount > 4) this.notes.firstElementChild!.remove();
    if (!stay) window.setTimeout(() => e.remove(), NOTE_MS);
    return e;
  }

  /** Every frame: the box over the game, if one is needed. */
  update(now: number, ended: boolean): void {
    const net = this.net;
    const want = this.dismissed ? '' : net.desync ? 'desync' : ended && !this.lobbyOpen ? '' : this.lobbyOpen ? 'lobby' : this.gone ? 'gone' : net.paused ? `paused ${net.paused.by}` : '';
    if (want !== this.covered) {
      this.covered = want;
      this.clock = null;
      this.cover.style.display = want ? '' : 'none';
      this.cover.replaceChildren(...(want ? [this.box(want)] : []));
    }
    if (this.clock && net.paused) {
      const s = `Goes on by itself in ${Math.max(0, Math.ceil((net.paused.until - now) / 1000))} s`;
      if (this.clock.textContent !== s) this.clock.textContent = s;
    }
  }

  private box(what: string): HTMLElement {
    const box = el('div', 'match-box hud-wood'), row = el('div', 'match-row');
    const head = (h: string, text: string): void => { box.append(el('div', 'match-head', h), el('div', 'match-sub', text)); };
    if (what === 'desync') {
      head('The match has stopped', 'The two games no longer show the same world, so it cannot go on fairly. This is a fault in the game: please save the report and pass it on.');
      row.append(button('Save the report', '', () => this.report()), button('Back to the lobby', 'match-go', () => this.toLobby()));
    } else if (what === 'lobby') {
      head('Match over', this.lobbyOpen);
      row.append(button('Keep looking', '', () => { this.dismissed = true; }), button('Join them', 'match-go', () => this.toLobby()));
    } else if (what === 'gone') {
      head('Disconnected', this.gone);
      row.append(button('Leave to the title', '', () => { location.href = lobbyUrl(location.href, null); }));
      if (!this.session.done || !/closed|removed|version/i.test(this.gone)) row.append(button('Try to rejoin', 'match-go', () => { location.href = lobbyUrl(location.href, this.session.code); }));
    } else {
      const by = this.net.paused!.by;
      head('Paused', by === this.net.me ? 'You paused the match for everyone.' : `${this.who(by)} paused the match.`);
      this.clock = el('div', 'match-label', '');
      box.append(this.clock);
      row.append(button('Go on', 'match-go', () => this.net.pause(false)));
    }
    box.append(row);
    return box;
  }

  /** Everything needed to play the match again and find where two games parted. */
  private report(): void {
    const { start, turns, sums, desync, tick, me } = this.net;
    const data = { rules: RULES_ID, start: { ...start, tribes: start.tribes.map((t) => ({ ...t, name: '' })) }, me, tick, sections: SECTION_NAMES, desync, sums: sums.slice(-40), turns: turns.map((t, k) => [k, t] as const).filter(([, t]) => t.length) };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `spiritlands-report-${this.session.code}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
}
