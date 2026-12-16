import { MAX_CITY_NAME_LENGTH } from '@cityzen/shared';
import { DICE_ICON } from './ToolbarIcons.js';
import { randomTownName } from './townNames.js';

export interface TownNameRequest {
  title: string;
  /** The name already in the box. */
  value: string;
  submitLabel: string;
  /** Names the dice button leaves out. */
  taken: string[];
  onSubmit(name: string): void;
}

/** Asks for a town's name, with a button that rolls a random one. */
export class TownNameDialog {
  private dialog = document.createElement('form');
  private heading = document.createElement('h3');
  private input = document.createElement('input');
  private submit = document.createElement('button');
  private request: TownNameRequest | null = null;

  constructor(parent: HTMLElement) {
    this.dialog.className = 'territory-dialog';
    this.dialog.hidden = true;
    this.input.className = 'territory-name';
    this.input.maxLength = MAX_CITY_NAME_LENGTH;
    this.input.required = true;
    this.input.setAttribute('aria-label', 'Town name');
    const shuffle = document.createElement('button');
    shuffle.type = 'button';
    shuffle.className = 'hud-button territory-shuffle';
    shuffle.innerHTML = DICE_ICON;
    shuffle.title = 'Random name';
    shuffle.setAttribute('aria-label', 'Random name');
    shuffle.addEventListener('click', () => {
      this.input.value = randomTownName([...(this.request?.taken ?? []), this.input.value]);
    });
    const nameRow = document.createElement('div');
    nameRow.className = 'territory-name-row';
    nameRow.append(this.input, shuffle);
    const actions = document.createElement('div');
    actions.className = 'territory-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'hud-button';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => this.close());
    this.submit.type = 'submit';
    this.submit.className = 'hud-button territory-found';
    actions.append(cancel, this.submit);
    this.dialog.append(this.heading, nameRow, actions);
    this.dialog.addEventListener('submit', event => {
      event.preventDefault();
      const name = this.input.value.trim();
      const request = this.request;
      if (!name || !request) return;
      this.close();
      request.onSubmit(name);
    });
    this.dialog.addEventListener('keydown', event => {
      if (event.key === 'Escape') this.close();
      // Keep typing out of the game's keyboard shortcuts.
      event.stopPropagation();
    });
    parent.append(this.dialog);
  }

  open(request: TownNameRequest): void {
    this.request = request;
    this.heading.textContent = request.title;
    this.submit.textContent = request.submitLabel;
    this.input.value = request.value;
    this.dialog.hidden = false;
    this.input.focus();
    this.input.select();
  }

  close(): void {
    this.request = null;
    this.dialog.hidden = true;
  }
}
