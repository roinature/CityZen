# Street names and Street Atelier

Open **Menu → Street Atelier** in an editable city. Choose Garden city, Coastal light, Old quarter or After the stars. Each collection has a repeatable local name generator: no API keys or external model calls. Reshuffle changes unpinned suggestions, individual names can be edited (1–32 characters), and pins preserve favorites during the current draft. The map highlights the selected street; the sign preview reflects the typed name. Cancel leaves city data unchanged. Apply names saves the collection and updates the city's signs. Failed saves keep the draft available for retry.

Street identity is derived from connected straight road runs, continuing across intersections. Avenue/highway lanes share one name. Separate disconnected runs can be named separately; roundabout interiors are not named as streets. Curves are represented by their straight runs. Names are stored against the covered axis/cell keys, so existing names survive extension and splitting. When named runs merge, the name covering the most cells wins; ties use lexical order. New roads use the collection's theme/seed until named explicitly. Existing names are not automatically overwritten by changing road geometry.

`CityState.streetNaming` stores theme, seed and cell assignments. `CityRoom.setStreetNames` validates the entire update before mutation, broadcasts the new city state, and marks it for persistence. The HTTP connection uses `/api/city/street-names`; the P2P connection uses the authoritative `streetNames` command. Local worlds, JSON backups and peer snapshots carry the field with the city. The server stores it in the existing `City.finances` JSONB metadata alongside tax settings; the existing finances migration must be present for database persistence. No new database migration is required. Old saves omit the optional field and receive deterministic default suggestions.

The Forma sign source now exports only the pole, collar, blades, borders and panels (496 triangles). Street names are rendered on four double-sided-facing label quads per sign from a canvas atlas. There is one extra text draw per 256 distinct names, not one material per street. Junction placement resolves both road names and rotates their labels with the sign. The Model Gallery uses the same text renderer and the current city's names. Text resources are owned by each sign collection/gallery and disposed on clear; imported body geometry remains shared and cached.

Validation:

```sh
npm run models:street-sign
npm run build -w shared
node --experimental-transform-types --test client/tests/streetNames.test.ts client/tests/streetNamesHost.test.ts
npx tsc -b server
npm run build -w client
# With a client dev server and Playwright available:
node scripts/check-street-atelier.mjs
node scripts/check-street-sign.mjs
```

Browser checks use isolated contexts and disposable city data. `PLAYWRIGHT_MODULE`, `CHROME_PATH`, `QA_URL` and `QA_OUTPUT` overrides follow the other checks. Coverage includes themed drafts, pinning, custom names, cancellation, empty-name validation, save failure/retry, desktop/mobile layouts, labels from saved street names, gallery rendering, atlas disposal and procedural loading fallback. Unit checks cover road detection, multi-lane roads, seeds, atomic validation, extensions/splits, P2P broadcasts and save/reload snapshots.
