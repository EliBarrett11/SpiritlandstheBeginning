/**
 * Step 160: playing online, before the match: your name, a new lobby or a code, then the lobby itself (who is in, tribes,
 * the match's settings, the invite link). It is part of the title, so it may not import anything that derives from the
 * planet's size (test/front103.test.ts). The lobby is as the server tells it: a press asks, the answer redraws.
 */
import { named } from './names';
import { createLobby, loadRejoin, saveRejoin } from '../net/connection';
import { MAX_NAME, type LobbySettings, type SlotInfo, type StartInfo } from '../net/protocol';
import { cleanCode, inviteLink, lastingRejoin, online, OnlineSession, relayUrl } from '../net/session';
import { LEVEL_NORMAL, TRIBE_NAMES, WEATHER_LEVEL_NAMES, WILD_LEVEL_NAMES } from '../sim/matchOptions';
import { newLuck, readSetup, setupUrl, START_SIZES, type MatchSetup } from './matchSetup';
import { presetOf, terrainNames, withShape } from './planetChoices';
import { saveSettings, settings } from './settings';

/** (Three of the six: the relay takes no others; AI_LEVELS in src/net/onlineGame.ts.) */
const AI_NAMES = ['Easy', 'Normal', 'Hard'] as const;

const el = (tag: string, cls: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (text: string, cls: string, fn: () => void, tip = ''): HTMLButtonElement => {
  const b = el('button', `match-btn ${cls}`, text) as HTMLButtonElement;
  if (tip) b.dataset.tip = tip;
  b.addEventListener('click', fn);
  return b;
};

/** The match's settings as every player gets them: the setup's part of an address, without whose tribe is whose. */
export function sharedSetup(c: MatchSetup): string {
  const u = new URL(setupUrl('https://x.test/', { ...c, tribe: 0, ais: 1, rival: -1, level: LEVEL_NORMAL, speed: 1 }, false));
  u.searchParams.delete('ai');
  return u.search.slice(1);
}

/** The settings of a lobby, as the setup screen takes them. */
export function setupOf(s: LobbySettings): MatchSetup {
  return { ...readSetup(new URLSearchParams(s.setup)), speed: s.speed };
}

/** The address of an online match: its settings, my tribe, the other tribes, and the lobby to come back to. */
export function onlineMatchUrl(href: string, start: StartInfo, slot: number, code: string): string {
  const u = new URL(href);
  // (Testing parameters that change the rules' world would make this player's match another one.)
  for (const k of ['rivals', 'ais', 'rival', 'ai', 'tribe', 'join', 'planet', 'standins', 'callers', 'food', 'night', 'time', 'resume', 'land']) u.searchParams.delete(k);
  const out = new URL(setupUrl(u.href, readSetup(new URLSearchParams(start.setup)), true));
  const mine = start.tribes.find((t) => t.slot === slot)?.village ?? 0;
  for (const k of ['ai', 'ais', 'rival', 'speed']) out.searchParams.delete(k);
  out.searchParams.set('tribe', String(mine));
  out.searchParams.set('rivals', start.tribes.map((t) => t.village).filter((v) => v !== mine).join(','));
  out.searchParams.set('online', code);
  return out.toString();
}

/** The title's address with this lobby to go back into (after a match), or none. */
export function lobbyUrl(href: string, code: string | null): string {
  const u = new URL(href), keep = ['relay', 'perf', 'gfx'].map((k) => [k, u.searchParams.get(k)] as const);
  u.search = '';
  u.hash = '';
  for (const [k, v] of keep) if (v !== null) u.searchParams.set(k, v);
  if (code) u.searchParams.set('online', code);
  return u.toString();
}

/** The settings in a line of words. */
export function settingsLine(s: LobbySettings): string {
  const c = setupOf(s);
  const planet = withShape(presetOf(c.planet)?.name ?? named(terrainNames(c.planet).join(', ')), c.planet);
  return [
    `Map ${c.seed}`, planet, `up to ${c.pop} people each`, named(`start: ${START_SIZES[c.start].name}`), c.fog ? 'fog of war' : 'no fog',
    `wild men ${WILD_LEVEL_NAMES[c.wild].toLowerCase()}`, `weather ${WEATHER_LEVEL_NAMES[c.weather].toLowerCase()}`, `speed ${c.speed}×`,
  ].join(' · ');
}

export interface LobbyHandlers {
  /** The countdown is over: on to the match. */
  start(start: StartInfo, slot: number, code: string): void;
  back(): void;
  /** The host opens the match's settings: the other tribes' villages come along, for the planet's picture. */
  settings(now: MatchSetup, foes: number[]): void;
}

export class LobbyScreen {
  readonly el = el('div', 'match-screen match-title');
  private session: OnlineSession | null = null;
  private busy = false;
  private count = 0;
  /** The line under the entry form or the lobby: what went wrong, or what is going on. */
  private note = '';
  private code = '';
  /** Settings to send once this new lobby is ours. */
  private first: LobbySettings | null = null;

  constructor(private readonly h: LobbyHandlers) {
    this.draw();
  }

  get inLobby(): boolean {
    return this.session !== null;
  }

  /** Opened from the title, by an invite link (`join`), or on the way back into a lobby or match (`back`). */
  open(how: { join?: string | null; back?: string | null } = {}): void {
    const back = cleanCode(how.back), join = cleanCode(how.join);
    this.note = '';
    if (back) {
      // (A browser that was closed has lost the tab's own token: the lasting one takes its place.)
      const kept = lastingRejoin();
      if (kept?.code === back && loadRejoin(sessionStorage)?.code !== back) saveRejoin(sessionStorage, kept);
      this.connect(back);
      return;
    }
    if (how.join && !join) this.note = 'That invite link has no proper lobby code. Ask for a new one.';
    if (join) {
      this.code = join;
      if (settings.playerName) {
        this.connect(join);
        return;
      }
    }
    this.draw();
  }

  /** The host's new settings, from the setup screen. */
  use(c: MatchSetup): void {
    this.session?.send({ t: 'settings', settings: { setup: sharedSetup(c), speed: c.speed === 2 ? 2 : 1 } });
  }

  /** Leaves the lobby, if in one. */
  leave(): void {
    this.session?.leave();
    this.drop('');
  }

  private drop(note: string): void {
    if (this.session) this.session.on = {};
    this.session = null;
    online.session = null;
    this.first = null;
    this.busy = false;
    this.count = 0;
    this.note = note;
    history.replaceState(null, '', lobbyUrl(location.href, null));
    this.draw();
  }

  private async make(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.note = 'Making a lobby…';
    this.draw();
    try {
      const code = await createLobby(relayUrl(location.search));
      const c = readSetup(new URLSearchParams(location.search));
      if (!new URLSearchParams(location.search).has('seed')) c.seed = 1 + Math.floor(Math.random() * 9999);
      c.luck = newLuck();
      this.first = { setup: sharedSetup(c), speed: c.speed === 2 ? 2 : 1 };
      this.connect(code);
    } catch (e) {
      console.warn('[online]', e);
      this.busy = false;
      this.note = 'The online server does not answer. Check your connection and try again.';
      this.draw();
    }
  }

  private connect(code: string): void {
    const s = new OnlineSession({ url: relayUrl(location.search), code, name: settings.playerName || 'Player' });
    this.session = online.session = s;
    this.code = code;
    this.busy = true;
    this.note = 'Joining the lobby…';
    s.on = {
      lobby: () => {
        if (this.busy) {
          this.busy = false;
          this.note = '';
          const u = new URL(lobbyUrl(location.href, code));
          history.replaceState(null, '', u.toString());
        }
        if (this.first && s.isHost) {
          s.send({ t: 'settings', settings: this.first });
          this.first = null;
        }
        if (s.view?.phase !== 'countdown') this.count = 0;
        this.draw();
      },
      countdown: (n) => { this.count = n; this.draw(); },
      start: (net) => { s.on = {}; this.h.start(net.start, s.slot, code); },
      refused: (_r, text) => this.drop(`${text}.`),
      lost: (text, retrying) => { if (retrying) { this.note = text; this.draw(); } else this.drop(text); },
      back: () => { this.note = ''; this.draw(); },
    };
    this.draw();
  }

  private draw(): void {
    const s = this.session;
    // (A name or code being typed stays as it is: the form is only drawn anew when it was not there.)
    const box = el('div', 'match-box hud-wood lobby-box');
    if (s?.view && !this.busy) this.lobby(box, s);
    else this.entry(box);
    this.el.replaceChildren(box);
  }

  private entry(box: HTMLElement): void {
    box.append(el('div', 'match-head', 'Play online'));
    if (this.busy) {
      box.append(el('div', 'lobby-note', this.note), button('Cancel', '', () => { this.leave(); this.h.back(); }));
      return;
    }
    const name = document.createElement('input');
    name.className = 'lobby-input';
    name.maxLength = MAX_NAME;
    name.value = settings.playerName;
    name.placeholder = 'Your name';
    name.spellcheck = false;
    const code = document.createElement('input');
    code.className = 'lobby-input lobby-code-input';
    code.maxLength = 8;
    code.value = this.code;
    code.placeholder = 'CODE';
    code.spellcheck = false;
    const say = el('div', 'lobby-note', this.note);
    const named = (): boolean => {
      settings.playerName = name.value.trim().slice(0, MAX_NAME);
      saveSettings();
      if (settings.playerName) return true;
      say.textContent = 'Type your name first.';
      name.focus();
      return false;
    };
    const join = (): void => {
      if (!named()) return;
      const c = cleanCode(code.value);
      if (c) this.connect(c);
      else { say.textContent = 'A lobby code is five letters and numbers, like K7QMP.'; code.focus(); }
    };
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && this.code) join(); });
    code.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join(); });
    box.append(el('div', 'match-label', 'Your name'), name);
    const make = button('Make a lobby', this.code ? '' : 'match-go', () => { if (named()) void this.make(); });
    const go = button('Join', this.code ? 'match-go' : '', join);
    const row = el('div', 'match-row lobby-join');
    row.append(code, go);
    if (this.code) box.append(el('div', 'match-label', 'Join with a code'), row, el('div', 'match-label', 'Or start your own'), make);
    else box.append(make, el('div', 'match-label', 'Or join with a code'), row);
    box.append(say, button('Back', '', () => this.h.back()));
  }

  private lobby(box: HTMLElement, s: OnlineSession): void {
    const v = s.view!, host = s.isHost, me = v.slots[s.slot], still = v.phase === 'lobby';
    box.append(el('div', 'match-head', 'Online match'));
    // The invitation.
    const link = inviteLink(location.href, s.code);
    const invite = el('div', 'match-row lobby-invite');
    const copy = button('Copy invite link', '', () => {
      void navigator.clipboard?.writeText(link).then(() => { copy.textContent = 'Copied'; }, () => { window.prompt('The invite link:', link); });
    }, 'Send it to the players you want in this match.');
    invite.append(el('span', 'lobby-code-name', 'Code'), el('b', 'lobby-code', s.code), copy);
    box.append(invite);
    // The four places.
    const list = el('div', 'lobby-places');
    v.slots.forEach((p, k) => { if (p.kind !== 'closed' || host) list.append(this.place(s, p, k, host && still)); });
    box.append(list);
    // The settings.
    box.append(el('div', 'match-label', 'The match'), el('div', 'lobby-settings', settingsLine(v.settings)));
    if (host && still) {
      const foes = v.slots.filter((p, k) => k !== s.slot && p.village >= 0).map((p) => p.village);
      box.append(button('Match settings', 'lobby-small', () => this.h.settings({ ...setupOf(v.settings), tribe: me.village }, foes)));
    }
    // What is missing, and Start or Ready.
    const people = v.slots.filter((p) => p.kind === 'human');
    const playing = v.slots.filter((p) => p.kind === 'human' || p.kind === 'ai').length;
    const waiting = people.filter((p) => !p.ready && p !== v.slots[v.host]).map((p) => (p === me ? 'you' : p.name));
    const why = this.note || (this.count ? `Starting in ${this.count}…`
      : playing < 2 ? 'Send the invite link to the other player.'
      : waiting.length === 1 && !me.ready && !host ? 'Press Ready when you are.'
      : waiting.length ? `Waiting for ${waiting.join(' and ')} to be ready.`
      : host ? 'Everyone is ready.' : `Waiting for ${v.slots[v.host]?.name ?? 'the host'} to start.`);
    box.append(el('div', 'lobby-note', why));
    const last = el('div', 'match-row setup-last');
    last.append(button('Leave', '', () => { this.leave(); this.h.back(); }));
    if (host) {
      const go = button('Start', 'match-go', () => { s.send({ t: 'start' }); });
      go.disabled = !still || playing < 2 || waiting.length > 0 || people.some((p) => !p.connected);
      last.append(go);
    } else {
      const go = button(me?.ready ? 'Not ready' : 'Ready', 'match-go', () => { s.send({ t: 'ready', on: !me.ready }); });
      go.disabled = !still;
      last.append(go);
    }
    box.append(last);
  }

  /** One of the four places: who is in it, their tribe, and what I may change about it. */
  private place(s: OnlineSession, p: SlotInfo, k: number, change: boolean): HTMLElement {
    const v = s.view!, mine = k === s.slot, still = v.phase === 'lobby';
    const row = el('div', `lobby-place${mine ? ' me' : ''}${p.kind === 'open' || p.kind === 'closed' ? ' empty' : ''}`);
    const who = el('div', 'lobby-who');
    if (p.kind === 'human') {
      who.append(el('b', '', p.name));
      const tags = [mine ? 'you' : '', k === v.host ? 'host' : '', !p.connected ? 'connection lost' : p.ping >= 0 && !mine ? `${p.ping} ms` : ''].filter(Boolean);
      who.append(el('small', '', tags.join(' · ')));
    } else if (p.kind === 'ai') who.append(el('b', '', 'Computer'), el('small', '', AI_NAMES[p.ai] ?? ''));
    else who.append(el('span', '', p.kind === 'open' ? 'Waiting for a player' : 'Closed'));
    row.append(who);
    const right = el('div', 'lobby-right');
    if (p.kind === 'human' || p.kind === 'ai') {
      const can = still && (mine || (change && p.kind === 'ai'));
      const tribes = el('div', 'lobby-tribes');
      TRIBE_NAMES.forEach((name, t) => {
        if (!can && p.village !== t) return;
        const taken = v.slots.some((o, j) => j !== k && o.village === t);
        const b = button(named(name), `lobby-tribe tribe-${t}${p.village === t ? ' on' : ''}`, () => { s.send({ t: 'village', village: t, slot: k }); });
        b.disabled = !can || taken;
        if (taken && can) b.dataset.tip = 'Another player has this tribe.';
        tribes.append(b);
      });
      right.append(tribes);
    }
    if (p.kind === 'human' && k !== v.host) right.append(el('span', `lobby-ready${p.ready ? ' yes' : ''}`, p.ready ? 'Ready' : 'Not ready'));
    if (change && !mine) {
      const set = (kind: 'open' | 'closed' | 'ai', ai?: number): void => { s.send({ t: 'setSlot', slot: k, kind, ...(ai === undefined ? {} : { ai }) }); };
      if (p.kind === 'ai') right.append(button(AI_NAMES[p.ai] ?? 'Normal', 'lobby-small', () => set('ai', (p.ai + 1) % 3), 'How strong the computer is.'), button('Remove', 'lobby-small', () => set('open')));
      else if (p.kind === 'human') right.append(button('Remove', 'lobby-small', () => { s.send({ t: 'kick', slot: k }); }));
      else {
        right.append(button('Add computer', 'lobby-small', () => set('ai', 1)));
        right.append(p.kind === 'open' ? button('Close', 'lobby-small', () => set('closed')) : button('Open', 'lobby-small', () => set('open')));
      }
    }
    row.append(right);
    return row;
  }
}
