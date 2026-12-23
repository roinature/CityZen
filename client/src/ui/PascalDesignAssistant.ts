import { DESIGN_PLAN_SCHEMA, designFollowUp, designMessages, parseDesignPlan } from '../agent/designPlan.js';
import type { LlmEngine } from '../agent/llm.js';
import {
  PASCAL_AGENT_REPLY, PASCAL_AGENT_REQUEST,
  type DesignBriefing, type DesignRun, type DesignStepResult, type PascalAgentReplyMessage, type PascalAgentRequest,
} from '../desktop/pascalAgentProtocol.js';
import type { PascalScene } from '../world/explore/PascalInterior.js';
import { readPascalBuilding } from '../world/explore/PascalInterior.js';

/** Runs work on the model loaded in the AI mayor panel; rejects when there is none or it is busy. */
export type UseModel = <T>(what: string, run: (engine: LlmEngine, signal: AbortSignal) => Promise<T>) => Promise<T>;

const EDITOR_TIMEOUT_MS = 20_000;

/**
 * The bar under the building editor's title where the player describes a change in words.
 * The model loaded for the AI mayor plans it as calls to Pascal's own agent tools, and the
 * editor in the frame carries them out on the open scene, where they can be undone.
 */
export class PascalDesignAssistant {
  readonly element = document.createElement('form');
  private readonly input: HTMLInputElement;
  private readonly ask: HTMLButtonElement;
  private readonly undo: HTMLButtonElement;
  private readonly log: HTMLElement;
  private abort: AbortController | null = null;
  private requests = 0;

  constructor(private readonly frame: HTMLIFrameElement, private readonly useModel: UseModel) {
    this.element.className = 'pascal-editor-ai';
    this.element.hidden = true;
    this.element.innerHTML = `
      <input type="text" maxlength="400" autocomplete="off" aria-label="Describe a change for the AI to make"
        placeholder="Describe a change, e.g. add a bedroom in the back left corner and furnish it">
      <button class="hud-button" type="submit">Ask AI</button>
      <button class="hud-button" type="button" hidden>Undo AI changes</button>
      <div class="pascal-editor-ai-log" role="status" hidden></div>`;
    this.input = this.element.querySelector('input')!;
    [this.ask, this.undo] = this.element.querySelectorAll('button');
    this.log = this.element.querySelector('.pascal-editor-ai-log')!;
    this.element.addEventListener('submit', event => {
      event.preventDefault();
      if (this.abort) this.abort.abort();
      else void this.run();
    });
    this.undo.addEventListener('click', () => void this.takeBack());
  }

  /** Shown only while the frame holds an editor that answers the assistant. */
  setAvailable(available: boolean): void {
    if (!available) this.abort?.abort();
    if (available === !this.element.hidden) return;
    this.element.hidden = !available;
    this.undo.hidden = true;
    this.show([]);
  }

