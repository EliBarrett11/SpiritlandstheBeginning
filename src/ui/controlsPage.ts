/**
 * Step 102 (Elliott): the controls page: every key and mouse control on one screen. Opened from the title, the pause
 * menu, Settings or F9; closed with F9, Esc, the button or a click beside it. It needs no world, so it works before a
 * match has loaded. A control added to the game belongs in CONTROLS too.
 */
import { named } from './names';
type Group = readonly [title: string, rows: readonly (readonly [keys: string, what: string])[]];

export const CONTROLS: readonly Group[] = [
  ['Camera', [
    ['W A S D, arrows', 'Move the view'],
    ['Screen edge', 'Move the view (off in Settings if you like)'],
    ['Middle drag', 'Take hold of the land and pull it'],
    ['Wheel', 'Zoom in and out'],
    ['Q, E', 'Turn the view'],
    ['Right drag', 'Turn the view with the mouse'],
    ['Home', 'Back to your village'],
    ['F5 to F8', 'Fly to a saved view'],
    ['Shift + F5 to F8', 'Save this view'],
    ['Space', 'Fly to the newest alert'],
    ['Minimap click', 'Fly there'],
    ['Enter, or M with nobody selected', 'The big map, and back (Esc closes it)'],
  ]],
  ['Selecting', [
    ['Click', 'Select one; an enemy or its building: see what it is'],
    ['Click a numbered shield', 'Seen from far off: select that whole band of your warriors'],
    ['Drag a box', 'Select a group: the warriors if there are any, else the Kin'],
    ['Ctrl + drag', 'Select everyone in the box'],
    ['Shift + click', 'Add or take out one'],
    ['Double-click, Ctrl + click', 'All of that kind in view'],
    ['F1 or .', 'Add the nearest idle Kin (press again for one more)'],
    ['Shift + F1 or .', 'Every idle Kin in view'],
    ['Click a unit banner', 'Anywhere but its number: the nearest idle one of that kind; each click adds one more; Shift + click: all of them'],
    ['Click the number on a unit banner', 'The nearest one of that kind, busy or idle; each click adds one more; Shift + click: all of them'],
    ['Click the Spiritcaller banner', 'Choose her; click again: the camera flies to her (also F4)'],
    ['Shift + click banners', 'Each adds to who is chosen, so your Spiritcaller and several kinds go together; Shift + click hers again: without her'],
    ['F2', 'All your warriors'],
    [',', 'Your idle warriors'],
    ['F4', 'Your Spiritcaller; again flies to her; twice quickly follows her'],
    ['Ctrl or Alt + Shift + 1 to 9', 'Make this selection a group'],
    ['Ctrl or Alt + 1 to 9', 'Select that group; twice quickly flies to it'],
    ['Esc', 'Cancel, then clear the selection'],
  ]],
  ['Orders', [
    ['Right-click', 'Go, chop, build, train, attack, climb in: whatever fits what is there'],
    ['Click a canoe or balloon', 'Choose everyone aboard; an empty one shows what it is'],
    ['Right-click a canoe or balloon', 'Your people climb in; an empty enemy one becomes yours'],
    ['Alt + right drag', 'Spread them along a line'],
    ['Shift + any order', 'Add it to the end of their orders'],
    ['M', 'Move'],
    ['H', 'Stop'],
    ['P', 'Pray at the Spirit Circle until called away (or right-click it); some Kin pray there by themselves'],
    ['L', 'Send home, to the nearest Spirit Circle; in a canoe or balloon: land and get out'],
  ]],
  ['Kin', [
    ['C', 'Chop a tree'],
    ['R', 'Repair a building'],
    ['B', 'Build'],
  ]],
  ['Warriors', [
    ['F', 'Attack'],
    ['G', 'Move and attack on the way'],
    ['X', 'Patrol to a place and back'],
    ['T', 'Guard a place, or click your Spiritcaller to guard her wherever she goes'],
    ['Z', 'Stand ground'],
    ['K', 'Chant (Truthsingers)'],
    ['V', 'Disguise as the next rival tribe, or click a face over an idle Shade (Shift + V takes it off)'],
    ['N', 'Sneak (Shades)'],
    ['U', 'Lookout: hide and see far (Shades; Shift + U after their other orders)'],
    ['O', 'Auto-Scout: explore by themselves, or click the eye over an idle Shade (any other order ends it)'],
    ['Y', 'Mark an enemy to follow it on the map (Shades)'],
    ['Right-click a building', 'Shades slip round behind it and set it on fire; in disguise they learn its secrets too'],
    ['Right-click in disguise', 'Shades mark an enemy, or steal secrets at a Spirit Circle'],
    ['B', 'Set fire (only Shades selected)'],
  ]],
  ['Building', [
    ['B', 'The Build stones, then a Hut'],
    ['R or wheel', 'Turn the plot (Shift + R the other way)'],
    ['Click', 'Place it'],
    ['Shift + click', 'Place it and keep placing; the selected Kin build them in turn'],
    ['Rest the mouse on a building', 'How it is doing floats over it; click it for what it can do'],
    ['Delete', 'Cancel the selected plot or building work'],
    ['T', 'Dock or Balloon Hut selected: build a canoe or balloon (Shift + T: three; Delete: call the last one off)'],
  ]],
  ['Food Sources', [
    ['Click a Food Source', 'Build a Storehouse on it'],
    ['Storehouse in the Build stones', 'It goes on the free Food Source nearest the mouse'],
    ['Right-click wood on the ground', 'The selected Kin carry it to the nearest Storehouse, whoever dropped it'],
  ]],
  ['Huts', [
    ['Right-click a Campfire', 'Selected Shieldbearers, Emberthrowers, Truthsingers and Shades rest there until called: up to 8 sit or dance and give a little mana'],
    ['Right-click a Hut', 'The selected warriors live there and guard it; Kin go inside and stay there'],
    ['Right-click an enemy Hut', 'The selected warriors go in and drive its people out, then tear it down'],
    ['Click a Hut', 'Who lives there and the next child; click a figure to go to that person'],
  ]],
  ['Watch Towers', [
    ['Click a Watch Tower', 'Call the nearest of a kind to keep watch, choose whoever is up, or bring them down'],
    ['Click the tower of a Storehouse', 'The same: it is chosen apart from the Storehouse'],
    ['Right-click it', 'The nearest of the chosen warriors goes up, or your Spiritcaller if she is chosen'],
    ['Someone on a tower', 'Is left out when you choose people near by: click the tower to choose them'],
  ]],
  ['Ancient sites', [
    ['Right-click a Watcher Head', 'Anyone chosen prays there for the spell it shows; more people, sooner (up to ten)'],
    ['Right-click a Spirit Spring', 'Anyone chosen prays there until it is yours: more mana every minute, until another tribe takes it'],
    ['Right-click the Hall', 'Your Spiritcaller is blessed at its altar, once a match'],
    ['Click one', 'How it is doing floats over it, with what it can do'],
  ]],
  ['Lodges', [
    ['T', 'Train one more'],
    ['Shift + T', 'Train five more'],
    ['Y', 'Keep training on or off'],
    ['N', 'Pause its training: it takes no mana'],
    ['Right-click the ground', 'Where new warriors gather'],
  ]],
  ['Spells', [
    ['1 to 0, Shift + 1 to 0', 'Aim that spell: they stand in the order of their mana (Spiritcaller selected)'],
    ['Right-click a spell stone', 'Its charging on or off (or click the small flame in its corner)'],
    ['Click', 'Cast it there'],
    ['Right-click, Esc', 'Put it away'],
  ]],
  ['The match', [
    ['Winning', 'Destroy every rival Storehouse: a tribe without one has 3 minutes to finish another'],
    ['F10 or Pause', 'Pause: speed, controls, save and leave, restart, concede'],
    ['F10 online', 'The match menu: pause for everyone (three times each), controls, concede, leave'],
    ['- and =', 'Slower, faster (not online)'],
    ['Esc', 'Settings (with nothing selected): hints for new players are switched there'],
    ['F9', 'This page'],
    ['F11', 'Full screen'],
    ['F3', 'Performance figures'],
  ]],
];

