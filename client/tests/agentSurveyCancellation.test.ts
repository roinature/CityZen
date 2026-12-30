import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CityRoom, DEFAULT_AGENT_LIMITS, type MaintenancePlan } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { AgentController } = await import('../src/agent/AgentController.ts');
const { TownHalls } = await import('../src/agent/townHall.ts');

test('cancelling a town survey stops its worker, frees the mayor, and ignores the late reply', async () => {
  const room = new CityRoom('survey-qa', 'Slowford', 'p1', 'Mayor');
  const busy: boolean[] = [];
  let modelCalls = 0;
  let disposed = false;
  let reply: ((plan: MaintenancePlan | null) => void) | undefined;
  const controller = new AgentController({
    ids: () => [room.state.id], state: () => room.state,
    command: () => ({ success: true }), unlimitedMoney: () => false,
  }, { onLog() {}, onBusy: value => busy.push(value) }, new TownHalls());
  controller.setEngine({ label: 'QA', dispose() {}, complete: async () => { modelCalls++; return '{"summary":"Wait","steps":[{"op":"wait"}]}'; } });
  const internals = controller as unknown as { planner: unknown };
  internals.planner = {
    plan(_city: unknown, _options: unknown, done: typeof reply) { reply = done; },
    dispose() { disposed = true; reply?.(null); },
  };
  try {
    const pending = controller.propose(room.state.id, 'advisor', '', DEFAULT_AGENT_LIMITS);
    const cancelled = assert.rejects(pending, { name: 'AbortError' });
    assert.equal(controller.isBusy(), true);
    controller.cancel();
    await cancelled;
    assert.equal(disposed, true);
    assert.equal(controller.isBusy(), false);
    assert.equal(modelCalls, 0);
    assert.equal(internals.planner, null);
    reply?.(null);
    assert.equal(modelCalls, 0, 'an obsolete survey must not ask the model');
    assert.deepEqual(busy, [true, false]);

    internals.planner = { plan(_city: unknown, _options: unknown, done: NonNullable<typeof reply>) { done(null); }, dispose() {} };
    const next = await controller.propose(room.state.id, 'advisor', '', DEFAULT_AGENT_LIMITS);
    assert.equal(next.plan?.summary, 'Wait', 'a fresh request succeeds after cancelling');
    assert.equal(modelCalls, 1);
  } finally { controller.dispose(); }
});

test('an engine that answers after cancellation cannot post an obsolete plan', async () => {
  const room = new CityRoom('late-qa', 'Lateford', 'p1', 'Mayor');
  const halls = new TownHalls();
  let reply: ((answer: string) => void) | undefined;
  const controller = new AgentController({
    ids: () => [room.state.id], state: () => room.state,
    command: () => ({ success: true }), unlimitedMoney: () => false,
  }, { onLog() {}, onBusy() {} }, halls);
  controller.setEngine({ label: 'QA', dispose() {}, complete: () => new Promise(resolve => { reply = resolve; }) });
  (controller as unknown as { planner: unknown }).planner = { plan(_city: unknown, _options: unknown, done: (p: null) => void) { done(null); }, dispose() {} };
  try {
    const pending = controller.propose(room.state.id, 'advisor', '', DEFAULT_AGENT_LIMITS);
    const cancelled = assert.rejects(pending, { name: 'AbortError' });
    await new Promise(resolve => setTimeout(resolve));
    assert.ok(reply);
    controller.cancel();
    reply('{"summary":"Obsolete","steps":[{"op":"wait"}]}');
    await cancelled;
    assert.equal(halls.chat(room.state.id).length, 0);
    assert.equal(controller.isBusy(), false);
  } finally { controller.dispose(); }
});
