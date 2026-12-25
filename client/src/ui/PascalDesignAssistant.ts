import { DESIGN_PLAN_SCHEMA, designBriefing, designFollowUp, designMessages, parseDesignPlan } from '../agent/designPlan.js';
import type { LlmEngine } from '../agent/llm.js';
import {
  PASCAL_AGENT_REPLY, PASCAL_AGENT_REQUEST,
  type DesignBriefing, type DesignRun, type DesignStep, type DesignStepResult, type PascalAgentReplyMessage, type PascalAgentRequest,
} from '../desktop/pascalAgentProtocol.js';
import type { PascalScene } from '../world/explore/PascalInterior.js';
import { readPascalBuilding } from '../world/explore/PascalInterior.js';

/** Runs work on the model loaded in the AI mayor panel; rejects when there is none or it is busy. */
export type UseModel = <T>(what: string, run: (engine: LlmEngine, signal: AbortSignal) => Promise<T>) => Promise<T>;

const EDITOR_TIMEOUT_MS = 20_000;

interface TurnTrace {
  turn: number;
  viewingLevelId: string | null;
  briefingText: string;
  rawAnswer: string;
  parsedSummary: string;
  parseProblems: string[];
  steps: DesignStep[];
  results: DesignStepResult[];
  modelMs: number;
  runMs: number;
}

