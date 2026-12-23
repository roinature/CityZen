# AI mayor

A local language model that reads a town and answers with a plan of game commands. It runs either
in the browser on WebGPU (WebLLM) or on a local OpenAI-compatible server (Ollama, LM Studio,
llama.cpp). Nothing leaves the machine.

Open it from the right-hand toolbar (**AI mayor**, under Auto maintain).

- **Advisor**: *Ask for a plan* for the town on screen. The plan lists each step and why;
  nothing happens until **Apply plan**.
- **Autopilot**: goes round the player's towns one at a time, asks for a plan, and carries it
  out. It rests between towns and skips them while the game is paused. By default the built-in
  Auto maintain keeps running underneath, with the player's settings or, if it is off, its
  defaults at 30% of the treasury per run; *Keep Auto maintain running under autopilot* turns
  that off so the model runs the towns alone. The model is told which categories Auto maintain
  is covering, so it can leave routine upkeep to it.

The **scenario and instructions** box is the player's goal in their own words (the chips fill in
ready-made ones). **Limits** bound every plan, whoever made it: the share of the treasury one step
may spend, and whether the model may build, change taxes or borrow. *Connect what it builds* (on
by default) follows any plan that built, zoned or laid roads with an Auto maintain run for power,
water, sewage, police and fire (`AGENT_CONNECT_CATEGORIES`), leaving out categories the plan
already maintained after its last build. Roads and lots alone don't grow; this is what makes them
count. The extra step shows in the plan as *Then: …*.

## The town hall

Every town the player runs has its own AI administration. Its mayor is drawn from the town's id: a name, two traits (frugal, bold, green, cautious, populist, technocrat, builder, dutiful) and a manner of speaking, all of which go into the model's instructions. So each town's mayor decides and talks differently, and the same town always has the same one.

- **Long-term plans.** The mayor keeps an agenda of up to 5 open goals (`goal`, `closeGoal`). Every turn's prompt carries the agenda with each goal's age, and the mayor is told to move the oldest one forward. Each member can also leave one `note` per turn; their last three come back on their next turn.
- **Staff.** The mayor can create up to 4 roles with `hire`, choosing the title, a department and a brief, and can `dismiss` them. Each hire is another AI with its own character. Staff take turns after the mayor, round and round, and may only use their department's commands: a step outside it is refused before it reaches the game.
- **Group chat.** **Town hall chat** on the right-hand toolbar opens a side panel for the town on screen. Each model query's `thought` appears there as a message from whoever took the turn, followed by what their steps did. A badge on the button counts messages that arrived while it was closed.
- **The player in the chat.** What the player writes is posted and shown to the members as an order on their next turn (the last 8 messages go into each prompt). A message that names a member, by name, title or `@id`, is answered by them next; otherwise the mayor answers. On autopilot the answer is carried out at once. Otherwise it arrives as a plan with **Go ahead** and **Not now**.

| Department | Commands | Upkeep categories | May build |
|---|---|---|---|
| finance | `setTaxes`, `takeLoan`, `repayLoan` | | |
| utilities | `maintain`, `build`, `upgrade`, `setPumpLevel` | power, water, sewage | power plants, water and sewage works |
| planning | `maintain`, `zone`, `road`, `streets`, `build`, `upgrade` | zoning, zones | bus depot |
| services | `maintain`, `build`, `upgrade` | police, fire, health, education, culture, parks | stations, clinics, schools, arts, parks, city hall |

The administration and the chat are kept in this browser's local storage, per town (`cityzen_town_hall:<town id>`). Other players in the world do not see them. The player's limits apply to every member.

The loaded model also powers the building editor's **Ask AI** bar; see [Pascal buildings](pascal-buildings.md#ask-the-ai-for-a-change). The mayor waits while it is in use.

## How it fits together

| Piece | Where | What |
|---|---|---|
| Briefing, API, parser, executor | `shared/src/logic/agentPlan.ts` | Pure and tested (`shared/tests/agentPlan.test.ts`) |
| Engines | `client/src/agent/llm.ts`, `llmWorker.ts` | WebLLM in a worker; OpenAI-compatible `fetch` |
| Administration | `shared/src/logic/agentStaff.ts` | Personas, agenda, notes, turn order, the member's prompt (`shared/tests/agentStaff.test.ts`) |
| Controller | `client/src/agent/AgentController.ts` | Survey → prompt → parse → execute; autopilot loop; answers chat messages |
| Town halls | `client/src/agent/townHall.ts` | Each town's administration and chat, saved in the browser |
| Panel | `client/src/ui/AgentPanel.ts` | Settings, plan view, activity log |
| Chat | `client/src/ui/CityChatPanel.ts` | The group chat side panel |

One request goes like this:

1. **Survey.** The Auto maintain planner runs in its worker with no budget limit, so the model
   sees what each category would cost and any notes (for example "no free land for…").
