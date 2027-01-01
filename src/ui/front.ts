/**
 * Step 103: what a player meets first: the title (Play, Settings) over its painting (titleArt.ts), then the match setup. It is
 * a small page of its own: nothing of the match (three.js, the rules) runs until Begin; its files are only fetched in the background (step 104). It may not
 * import anything that derives from the planet's size, which Begin decides (test/front103.test.ts checks this).
 */
import { hintsRow, plainNamesRow } from './settingsMenu';
import { named } from './names';
import './style.css';
import { probeChip } from '../render/gpuProbe';
import { startPreset, PRESETS } from './graphics';
import { GraphicsMenu } from './graphicsMenu';
import { sound, soundRows } from './sound';
import { lastingRejoin } from '../net/session';
import { openControls } from './controlsPage';
import { LEVEL_NAMES } from '../sim/matchOptions';
import { LobbyScreen, onlineMatchUrl } from './lobby';
import { openingSetup, rememberSetup, setupUrl } from './matchSetup';
import { resumeUrl, savedInfo } from './saveSlot';
import { backgroundOk } from '../render/preload';
import { startShapes } from '../render/shapesAhead';
import { preloadMatch } from './preloadMatch';
import { saveSettings, settings } from './settings';
import { SetupScreen } from './setupScreen';
import { titleArt, titleName } from './titleArt';
import { showVersion } from './version';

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

/** The settings that matter before a match (all of them are in the game's own menu too, Esc). */
async function settingsBox(close: () => void): Promise<HTMLElement> {
  const box = el('div', 'match-box hud-wood title-settings');
  box.append(el('div', 'match-head', 'Settings'));
  const edge = el('label', 'set-row') as HTMLLabelElement;
  edge.innerHTML = '<input type="checkbox"><span>Edge scrolling<small>The view moves when the mouse is at the screen edge.</small></span>';
  const tick = edge.querySelector('input')!;
  tick.checked = settings.edgeScroll;
  tick.addEventListener('change', () => { settings.edgeScroll = tick.checked; saveSettings(); });
  box.append(edge, hintsRow(), plainNamesRow(() => location.reload()));
  soundRows(box);
  // (A first visit has none saved: the match would start with the ones that suit the graphics chip.)
  const now = settings.graphics ? { ...PRESETS.ultra, ...settings.graphics } : { ...PRESETS[startPreset(await probeChip())] };
  new GraphicsMenu(box, now, {
    change: (g) => { settings.graphics = { ...g }; settings.graphicsChosen = true; saveSettings(); },
    needsReload: () => false,
  });
  box.append(button('Back', 'match-go', close));
  return box;
}

/** Shows the title; resolves when Begin is pressed, with the choices written into the page's address. */
export function runFront(): Promise<void> {
  return new Promise((begun) => {
    const root = el('div', 'front');
    root.append(titleArt(true));
    const menu = el('div', 'title-menu');
    menu.append(titleName(), el('div', 'title-sub', 'A world shaped by spirits'));
    const buttons = el('div', 'title-buttons');
    menu.append(buttons);
    root.append(menu);
    document.body.append(root);
    showVersion();
    // Step 197: sound from the title on.
    sound.start();

    /** On to the game, with this address. */
    const go = (url: string): void => {
      history.replaceState(null, '', url);
      window.removeEventListener('keydown', keys);
      setup.dispose();
      root.remove();
      begun();
    };
    const setup = new SetupScreen(openingSetup(location.search), {
      begin: (c) => { rememberSetup(c); go(setupUrl(location.href, c, true)); },
      back: () => show('title'),
    });
    root.append(setup.el);
    const settingsEl = el('div', 'match-screen match-title');
    root.append(settingsEl);
    // Step 160: playing online. The lobby's connection lives on into the match (src/net/session.ts).
    let onlineSetup: SetupScreen | null = null;
    const closeSetup = (): void => { onlineSetup?.dispose(); onlineSetup = null; };
    const lobby = new LobbyScreen({
      start: (start, slot, code) => { closeSetup(); go(onlineMatchUrl(location.href, start, slot, code)); },
      back: () => { closeSetup(); show('title'); },
      settings: (now, foes) => {
        closeSetup();
        onlineSetup = new SetupScreen(now, { begin: (c) => { lobby.use(c); closeSetup(); show('online'); }, back: () => { closeSetup(); show('online'); } }, foes);
        root.append(onlineSetup.el);
        show('onlineSetup');
      },
    });
    root.append(lobby.el);

    let at: 'title' | 'setup' | 'settings' | 'online' | 'onlineSetup' = 'title';
    const show = (to: typeof at): void => {
      at = to;
      menu.style.display = to === 'title' ? '' : 'none';
      setup.el.style.display = to === 'setup' ? '' : 'none';
      settingsEl.style.display = to === 'settings' ? '' : 'none';
      lobby.el.style.display = to === 'online' ? '' : 'none';
      if (to === 'title') play.focus({ preventScroll: true });
    };
    const play = button('Play', 'title-play', () => show('setup'));
    buttons.append(play, button('Play online', '', () => { show('online'); lobby.open(); }), button('Settings', '', () => {
      void settingsBox(() => show('title')).then((box) => { settingsEl.replaceChildren(box); show('settings'); });
    }));
    // Step 102: the match left unfinished, and every key and mouse control.
    const saved = savedInfo();
    if (saved) {
      const min = Math.floor(saved.ticks / 600), sec = Math.floor(saved.ticks / 10) % 60;
      const what = document.createElement('small');
      what.className = 'title-saved';
      what.textContent = `${named(['Bison', 'Lion', 'Serpent', 'Owl'][saved.tribe])}, map ${saved.seed}, ${saved.rivals} ${LEVEL_NAMES[saved.level]} ${saved.rivals === 1 ? 'rival' : 'rivals'}, ${min}:${String(sec).padStart(2, '0')} played`;
      const cont = button('Continue', '', () => { const u = resumeUrl(); if (u) go(u); });
      cont.append(what);
      buttons.prepend(cont);
    }
    // Step 160: an online match this browser was closed in the middle of.
    const left = lastingRejoin();
    if (left) buttons.prepend(button('Return to your online match', '', () => { show('online'); lobby.open({ back: left.code }); }));
    buttons.append(button('Controls', '', openControls));
    const keys = (e: KeyboardEvent): void => {
      // (Step 221: on the setup's further pages Escape and Enter go back to its first page.)
      const page = at === 'setup' ? setup : at === 'onlineSetup' ? onlineSetup : null;
      if ((e.code === 'Escape' || (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement))) && page?.home()) e.preventDefault();
      else if (e.code === 'Escape' && at === 'onlineSetup') { closeSetup(); show('online'); }
      else if (e.code === 'Escape' && at !== 'title' && !(at === 'online' && lobby.inLobby)) show('title');
      // (On a focused button Enter presses that button, as everywhere.)
      else if (e.code === 'Enter' && at === 'setup' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); void setup.begin(); }
    };
    window.addEventListener('keydown', keys);
    show('title');
    // Step 160: an invite link, or a refresh in a lobby or an online match.
    const q = new URLSearchParams(location.search);
    if (q.has('online') || q.has('join')) {
      show('online');
      lobby.open({ back: q.get('online'), join: q.get('join') });
    }
    // Step 104: the files every match needs come in while the player looks round (once the title itself is there).
    if (backgroundOk()) window.setTimeout(() => { void preloadMatch('every match'); startShapes(); }, 300);
  });
}