let page: HTMLElement | null = null;

export function controlsOpen(): boolean {
  return page !== null;
}

export function closeControls(): void {
  page?.remove();
  page = null;
}

export function openControls(): void {
  if (page) return;
  const el = (tag: string, cls: string, text = ''): HTMLElement => {
    const e = document.createElement(tag);
    e.className = cls;
    e.textContent = named(text);
    return e;
  };
  page = el('div', 'match-screen keys-page');
  const box = el('div', 'match-box hud-wood keys-box');
  box.append(el('div', 'match-head', 'Controls'));
  const cols = el('div', 'keys-cols');
  for (const [title, rows] of CONTROLS) {
    const g = el('div', 'keys-group');
    g.append(el('h3', '', title));
    for (const [keys, what] of rows) {
      const r = el('div', 'keys-row');
      r.append(el('b', '', keys), el('span', '', what));
      g.append(r);
    }
    cols.append(g);
  }
  const close = el('button', 'match-btn match-go', 'Close');
  close.addEventListener('click', closeControls);
  box.append(cols, close);
  page.append(box);
  page.addEventListener('click', (e) => { if (e.target === page) closeControls(); });
  for (const t of ['pointerdown', 'pointerup', 'wheel', 'contextmenu'] as const) page.addEventListener(t, (e) => e.stopPropagation());
  document.body.append(page);
}

/** F9 opens and closes it anywhere; while it is open the other keys do nothing (Esc closes it). */
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => {
  if (e.code === 'F9' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (page) closeControls();
    else openControls();
  } else if (page) {
    e.stopImmediatePropagation();
    if (e.code === 'Escape') closeControls();
    else if (!/^F\d+$/.test(e.code)) e.preventDefault();
  }
}, { capture: true });