interface DebugTrace {
  request: string;
  model: string;
  startedAt: string;
  totalMs: number;
  status: 'running' | 'done' | 'stopped' | 'error';
  error?: string;
  turns: TurnTrace[];
}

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
  private readonly debugBtn: HTMLButtonElement;
  private readonly log: HTMLElement;
  private readonly debugPanel: HTMLElement;
  private abort: AbortController | null = null;
  private requests = 0;
  private trace: DebugTrace | null = null;
  private debugOpen = false;

  constructor(private readonly frame: HTMLIFrameElement, private readonly useModel: UseModel) {
    this.element.className = 'pascal-editor-ai';
    this.element.hidden = true;
    this.element.innerHTML = `
      <input type="text" maxlength="400" autocomplete="off" aria-label="Describe a change for the AI to make"
        placeholder="Describe a change, e.g. add a bedroom in the back left corner and furnish it">
      <button class="hud-button" type="submit">Ask AI</button>
      <button class="hud-button" type="button" hidden>Undo AI changes</button>
      <button class="hud-button pascal-editor-ai-debug-btn" type="button" aria-expanded="false" hidden>Debug</button>
      <div class="pascal-editor-ai-log" role="status" hidden></div>
      <div class="pascal-editor-ai-debug" hidden></div>`;
    this.input = this.element.querySelector('input')!;
    [this.ask, this.undo, this.debugBtn] = this.element.querySelectorAll('button');
    this.log = this.element.querySelector('.pascal-editor-ai-log')!;
    this.debugPanel = this.element.querySelector('.pascal-editor-ai-debug')!;
    this.element.addEventListener('submit', event => {
      event.preventDefault();
      if (this.abort) this.abort.abort();
      else void this.run();
    });
    this.undo.addEventListener('click', () => void this.takeBack());
    this.debugBtn.addEventListener('click', () => {
      this.debugOpen = !this.debugOpen;
      this.debugBtn.setAttribute('aria-expanded', String(this.debugOpen));
      this.renderDebug();
    });
  }

  /** Shown only while the frame holds an editor that answers the assistant. */
  setAvailable(available: boolean): void {
    if (!available) this.abort?.abort();
    if (available === !this.element.hidden) return;
    this.element.hidden = !available;
    this.undo.hidden = true;
    this.debugBtn.hidden = true;
    this.debugOpen = false;
    this.trace = null;
    this.debugPanel.hidden = true;
    this.show([]);
  }

  private async run(): Promise<void> {
    const request = this.input.value.trim();
    if (!request) return;
    const own = this.abort = new AbortController();
    const started = performance.now();
    this.trace = {
      request,
      model: '',
      startedAt: new Date().toISOString(),
      totalMs: 0,
      status: 'running',
      turns: [],
    };
    this.debugBtn.hidden = false;
    this.renderDebug();

    this.ask.textContent = 'Stop';
    this.undo.hidden = true;
    const lines: Line[] = [];
    this.show([{ text: 'Reading the building…' }]);
    try {
      await this.useModel('Designing a building…', async (engine, lent) => {
        if (this.trace) this.trace.model = engine.label;
        const signal = AbortSignal.any([own.signal, lent]);
        const complete = (messages: Parameters<LlmEngine['complete']>[0]) =>
          engine.complete(messages, { schema: DESIGN_PLAN_SCHEMA, maxTokens: 1200, signal });

        let briefing = await this.request<DesignBriefing>({ kind: 'describe' }, signal);
        this.show([{ text: `${engine.label} is planning…` }]);
        const messages = designMessages(briefing, request);

        let modelStart = performance.now();
        let answer = await complete(messages);
        let modelMs = Math.round(performance.now() - modelStart);
        let parsed = parseDesignPlan(answer);

        const pushTurn = (turn: number, b: DesignBriefing, raw: string, p: ReturnType<typeof parseDesignPlan>, ms: number): TurnTrace => {
          const entry: TurnTrace = {
            turn,
            viewingLevelId: b.viewingLevelId,
            briefingText: designBriefing(b),
            rawAnswer: raw,
            parsedSummary: p.plan?.summary ?? '',
            parseProblems: [...p.problems],
            steps: p.plan?.steps ?? [],
            results: [],
            modelMs: ms,
            runMs: 0,
          };
          this.trace?.turns.push(entry);
          this.renderDebug();
          return entry;
        };

        let currentTurn = pushTurn(1, briefing, answer, parsed, modelMs);

        const normSummary = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
        const firstSummary = parsed.plan ? normSummary(parsed.plan.summary || 'Plan') : '';
        if (parsed.plan) lines.push({ text: parsed.plan.summary || 'Plan' });
        let run: DesignRun | null = null;
        const completedKeys = new Set<string>();
        const stepKey = (step: DesignStep) => JSON.stringify({ tool: step.tool, input: step.input });
        // One more turn when steps were refused or failed to parse: the model sees why, and the building as it now is.
        for (let turn = 0; turn < 2; turn++) {
          if (turn > 0 && parsed.plan?.summary && normSummary(parsed.plan.summary) !== firstSummary) {
            lines.push({ text: parsed.plan.summary });
          }
          let stepsToRun = parsed.plan?.steps ?? [];
          if (turn > 0 && stepsToRun.length && completedKeys.size) {
            const skipped = stepsToRun.filter(step => completedKeys.has(stepKey(step)));
            if (skipped.length) {
              stepsToRun = stepsToRun.filter(step => !completedKeys.has(stepKey(step)));
              currentTurn.parseProblems.push(
                `Skipped ${skipped.length} repeated step${skipped.length === 1 ? '' : 's'} that already succeeded on turn 1`,
              );
              currentTurn.steps = stepsToRun;
              this.renderDebug();
              if (!stepsToRun.length) {
                lines.push({ text: 'The model repeated steps that were already done; stopped.', note: true });
                this.show(lines);
                break;
              }
            }
          }
          if (!parsed.plan || !stepsToRun.length) {
            if (parsed.problems.length) lines.push(...parsed.problems.map(text => ({ text, bad: true })));
            this.show(lines);
            if (turn || !parsed.problems.length) break;
            lines.push({ text: 'Trying the refused steps again…' });
            this.show(lines);
            briefing = await this.request<DesignBriefing>({ kind: 'describe' }, signal);
            modelStart = performance.now();
            answer = await complete(designFollowUp(messages, answer, [], briefing, parsed.problems));
            modelMs = Math.round(performance.now() - modelStart);
            parsed = parseDesignPlan(answer);
            currentTurn = pushTurn(turn + 2, briefing, answer, parsed, modelMs);
            continue;
          }
          signal.throwIfAborted();
          const runStart = performance.now();
          run = await this.request<DesignRun>({ kind: 'run', steps: stepsToRun }, signal);
          currentTurn.runMs = Math.round(performance.now() - runStart);
          currentTurn.results = run.results;
          run.results.forEach((result, i) => {
            if (result.ok && stepsToRun[i]) completedKeys.add(stepKey(stepsToRun[i]!));
          });
          this.renderDebug();

          lines.push(
            ...parsed.problems.map(text => ({ text, bad: true })),
            ...run.results.flatMap(resultLines),
          );
          this.show(lines);
          this.undo.hidden = !run.undoable;
          if (turn || (run.results.every(result => result.ok) && !parsed.problems.length)) break;

          lines.push({ text: 'Trying the refused steps again…' });
          this.show(lines);
          briefing = await this.request<DesignBriefing>({ kind: 'describe' }, signal);
          modelStart = performance.now();
          answer = await complete(designFollowUp(messages, answer, run.results, briefing, parsed.problems));
          modelMs = Math.round(performance.now() - modelStart);
          parsed = parseDesignPlan(answer);
          currentTurn = pushTurn(turn + 2, briefing, answer, parsed, modelMs);
        }
        if (!run && !lines.some(line => line.bad)) lines.push({ text: 'Nothing to change.' });
        else if (run?.undoable) lines.push(...playable(run));
      });
      if (this.trace) {
        this.trace.status = 'done';
        this.trace.totalMs = Math.round(performance.now() - started);
      }
      this.show(lines);
      if (lines.every(line => !line.bad)) this.input.value = '';
    } catch (error) {
      const stopped = own.signal.aborted || (error as Error).name === 'AbortError';
      const text = stopped ? 'Stopped.'
        : (error as Error).message === 'Load a model first' ? 'No model is loaded. Go back to CityZen, load one in AI mayor, then ask again.'
        : (error as Error).message || 'The assistant could not do that.';
      if (this.trace) {
        this.trace.status = stopped ? 'stopped' : 'error';
        this.trace.error = text;
        this.trace.totalMs = Math.round(performance.now() - started);
      }
      lines.push({ text, bad: !stopped });
      this.show(lines);
    } finally {
      if (this.abort === own) this.abort = null;
      this.ask.textContent = 'Ask AI';
      this.renderDebug();
      this.logTraceToConsole();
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
      else if (line.note) row.className = 'note';
      return row;
    }));
    this.log.scrollTop = this.log.scrollHeight;
  }

  private renderDebug(): void {
    const trace = this.trace;
    if (!trace) {
      this.debugBtn.hidden = true;
      this.debugPanel.hidden = true;
      return;
    }
    const failures = trace.turns.reduce(
      (sum, t) => sum + t.parseProblems.length + t.results.filter(r => !r.ok).length,
      trace.status === 'error' ? 1 : 0,
    );
    this.debugBtn.textContent = failures ? `Debug (${failures})` : 'Debug';
    this.debugBtn.classList.toggle('has-errors', failures > 0);
    this.debugPanel.hidden = !this.debugOpen;
    if (!this.debugOpen) return;

    const header = document.createElement('div');
    header.className = 'pascal-editor-ai-debug-head';
    const meta = document.createElement('span');
    const timing = trace.status === 'running' ? 'running…' : `${(trace.totalMs / 1000).toFixed(2)}s`;
    meta.textContent = `${trace.model || 'Model'} · ${trace.turns.length} turn${trace.turns.length === 1 ? '' : 's'} · ${timing}`;
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'hud-button pascal-editor-ai-copy';
    copy.textContent = 'Copy debug log';
    copy.addEventListener('click', () => {
      void navigator.clipboard?.writeText(formatTraceText(trace)).then(() => {
        copy.textContent = 'Copied!';
        setTimeout(() => { copy.textContent = 'Copy debug log'; }, 1500);
      });
    });
    header.append(meta, copy);

    const body = document.createElement('div');
    body.className = 'pascal-editor-ai-debug-body';

    if (trace.error) {
      const err = document.createElement('p');
      err.className = 'bad';
      err.textContent = `Error: ${trace.error}`;
      body.append(err);
    }

    for (const turn of trace.turns) {
      const turnEl = document.createElement('details');
      turnEl.className = 'pascal-editor-ai-debug-turn';
      const turnFailures = turn.parseProblems.length + turn.results.filter(r => !r.ok).length;
      turnEl.open = turnFailures > 0 || turn === trace.turns[trace.turns.length - 1];

      const summary = document.createElement('summary');
      const okCount = turn.results.filter(r => r.ok).length;
      summary.textContent = `Turn ${turn.turn} — ${okCount}/${turn.results.length} ok`
        + (turnFailures ? `, ${turnFailures} failed` : '')
        + ` (model ${(turn.modelMs / 1000).toFixed(2)}s`
        + (turn.runMs ? `, editor ${turn.runMs}ms` : '') + ')';
      turnEl.append(summary);

      if (turn.parseProblems.length) {
        const list = document.createElement('div');
        list.className = 'pascal-editor-ai-debug-section';
        for (const problem of turn.parseProblems) {
          const p = document.createElement('p');
          p.className = 'bad';
          p.textContent = `Parse: ${problem}`;
          list.append(p);
        }
        turnEl.append(list);
      }

      if (turn.results.length) {
        const stepsWrap = document.createElement('div');
        stepsWrap.className = 'pascal-editor-ai-debug-section';
        turn.results.forEach((res, idx) => {
          const card = document.createElement('div');
          card.className = `pascal-editor-ai-debug-step ${res.ok ? 'ok' : 'bad'}`;
          const title = document.createElement('div');
          title.textContent = `#${idx + 1} ${res.ok ? '✓' : '✗'} ${res.tool}`
            + (res.durationMs !== undefined ? ` (${res.durationMs}ms)` : '')
            + `: ${res.detail}`;
          card.append(title);
          if (res.input && Object.keys(res.input).length) {
            const pre = document.createElement('pre');
            pre.textContent = `input: ${JSON.stringify(res.input)}`;
            card.append(pre);
          }
          if (res.notes?.length) {
            const note = document.createElement('div');
            note.className = 'note';
            note.textContent = `auto-resolved: ${res.notes.join('; ')}`;
            card.append(note);
          }
          if (res.resolvedInput) {
            const pre = document.createElement('pre');
            pre.textContent = `executed: ${JSON.stringify(res.resolvedInput)}`;
            card.append(pre);
          }
          stepsWrap.append(card);
        });
        turnEl.append(stepsWrap);
      }

      turnEl.append(
        collapsiblePre('Raw model output', turn.rawAnswer || '(empty)'),
        collapsiblePre(`Briefing sent (viewing: ${turn.viewingLevelId ?? 'none'})`, turn.briefingText),
      );
      body.append(turnEl);
    }

    this.debugPanel.replaceChildren(header, body);
  }

  private logTraceToConsole(): void {
    const trace = this.trace;
    if (!trace || trace.status === 'running') return;
    const failures = trace.turns.reduce((sum, t) => sum + t.parseProblems.length + t.results.filter(r => !r.ok).length, 0);
    console.groupCollapsed(
      `[Pascal AI] "${trace.request}" — ${trace.status}${failures ? ` (${failures} issue${failures === 1 ? '' : 's'})` : ''} [${trace.totalMs}ms]`,
    );
    console.log('Trace:', trace);
    for (const turn of trace.turns) {
      console.groupCollapsed(`Turn ${turn.turn} (model ${turn.modelMs}ms, editor ${turn.runMs}ms)`);
      console.log('Briefing:\n' + turn.briefingText);
      console.log('Raw model output:\n' + turn.rawAnswer);
      if (turn.parseProblems.length) console.warn('Parse problems:', turn.parseProblems);
      console.log('Results:', turn.results);
      console.groupEnd();
    }
    console.groupEnd();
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
  note?: boolean;
}

