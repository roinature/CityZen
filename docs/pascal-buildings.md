# Pascal buildings in CityZen

The scenes in [explore/plans](../client/src/world/explore/plans) are editable Pascal scene exports. CityZen reads them when it builds a residential interior in Explore mode. The cottage also has a [Pascal GLB exterior](../client/public/models/pascal-cottage/pascal-cottage.glb) that appears on low-density lots assigned the cottage design. Its front door rotates to face the street and opens the matching plan.

## Tour Juniper Court

Juniper Court is a three-storey apartment building with a Courtyard Studio on the ground floor, a one-bedroom Garden Suite on the middle floor, and a two-bedroom Family Loft with twin beds on top. CityZen uses its [Pascal scene](../client/src/world/explore/plans/juniper-court.json) for the walkable floor plans and its [Pascal GLB](../client/public/models/juniper-court/juniper-court.glb) for the finished exterior.

In each city, Juniper Court appears on the earliest developed **Medium Density Residential** building available to it. Existing imported apartment complexes keep their own model. Check the building inspector for **Juniper Court**, then approach its street door in Explore mode and press **E**. Use the lift arrows and **E** to visit the upper floors. The street exit is on the ground floor. **Edit Design** starts from Juniper Court’s furnished scene.

## Edit a building in the game

1. In the CityZen desktop app, select a developed residential lot or a high-density commercial building and choose **Edit Design**. Selecting any tile in a merged apartment building opens the same project. CityZen automatically downloads its verified editor runtime on the first opening and starts it in the background. Later openings use the cached runtime.
2. Use Pascal’s level selector to edit each floor. New medium-density apartment projects start with three floors. High-density apartment and office projects start with six. You can add or remove storeys in Pascal.
3. Pascal autosaves, and CityZen refreshes the stacked exterior and walkable floors within a few seconds. Choose **Back to CityZen**, then enter the building in Explore mode. On each floor, walk up to the lift arrows and press **E** to go up or down. The street exit is on the ground floor.

Desktop editor projects are stored under CityZen’s user app data. CityZen stops the editor process when the app quits. Web deployments can enable **Edit Design** by setting `VITE_PASCAL_URL` to their hosted Pascal service and allowing the game’s origin in Pascal’s scene API configuration.

The game caches the last playable design in the browser. They are independent of multiplayer city state and city backup files. The live preview supports up to 24 above-ground storeys with rectangular, L, U or other right-angled footprints, straight walls, doors, windows, paint swatches, and standard gable, hip, shed and flat roofs. The exterior must be closed; a wall may not run partly along the outline and partly inside it. The ground floor needs a street door on the frontmost +Z wall and a clear path to the lift. CityZen places the lift and shows every Pascal catalogue item with Pascal's own model, including pieces on tables, counters and shelves, on walls and hanging from ceilings. Only furniture standing on the floor blocks the player; rugs and anything mounted elsewhere do not. A custom upload that lives only in the editor's storage appears as a plain box. CityZen retains the last supported preview if a revision falls outside the importer’s geometry rules.

The Juniper Court walkthrough check is in [check-juniper-court.mjs](../scripts/check-juniper-court.mjs). The browser integration check is in [check-pascal-live-editor.mjs](../scripts/check-pascal-live-editor.mjs). It accepts `PASCAL_URL` and `QA_URL` for the editor and game under test. The desktop runtime integration test runs with `CITYZEN_TEST_PASCAL=1 go test ./internal/pascal`.

## Ask the AI for a change

In the web build, the editor has a bar under its title where you describe a change in words, such as "add a bedroom in the back left corner and furnish it". It uses the model loaded in **AI mayor**, so load one there first. The desktop app's editor does not have the bar.

The model answers with a short plan, and the editor carries it out with Pascal's own agent tools on the floor you are viewing. Each step is listed with what it did or why it was refused, and refused steps get one more try. **Undo AI changes** takes the whole plan back until you edit by hand; after that, use the editor's own undo. If the result breaks the importer's rules above, the bar says which one and CityZen keeps the last playable version.