  private async run(): Promise<void> {
    const request = this.input.value.trim();
    if (!request) return;
    const own = this.abort = new AbortController();
    this.ask.textContent = 'Stop';
    this.undo.hidden = true;
    this.show([{ text: 'Reading the building…' }]);
    try {
      const lines = await this.useModel('Designing a building…', async (engine, lent) => {
        const signal = AbortSignal.any([own.signal, lent]);
        const complete = (messages: Parameters<LlmEngine['complete']>[0]) =>
          engine.complete(messages, { schema: DESIGN_PLAN_SCHEMA, maxTokens: 1200, signal });

        let briefing = await this.request<DesignBriefing>({ kind: 'describe' }, signal);
        this.show([{ text: `${engine.label} is planning…` }]);
        const messages = designMessages(briefing, request);
        let answer = await complete(messages);
        let parsed = parseDesignPlan(answer);
        if (!parsed.plan) return parsed.problems.map(text => ({ text, bad: true }));

        const lines: Line[] = [{ text: parsed.plan.summary || 'Plan' }];
        let run: DesignRun | null = null;
        // One more turn when steps were refused: the model sees why, and the building as it now is.
        for (let turn = 0; turn < 2 && parsed.plan?.steps.length; turn++) {
          signal.throwIfAborted();
          run = await this.request<DesignRun>({ kind: 'run', steps: parsed.plan.steps }, signal);
          lines.push(...parsed.problems.map(text => ({ text, bad: true })), ...run.results.map(resultLine));
          this.show(lines);
          this.undo.hidden = !run.undoable;
          if (turn || run.results.every(result => result.ok)) break;
          lines.push({ text: 'Trying the refused steps again…' });
          this.show(lines);
          briefing = await this.request<DesignBriefing>({ kind: 'describe' }, signal);
          answer = await complete(designFollowUp(messages, answer, run.results, briefing));
          parsed = parseDesignPlan(answer);
        }
        if (!run) lines.push({ text: 'Nothing to change.' });
        else if (run.undoable) lines.push(...playable(run));
        return lines;
      });
      this.show(lines);
      if (lines.every(line => !line.bad)) this.input.value = '';
    } catch (error) {
      const stopped = own.signal.aborted || (error as Error).name === 'AbortError';
      const text = stopped ? 'Stopped.'
        : (error as Error).message === 'Load a model first' ? 'No model is loaded. Go back to CityZen, load one in AI mayor, then ask again.'
        : (error as Error).message || 'The assistant could not do that.';
      this.show([{ text, bad: !stopped }]);
    } finally {
      if (this.abort === own) this.abort = null;
      this.ask.textContent = 'Ask AI';
    }
  }

  private async takeBack(): Promise<void> {
    this.undo.hidden = true;
    try {
      await this.request({ kind: 'undo' });
      this.show([{ text: 'The AI changes were undone.' }]);
    } catch (error) {
      this.show([{ text: (error as Error).message, bad: true }]);
    }
  }

  private show(lines: readonly Line[]): void {
    this.log.hidden = !lines.length;
    this.log.replaceChildren(...lines.map(line => {
      const row = document.createElement('p');
      row.textContent = line.text;
      if (line.bad) row.className = 'bad';
      return row;
    }));
    this.log.scrollTop = this.log.scrollHeight;
  }

  /** Asks the editor in the frame, which answers on the same origin or not at all. */
  private request<T>(request: PascalAgentRequest, signal?: AbortSignal): Promise<T> {
    const editor = this.frame.contentWindow;
    if (!editor || this.frame.hidden) return Promise.reject(new Error('The building editor is not open.'));
    const id = ++this.requests;
    return new Promise<T>((resolve, reject) => {
      const finish = (settle: () => void) => {
        clearTimeout(timer);
        window.removeEventListener('message', listen);
        signal?.removeEventListener('abort', stop);
        settle();
      };
      const listen = (event: MessageEvent) => {
        const reply = event.data as PascalAgentReplyMessage | undefined;
        if (event.source !== editor || event.origin !== location.origin || reply?.type !== PASCAL_AGENT_REPLY || reply.id !== id) return;
        finish(() => reply.ok ? resolve(reply.value as T) : reject(new Error(reply.error)));
      };
      const stop = () => finish(() => reject(new DOMException('Stopped', 'AbortError')));
      const timer = setTimeout(() => finish(() => reject(new Error('The building editor did not answer. Wait for it to finish loading and ask again.'))), EDITOR_TIMEOUT_MS);
      window.addEventListener('message', listen);
      signal?.addEventListener('abort', stop);
      editor.postMessage({ type: PASCAL_AGENT_REQUEST, id, request }, location.origin);
    });
  }
}

interface Line {
  text: string;
  bad?: boolean;
}

const resultLine = (result: DesignStepResult): Line =>
  ({ text: `${result.ok ? '✓' : '✗'} ${result.tool.replaceAll('_', ' ')}: ${result.detail}`, bad: !result.ok });

/** Whether CityZen can show the design as it now stands, in the importer's own words when it cannot. */
function playable(run: DesignRun): Line[] {
  try {
    readPascalBuilding(run.graph as unknown as PascalScene);
    return [];
  } catch (error) {
    return [{
      text: `CityZen can’t show this version and keeps the last one that worked: ${(error as Error).message}. Undo the AI changes or fix it in the editor.`,
      bad: true,
    }];
  }
}