function resultLines(result: DesignStepResult): Line[] {
  const lines: Line[] = [{
    text: `${result.ok ? '✓' : '✗'} ${result.tool.replaceAll('_', ' ')}: ${result.detail}`,
    bad: !result.ok,
  }];
  if (result.notes?.length) {
    lines.push({ text: `  ↳ ${result.notes.join('; ')}`, note: true });
  }
  return lines;
}

function collapsiblePre(label: string, content: string): HTMLElement {
  const details = document.createElement('details');
  details.className = 'pascal-editor-ai-debug-raw';
  const summary = document.createElement('summary');
  summary.textContent = label;
  const pre = document.createElement('pre');
  pre.textContent = content;
  details.append(summary, pre);
  return details;
}

function formatTraceText(trace: DebugTrace): string {
  const out = [
    `Request: ${trace.request}`,
    `Model: ${trace.model || '(none)'}`,
    `Status: ${trace.status} (${trace.totalMs}ms) at ${trace.startedAt}`,
  ];
  if (trace.error) out.push(`Error: ${trace.error}`);
  for (const turn of trace.turns) {
    out.push(
      '',
      `=== Turn ${turn.turn} (model ${turn.modelMs}ms, editor ${turn.runMs}ms, viewing ${turn.viewingLevelId ?? 'none'}) ===`,
      '--- Briefing ---',
      turn.briefingText,
      '--- Raw model output ---',
      turn.rawAnswer,
    );
    if (turn.parseProblems.length) {
      out.push('--- Parse problems ---', ...turn.parseProblems);
    }
    if (turn.results.length) {
      out.push('--- Step results ---');
      turn.results.forEach((r, i) => {
        out.push(`${i + 1}. ${r.ok ? 'OK' : 'FAIL'} ${r.tool}: ${r.detail}`);
        if (r.input) out.push(`   input: ${JSON.stringify(r.input)}`);
        if (r.notes?.length) out.push(`   resolved: ${r.notes.join('; ')}`);
        if (r.resolvedInput) out.push(`   executed: ${JSON.stringify(r.resolvedInput)}`);
      });
    }
  }
  return out.join('\n');
}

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