| Piece | Where | What |
|---|---|---|
| Prompt, plan format, parser | [designPlan.ts](../client/src/agent/designPlan.ts) | Pure and tested ([designPlan.test.ts](../client/tests/designPlan.test.ts)) |
| The bar | [PascalDesignAssistant.ts](../client/src/ui/PascalDesignAssistant.ts) | Briefing, model turn, run, one retry, undo |
| Messages between game and editor | [pascalAgentProtocol.ts](../client/src/desktop/pascalAgentProtocol.ts) | `describe`, `run`, `undo` over `postMessage`, same origin only |
| Editor side | [agent-bridge.ts](../pascal-embed/src/agent-bridge.ts) | Checks each step against Pascal's contract and runs its operation as one undo step |

The model is offered the tools in `DESIGN_TOOLS`: `create_room`, `add_wall`, `furnish_room`, `place_in_room`, `paint`, `delete_node`, `delete_zone`, `add_level`, `duplicate_level` and `create_roof`. The editor refuses any other. To offer another of Pascal's tools, add it to `DESIGN_TOOLS`, to `FIELDS`, `DESIGN_PLAN_SCHEMA`, the TOOLS text and `readStep` in designPlan.ts, then run `npm run pascal:build`. Only tools with an entry in Pascal's `AGENT_OPERATIONS` can run this way.

[check-pascal-design-assistant.mjs](../scripts/check-pascal-design-assistant.mjs) drives the bar in a browser with a scripted model. It needs the dev server and a built editor.

## Authoring a reusable building template

1. Create or edit the design in the [Pascal Editor](https://github.com/pascalorg/editor). Codex can use the local Pascal MCP to create and edit the same projects. To restore a project from a CityZen JSON file, create a Pascal project and call `save_scene` with its `projectId`, `includeCurrentScene: false` and the parsed JSON as `graph`.
2. Run Pascal's `verify_scene` and export the scene with `export_json`. For an existing CityZen design, replace its JSON in [explore/plans](../client/src/world/explore/plans). A new design also needs an entry in [InteriorPlans.ts](../client/src/world/explore/InteriorPlans.ts) and an assignment to the building that uses it.
3. For an exterior, export a GLB after the 3D model finishes rendering. Keep the building shell, roof, exterior doors and windows. Remove Pascal's site plane and interior geometry so the model fits its CityZen lot and the game can supply the terrain. The cottage uses local +Z as the street-facing side. For an exterior revision, replace the cottage GLB along with its JSON.
4. Run the [building interiors browser check](../scripts/check-building-interiors.mjs) against the CityZen dev server. It checks room reachability, furniture collision, and the cottage entrance on all four street orientations.

## Item models

The Pascal catalogue's item models are bundled in [models/pascal-items](../client/public/models/pascal-items), one `model.glb` per item id, and listed in [PascalItemCatalog.ts](../client/src/world/explore/PascalItemCatalog.ts) for the model gallery, where they appear under **Interiors** and **Props**. Most are Draco-compressed, and the game decodes them with the three.js decoder in [public/draco](../client/public/draco).

The importer ([PascalInterior.ts](../client/src/world/explore/PascalInterior.ts)) follows each item up through whatever holds it (another item, a wall, a ceiling) to its floor, as Pascal's viewer does. The interior ([BuildingInterior.ts](../client/src/world/explore/BuildingInterior.ts)) loads the bundled copy for both the desktop editor's `/items/<id>/model.glb` and the web editor's hosted `…/items/system/<id>/model.glb`, then tries a hosted address directly. If a model still cannot load, a matching Kenney piece or a box stands in. To add items from a newer Pascal release, copy its `apps/editor/public/items/*/model.glb` into the folder and add their ids to the catalogue.

The importer reads partition door openings as walk-through passages and window positions on all four sides. Plans use eight Pascal metres per CityZen cell. The built-in single-storey templates use CityZen furniture. Live multi-storey interiors use items placed in Pascal so furnishings can differ from floor to floor.
