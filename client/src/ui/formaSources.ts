/** Where a gallery model's editable Forma source is, from the repository root. */
export interface FormaSource {
  /** The file to edit: a .forma script, or the build script that writes one. */
  source: string;
  /** Set when the build script writes this .forma file, so edits to it are lost. */
  generated?: string;
  /** The command that rebuilds and checks what the game loads. */
  build: string;
}

const MODELS = 'client/public/models';
const prop = (name: string): FormaSource => ({ source: `${MODELS}/${name}/${name}.forma`, build: `npm run models:${name}` });
const generated = (name: string): FormaSource => ({
  source: `scripts/build-${name}.mjs`, generated: `${MODELS}/${name}/${name}.forma`, build: `npm run models:${name}`,
});

/** Gallery ids of the base game's models that are already made with Forma. */
export const FORMA_SOURCES: Readonly<Record<string, FormaSource>> = {
  'fire-hydrant/fire-hydrant': prop('fire-hydrant'),
  'street-sign/street-sign': prop('street-sign'),
  'streetlight/streetlight': prop('streetlight'),
  'trash-bin/trash-bin': prop('trash-bin'),
  trans_airport: generated('airport'),
  energy_nuclear_plant: generated('nuclear-plant'),
  water_pump_station: generated('pumping-station'),
};