2. **Prompt.** `staffMessages` picks whose turn it is and builds their prompt. `agentSystemPrompt(mode, context)` holds who they are (`context.seat`), their commands and the rules; the town hall, agenda, notes and recent chat go in ahead of the report.
   `agentBriefing(city, survey)` is a compact text report: money, income, taxes, demand, loans,
   utilities, zones, facilities, the cheapest upgrades with their ids, and the survey. Both stay
   small enough for a 3B model's context. The panel shows the exact system prompt under
   *The API and rules the model is given*.
3. **Answer.** The model returns `{"thought": "...", "summary": "...", "note": "...", "steps": [...]}`. Engines that support it are
   held to `AGENT_PLAN_SCHEMA`. `parseAgentPlan` copes with thinking tags, code fences and stray
   prose. It drops steps that don't check out (unknown ops, buildings it may not place, missing
   ids) and reports each one, instead of rejecting the whole plan.
4. **Execute.** `executeAgentPlan` checks each step against the limits and then runs it as the
   same host command the game's own buttons send (`maintain`, `tax`, `place`, `buildingUpgrade`,
   `loanTake`, …) through `P2PGameClient.runTownCommand`. A step that fails doesn't stop the rest.

The model never works cell by cell. Infrastructure goes through `maintain`, which steers the
deterministic planner by category and budget. `build` takes a building type and an optional
`near` point, and the executor finds the nearest open roadside site. Roads work the same way: the
model names a target point, and `shared/src/logic/agentRoads.ts` routes the road (Dijkstra over
cell and heading, so turns cost extra) or lays out a block with the game's zone-street planner.
Avenues (2 wide) and highways (3 wide) are routed over their anchor cell with the whole
width-by-width square clear, so they fit through turns; at a turn the corner square is filled by
the new leg. They may cross one-cell streets, which they are built over, but never cut into other
wide roads, rail, water or buildings.
The briefing lists where the roads span and the nearest open land on each side of town, so the
model has coordinates to aim at.

## Commands

| op | fields | runs |
|---|---|---|
| `maintain` | `categories[]`, `budgetShare` 0–1, `modernize?` | Auto maintain, capped by the spend limit; *keep solvent* applies |
| `setTaxes` | `residential?`, `commercial?`, `industrial?` (1–25) | `tax` |
| `takeLoan` | `amount`, `termDays` | `loanTake` (rounded to the bank's steps and terms) |
| `repayLoan` | `loanId` | `loanRepay` |
| `upgrade` | `buildingId` | `buildingUpgrade` |
| `build` | `type` (see `AGENT_BUILDABLE`), `near?` | `place` at the nearest roadside site |
| `setPumpLevel` | `buildingId`, `level` | `buildingPumpLevel` |
| `zone` | `kind` (residential/commercial/industrial), `lots` (1–40), `density?` (low/medium/high), `near?` | `placeBatch` on the empty cells within 2 of a paved road nearest `near`, trimmed to the spend limit; needs *may build, zone and lay streets* (as do `build`, `road` and `streets`) |
| `road` | `to`, `from?`, `kind?` (street/avenue/highway) | `placeBatch` of `road_street`, `road_avenue` or `road_highway`, one stroke per straight run, routed from the nearest paved road (or `from`) around buildings, water and rail; streets reuse existing roads on the way; at most 80 pieces |
| `streets` | `near`, `size?` (small/medium/large: 9, 13 or 17 cells square) | a block of streets from `planZoneStreets` on the open land nearest `near`; refused unless it joins a paved road |
| `wait` | | nothing |
| `goal` | `goal`, `owner?` (mayor or a staff id) | adds a goal to the agenda; mayor only |
| `closeGoal` | `goalId`, `outcome` (done/dropped) | closes a goal; the mayor, or the goal's owner |
| `hire` | `title`, `department`, `brief?` | adds a member of staff; mayor only |
| `dismiss` | `staffId` | removes one; their goals return to the mayor |

To add a command: add it to `AgentStep`, `TOWN_OPS`, `AGENT_PLAN_SCHEMA`, the `commands` list in
`agentSystemPrompt`, `readStep` (validation) and `runStep` (execution), give it to the departments
that should have it in `AGENT_DEPARTMENTS`, then add a test.

`scripts/check-town-hall-chat.mjs` drives the chat in a browser with a scripted model. It needs the dev server.

## Models

WebGPU needs a recent Chrome or Edge, or Safari 26 or later. The first load downloads the
weights; after that WebLLM serves them from the browser's cache. *Qwen 2.5 3B* is the default and
the smallest model that reliably follows the format. *Qwen 2.5 7B* makes better plans if the GPU
has the memory. The WebLLM runtime (about 6 MB) loads only when a model is started, and is kept
out of the offline precache.

For a local server, point the panel at its `/v1` address. Ollama only answers pages it trusts,
so start it with, for example, `OLLAMA_ORIGINS=http://localhost:5173 ollama serve` (add the
deployed site's origin too).
