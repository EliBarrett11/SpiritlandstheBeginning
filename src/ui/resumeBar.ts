/** Step 102: shown while a saved match is played forward to where it was left. */
import { clockOf } from './matchScreens';

export class ResumeBar {
  private readonly el = document.createElement('div');
  private readonly box = document.createElement('div');
  private readonly text = document.createElement('div');
  private readonly fill = document.createElement('div');

  constructor() {
    this.el.className = 'match-screen resume-bar';
    this.box.className = 'match-box hud-wood';
    const head = document.createElement('div');
    head.className = 'match-head';
    head.textContent = 'Returning to your match';
    const track = document.createElement('div');
    track.className = 'resume-track';
    track.append(this.fill);
    this.text.className = 'match-sub';
    this.box.append(head, track, this.text);
    this.el.append(this.box);
    document.body.append(this.el);
  }

  set(share: number, tick: number): void {
    this.fill.style.width = `${Math.min(100, share * 100).toFixed(1)}%`;
    this.text.textContent = clockOf(tick);
  }

  /** The game has changed since: the match cannot be picked up. */
  failed(back: () => void): void {
    this.box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'match-head';
    head.textContent = 'This match cannot be continued';
    this.text.textContent = 'The game was updated after it was saved, and its rules have changed.';
    const b = document.createElement('button');
    b.className = 'match-btn match-go';
    b.textContent = 'To the title';
    b.addEventListener('click', back);
    this.box.append(head, this.text, b);
  }

  close(): void {
    this.el.remove();
  }
}
