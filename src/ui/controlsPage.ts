/**
 * Step 102 (Elliott): the controls page: every key and mouse control on one screen. Opened from the title, the pause
 * menu, Settings or F9; closed with F9, Esc, the button or a click beside it. It needs no world, so it works before a
 * match has loaded. A control added to the game belongs in CONTROLS too.
 */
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
    ['Click a unit banner', 'The nearest idle one of that kind; each click adds one more; Shift + click: all of them'],
    ['Right-click a unit banner', 'The nearest one of that kind, idle or busy; again adds one more; Shift: all of them'],
    ['Idle only, Idle or busy', 'The stones by the banners: whom a plain click on a banner chooses'],
    ['Click the Spiritcaller banner', 'Choose her; click again: the camera flies to her (also F4)'],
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
    ['L', 'Back to village life; in a canoe or balloon: land and get out'],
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
  ['Food', [
    ['Click fruit or a herd', 'Choose what to build beside it: a Storehouse to settle there, or an Outpost to feed a Storehouse you have'],
    ['Storehouse or Outpost in the Build stones', 'It goes beside the free Food source nearest the mouse'],
    ['Right-click a grove', 'The selected Kin gather there'],
    ['Right-click a herd', 'The selected Kin hunt it'],
    ['Right-click goods on the ground', 'The selected Kin carry them to the nearest Storehouse, whoever dropped them'],
    ['Placing an Outpost', 'Click its plot, then the Storehouse its Food goes to. Esc or right-click goes back a step'],
    ['Outpost, then right-click a Storehouse', 'It sends its Food there from now on'],
  ]],
  ['Huts', [
    ['Right-click a Campfire', 'Anyone selected sits or dances there until called: the more, the faster its homes raise children'],
    ['Right-click a Hut', 'The selected warriors live there and guard it; Kin go inside and stay there'],
    ['Right-click an enemy Hut', 'The selected warriors go in and drive its people out, then tear it down'],
    ['Click a Hut', 'Who lives there and the next child; click the bar of Wood to make it bigger, or a figure to go to that person'],
  ]],
  ['Watch Towers', [
    ['Click a Watch Tower', 'Call the nearest of a kind to keep watch, choose whoever is up, or bring them down'],
    ['Right-click it', 'The nearest of the chosen warriors goes up, or your Spiritcaller if she is chosen'],
    ['Someone on a tower', 'Is left out when you choose people near by: click the tower to choose them'],
  ]],
  ['Ancient sites', [
    ['Right-click a Watcher Head', 'Anyone chosen prays there for the spell it shows; more people, sooner (up to ten)'],
    ['Right-click the Hall', 'Your Spiritcaller is blessed at its altar, once a match'],
    ['Click either', 'How it is doing floats over it, with what it can do'],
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
    ['F10 or Pause', 'Pause: speed, controls, save and leave, restart'],
    ['F10 online', 'The match menu: pause for everyone (three times each), controls, leave'],
    ['- and =', 'Slower, faster (not online)'],
    ['Esc', 'Settings (with nothing selected)'],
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
    e.textContent = text;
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
