import {
  BuildingType,
  normalizeCultureId,
  resolveStreetFurniture,
  validateCultureConfig,
  type BillboardAdEntry,
  type CultureConfig,
  type CultureZoneKind,
} from '@cityzen/shared';
import type { GalleryModel } from '../ui/ModelGalleryCatalog.js';
import {
  registerDLCBillboardAd,
  unregisterDLCBillboardAd,
} from '../world/BillboardAds.js';
import {
  buildCityStyleFromPalette,
  registerCityStyle,
  unregisterCityStyle,
} from '../world/CityStyle.js';
import {
  registerDLCBuildingModel,
  unregisterDLCBuildingModel,
} from '../world/DLCBuildingModels.js';
import {
  registerDLCVehicleModel,
  unregisterDLCVehicleModel,
} from '../world/DLCVehicleModels.js';
import {
  registerDLCBoatModel,
  unregisterDLCBoatModel,
} from '../world/DLCBoatModels.js';
import { registerDLCTrain, unregisterDLCTrain } from '../world/DLCTrainModels.js';
import {
  PACK_RESIDENTIAL_MODELS,
  registerDLCResidentialModel,
  unregisterDLCResidentialModel,
} from '../world/ResidentialModels.js';
import { PACK_PARTS, registerExtraModel, unregisterExtraModel } from '../world/ExtraModels.js';
import { MODERN_MODELS } from '../world/modernSites.js';
import { TRIPO_VEHICLES } from '../world/TripoVehicles.js';
import { TRIPO_VESSELS } from '../world/TripoVessels.js';
import { forgetAqueductKit } from '../world/Aqueduct.js';
import { forgetWallKit } from '../world/WallKit.js';
import { forgetScaffoldingProp } from '../world/ScaffoldingProp.js';
import { forgetStreetSignModel } from '../world/StreetSigns.js';
import {
  registerCultureClothing,
  unregisterCultureClothing,
} from '../world/explore/PlayerWallet.js';
import { getCulture, registerCulture, unregisterCulture } from './cultureRegistry.js';
import { readCartBundle } from './cartFile.js';

const DLC_FILE_MIME: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function mimeForPath(rel: string): string {
  const dot = rel.lastIndexOf('.');
  if (dot < 0) return 'application/octet-stream';
  return DLC_FILE_MIME[rel.slice(dot).toLowerCase()] ?? 'application/octet-stream';
}

/** Metadata exposed by pngcart for each mounted DLC cart. */
export interface PngCartDLC {
  id: string;
  title: string;
  version?: string;
  author?: string;
  /** Same-origin URL prefix where the DLC's files are served, e.g. "/__dlc/<id>/". */
  base: string;
  /** Relative paths of all files inside the DLC cart. */
  files: string[];
  /** Optional per-file URL overrides (e.g. blob: URLs when unpacked directly from a .cart.png). */
  fileUrls?: Record<string, string>;
}

export interface PngCartAPI {
  readonly dlcs: PngCartDLC[];
  getDLC(id: string): PngCartDLC | null;
  onDLCChange(fn: (event: { type: 'added' | 'removed'; dlc: PngCartDLC; dlcs: PngCartDLC[] }) => void): () => void;
}

declare global {
  interface Window {
    pngcart?: PngCartAPI;
  }
}

export interface DLCBuildingSpec {
  id: string;
  name?: string;
  description?: string;
  /** Relative path to a .glb/.gltf inside the DLC cart. */
  file: string;
  /** Lot footprint in CityZen grid cells (defaults to 3x3). */
  footprint?: { w: number; d: number };
  /** "residential" (default), "zone", or "building" (replaces a specific BuildingType). */
  kind?: 'residential' | 'zone' | 'building';
  /** Zone category when kind is "residential" or "zone". */
  zoneType?: CultureZoneKind;
  /** Optional zone densities this model spawns in. */
  densities?: Array<'low' | 'medium' | 'high'>;
  /** When kind is "building", the BuildingType this GLB replaces. */
  buildingType?: BuildingType;
  /** Optional culture id this building belongs to (defaults to global). */
  cultureId?: string;
}

export interface DLCGallerySpec {
  id: string;
  name: string;
  category?: GalleryModel['category'];
  description?: string;
  /** Relative path to a .glb/.gltf inside the DLC cart. */
  file: string;
}

/**
 * Models for the modern city that the game knows by id (TRIPO_VEHICLES, TRIPO_VESSELS and MODERN_MODELS) but does not
 * ship. The entries are written as a culture's are, so one can be moved into `cultures[0]` of an era's pack as it is.
 */
export interface DLCExtras extends Pick<CultureConfig, 'vehicles' | 'boats' | 'buildings'> {
  /** Files that the game's own code draws this pack's towns with (see PACK_PARTS). A model with a `name` joins the gallery. */
  parts?: Array<{ id: string; file: string; name?: string; description?: string; category?: GalleryModel['category'] }>;
}

/** Optional pack.json manifest placed at the root of a CityZen DLC cart. */
export interface CityZenDLCPack {
  /** For a pack without a culture: its cart's id, title and description. */
  id?: string;
  title?: string;
  description?: string;
  version?: string;
  extras?: DLCExtras;
  buildings?: DLCBuildingSpec[];
  gallery?: DLCGallerySpec[];
  /** Year & Culture scenario presets bundled with their own models, palette, and era rules. */
  cultures?: CultureConfig[];
  /** Global billboard ad images (PNG/JPG/WebP) bundled in the DLC cart. */
  billboardAds?: BillboardAdEntry[];
  /** When true, this DLC's billboardAds replace the built-in default ads. */
  exclusiveBillboardAds?: boolean;
  /** Optional ES module relative path (e.g. "plugin.js") exporting activate(ctx)/deactivate(ctx). */
  module?: string;
}

export interface DLCPluginContext {
  dlc: PngCartDLC;
  pack: CityZenDLCPack;
  base: string;
  registerResidentialModel: typeof registerDLCResidentialModel;
  registerBuildingModel: typeof registerDLCBuildingModel;
  registerVehicleModel: typeof registerDLCVehicleModel;
  registerBoatModel: typeof registerDLCBoatModel;
  registerBillboardAd: (id: string, url: string, options?: { cultureId?: string; exclusive?: boolean }) => void;
  registerCulture: (culture: CultureConfig) => void;
  registerCityStyle: typeof registerCityStyle;
  buildCityStyleFromPalette: typeof buildCityStyleFromPalette;
  addGalleryModels: (models: readonly GalleryModel[]) => void;
  notify: (message: string) => void;
}

interface DLCPluginModule {
  activate?: (ctx: DLCPluginContext) => void | Promise<void>;
  deactivate?: (ctx: DLCPluginContext) => void | Promise<void>;
}

interface MountedRecord {
  dlc: PngCartDLC;
  pack: CityZenDLCPack;
  residentialIds: string[];
  buildingModelIds: string[];
  vehicleIds: string[];
  boatIds: string[];
  trainIds: string[];
  extraIds: string[];
  billboardAdIds: string[];
  cultureIds: string[];
  styleIds: string[];
  blobUrls: string[];
  plugin?: { mod: DLCPluginModule; ctx: DLCPluginContext };
}

export interface DLCManagerOptions {
  addGalleryModels?: (models: readonly GalleryModel[]) => void;
  removeGalleryModels?: (dlcId: string) => void;
  notify?: (message: string) => void;
  fetchFn?: typeof fetch;
  importFn?: (url: string) => Promise<DLCPluginModule>;
}

function titleFromFile(file: string): string {
  const base = file.split('/').pop()?.replace(/\.[^.]+$/, '') ?? file;
  return base.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

const VALID_BUILDING_TYPES: ReadonlySet<string> = new Set(Object.values(BuildingType));

const KNOWN_EXTRAS: ReadonlySet<string> = new Set([...[...TRIPO_VEHICLES, ...TRIPO_VESSELS, ...MODERN_MODELS].map(spec => spec.id), ...PACK_RESIDENTIAL_MODELS, ...PACK_PARTS]);

function extraEntries({ extras }: CityZenDLCPack) {
  return [
    ...(extras?.vehicles ?? []).map(spec => ({ spec, category: 'Vehicles' as const })),
    ...(extras?.boats ?? []).map(spec => ({ spec, category: 'Boats' as const })),
    ...(extras?.buildings ?? []).map(spec => ({ spec, category: 'Buildings' as const })),
    ...(extras?.parts ?? []).map(spec => ({ spec, category: spec.category ?? 'Props' as const, part: true })),
  ];
}

/** Validates a CityZenDLCPack manifest against known BuildingTypes and optional cart file list. */
export function validateDLCPack(pack: CityZenDLCPack, files?: readonly string[]): string[] {
  const errors: string[] = [];
  const fileSet = files ? new Set(files.map(f => f.replace(/^\/+/, ''))) : null;
  for (const b of pack.buildings ?? []) {
    if (!b.id || !b.file) errors.push('Top-level building entry missing id or file');
    if (b.kind === 'building' && b.buildingType && !VALID_BUILDING_TYPES.has(b.buildingType)) {
      errors.push(`Top-level building "${b.id}" references unknown BuildingType "${b.buildingType}"`);
    }
    if (fileSet && b.file && !fileSet.has(b.file.replace(/^\/+/, ''))) {
      errors.push(`Top-level building "${b.id}" references missing file "${b.file}"`);
    }
  }
  for (const [id, file] of extraEntries(pack).map(({ spec }) => [spec.id, spec.file] as const)) {
    if (!id || !file) errors.push('Extras entry missing id or file');
    else if (!KNOWN_EXTRAS.has(id)) errors.push(`Extras entry "${id}" is not a model the game knows`);
    if (fileSet && file && !fileSet.has(file.replace(/^\/+/, ''))) errors.push(`Extras entry "${id}" references missing file "${file}"`);
  }
  for (const c of pack.cultures ?? []) {
    errors.push(...validateCultureConfig(c, VALID_BUILDING_TYPES, files));
  }
  return errors;
}

function resolveDLCUrl(dlc: Pick<PngCartDLC, 'base' | 'fileUrls'>, rel: string): string {
  const cleanRel = rel.replace(/^\/+/, '');
  if (dlc.fileUrls && cleanRel in dlc.fileUrls) {
    return dlc.fileUrls[cleanRel];
  }
  const cleanBase = dlc.base.endsWith('/') ? dlc.base : `${dlc.base}/`;
  return `${cleanBase}${cleanRel}`;
}

/**
 * Connects CityZen to pngcart's multi-DLC extension slot (`window.pngcart`).
 * Loads mounted DLCs at startup and hot-loads/hot-unloads them live when the
 * player toggles DLC carts in Cart Launcher.
 */
export class DLCManager {
  private readonly mounted = new Map<string, MountedRecord>();
  private unsubscribe?: () => void;
  private readonly fetchFn: typeof fetch;
  private readonly importFn: (url: string) => Promise<DLCPluginModule>;

  constructor(private readonly options: DLCManagerOptions = {}) {
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
    this.importFn = options.importFn ?? (url => import(/* @vite-ignore */ url) as Promise<DLCPluginModule>);
  }

  /** Returns currently mounted DLC records. */
  list(): PngCartDLC[] {
    return [...this.mounted.values()].map(r => r.dlc);
  }

  /** Start listening to `window.pngcart` and mount any already-attached DLCs. */
  async start(api: PngCartAPI | undefined = typeof window !== 'undefined' ? window.pngcart : undefined): Promise<void> {
    if (!api) return;
    this.stop();
    this.unsubscribe = api.onDLCChange(event => {
      if (event.type === 'added') {
        void this.mount(event.dlc, true);
      } else if (event.type === 'removed') {
        void this.unmount(event.dlc.id, true);
      }
    });
    for (const dlc of api.dlcs) {
      await this.mount(dlc, false);
    }
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  /**
   * Unpacks a .cart.png DLC file in memory (creating blob: URLs for all bundled assets)
   * and mounts it live into CityZen.
   */
  async mountCartBytes(png: Uint8Array, isHot = false): Promise<PngCartDLC> {
    const { manifest, files } = await readCartBundle(png);
    const fileUrls: Record<string, string> = {};
    const fileNames: string[] = [];
    for (const [rawName, bytes] of Object.entries(files)) {
      const cleanName = rawName.replace(/^\/+/, '');
      fileNames.push(cleanName);
      const blob = new Blob([bytes as BlobPart], { type: mimeForPath(cleanName) });
      fileUrls[cleanName] = URL.createObjectURL(blob);
    }
    const dlc: PngCartDLC = {
      id: manifest.id,
      title: manifest.title || manifest.id,
      version: manifest.version,
      author: manifest.author,
      base: '',
      files: fileNames,
      fileUrls,
    };
    try {
      await this.mount(dlc, isHot);
      return dlc;
    } catch (err) {
      for (const url of Object.values(fileUrls)) URL.revokeObjectURL(url);
      throw err;
    }
  }

  async mount(dlc: PngCartDLC, isHot = false): Promise<void> {
    if (this.mounted.has(dlc.id)) {
      await this.unmount(dlc.id, false);
    }
    const pack = await this.readPack(dlc);
    const validationErrors = validateDLCPack(pack, dlc.files.length ? dlc.files : undefined);
    if (validationErrors.length) {
      console.warn(`CityZen DLC "${dlc.id}" pack.json validation issues:`, validationErrors);
    }
    const residentialIds: string[] = [];
    const buildingModelIds: string[] = [];
    const vehicleIds: string[] = [];
    const boatIds: string[] = [];
    const trainIds: string[] = [];
    const billboardAdIds: string[] = [];
    const cultureIds: string[] = [];
    const styleIds: string[] = [];
    const galleryModels: GalleryModel[] = [];

    const registerAdEntry = (
      entry: BillboardAdEntry,
      index: number,
      scopePrefix: string,
      options: { cultureId?: string; exclusive?: boolean },
    ) => {
      const file = typeof entry === 'string' ? entry : entry.file;
      if (!file) return;
      const rawId = typeof entry === 'string' ? `ad-${index}` : (entry.id || `ad-${index}`);
      const fullId = `${scopePrefix}:${rawId}`;
      registerDLCBillboardAd(fullId, resolveDLCUrl(dlc, file), options);
      billboardAdIds.push(fullId);
    };

    for (let i = 0; i < (pack.billboardAds?.length ?? 0); i++) {
      registerAdEntry(pack.billboardAds![i], i, dlc.id, {
        exclusive: Boolean(pack.exclusiveBillboardAds),
      });
    }

    for (const b of pack.buildings ?? []) {
      const fullId = `${dlc.id}:${b.id}`;
      const url = resolveDLCUrl(dlc, b.file);
      const footprint = b.footprint ?? { w: 3, d: 3 };
      const scopedCulture = b.cultureId ? normalizeCultureId(b.cultureId) : undefined;
      if (b.kind === 'building' && b.buildingType) {
        registerDLCBuildingModel(fullId, b.buildingType, url, scopedCulture);
        buildingModelIds.push(fullId);
      } else if (!b.kind || b.kind === 'residential' || b.kind === 'zone') {
        registerDLCResidentialModel(fullId, url, footprint, scopedCulture, b.zoneType ?? 'residential', b.densities);
        residentialIds.push(fullId);
      }
      galleryModels.push({
        id: `dlc/${fullId}`,
        name: b.name || titleFromFile(b.file),
        category: 'Buildings',
        description: b.description || `${dlc.title} DLC building.`,
        url,
        dlcId: dlc.id,
        dlcFile: b.file,
      });
    }

    const extraIds: string[] = [];
    for (const { spec, category, part } of extraEntries(pack).map(entry => ({ part: false, ...entry }))) {
      if (!spec.id || !spec.file || !KNOWN_EXTRAS.has(spec.id)) continue; // Reported by validateDLCPack.
      const url = resolveDLCUrl(dlc, spec.file);
      registerExtraModel(spec.id, dlc.id, url);
      extraIds.push(spec.id);
      if (part && !spec.name) continue;
      galleryModels.push({
        id: `dlc/${dlc.id}:${spec.id}`,
        name: spec.name || titleFromFile(spec.file),
        category: spec.id === 'steampunk-airship' ? 'Aircraft' : category,
        description: spec.description || `${dlc.title} model for the modern city.`,
        url,
        dlcId: dlc.id,
        dlcFile: spec.file,
      });
    }

    for (const rawCulture of pack.cultures ?? []) {
      if (!rawCulture?.id || !rawCulture?.name) continue;
      const fullCultureId = normalizeCultureId(rawCulture.id);
      let styleId: string = rawCulture.baseStyle ?? 'classic';
      if (rawCulture.palette) {
        styleId = `culture:${fullCultureId}`;
        const style = buildCityStyleFromPalette(rawCulture.name, rawCulture.baseStyle ?? 'classic', rawCulture.palette);
        registerCityStyle(styleId, style);
        styleIds.push(styleId);
      }

      for (const b of rawCulture.buildings ?? []) {
        const fullModelId = `${fullCultureId}:${b.id}`;
        const url = resolveDLCUrl(dlc, b.file);
        const footprint = b.footprint ?? { w: 3, d: 3 };
        if (b.kind === 'building' && b.buildingType) {
          registerDLCBuildingModel(fullModelId, b.buildingType, url, fullCultureId);
          buildingModelIds.push(fullModelId);
        } else if (!b.kind || b.kind === 'residential' || b.kind === 'zone') {
          registerDLCResidentialModel(fullModelId, url, footprint, fullCultureId, b.zoneType ?? 'residential', b.densities);
          residentialIds.push(fullModelId);
        }
        galleryModels.push({
          id: `dlc/${fullModelId}`,
          name: b.name || titleFromFile(b.file),
          category: 'Buildings',
          description: b.description || `${rawCulture.name} (${dlc.title}) building.`,
          url,
          dlcId: dlc.id,
          dlcFile: b.file,
        });
      }

      for (let i = 0; i < (rawCulture.billboardAds?.length ?? 0); i++) {
        registerAdEntry(rawCulture.billboardAds![i], i, fullCultureId, {
          cultureId: fullCultureId,
        });
      }

      for (const v of rawCulture.vehicles ?? []) {
        const fullVehicleId = `${fullCultureId}:${v.id}`;
        const url = resolveDLCUrl(dlc, v.file);
        registerDLCVehicleModel(fullVehicleId, url, {
          weapon: v.weapon,
          lengthMeters: v.lengthMeters,
          speedFactor: v.speedFactor,
          serviceRole: v.serviceRole,
          cultureId: fullCultureId,
          hasLights: v.hasLights,
          drawnBy: v.drawnBy,
          draftBuild: v.draftBuild,
          name: v.name,
        });
        vehicleIds.push(fullVehicleId);
        galleryModels.push({
          id: `dlc/${fullVehicleId}`,
          name: v.name || titleFromFile(v.file),
          category: 'Vehicles',
          description: v.description || `${rawCulture.name} (${dlc.title}) vehicle.`,
          url,
          dlcId: dlc.id,
          dlcFile: v.file,
        });
      }

      for (const b of rawCulture.boats ?? []) {
        const fullBoatId = `${fullCultureId}:${b.id}`;
        const url = resolveDLCUrl(dlc, b.file);
        registerDLCBoatModel(fullBoatId, url, {
          roles: b.roles,
          cultureId: fullCultureId,
          length: b.length,
          draft: b.draft,
          crew: b.crew,
        });
        boatIds.push(fullBoatId);
        galleryModels.push({
          id: `dlc/${fullBoatId}`,
          name: b.name || titleFromFile(b.file),
          category: 'Vehicles',
          description: b.description || `${rawCulture.name} (${dlc.title}) vessel.`,
          url,
          dlcId: dlc.id,
          dlcFile: b.file,
        });
      }

      for (const t of rawCulture.trains ?? []) {
        if (!t.id || !t.kinds?.length || !t.cars?.length) continue; // Reported by validateDLCPack.
        const fullTrainId = `${fullCultureId}:${t.id}`;
        registerDLCTrain({
          id: fullTrainId, cultureId: fullCultureId, kinds: t.kinds, engineCars: t.engineCars ?? 1,
          cars: t.cars.map(car => ({ ...car, file: resolveDLCUrl(dlc, car.file) })),
        });
        trainIds.push(fullTrainId);
        for (const { file } of t.cars) {
          const id = `dlc/${fullCultureId}:train:${file}`;
          if (galleryModels.some(model => model.id === id)) continue;
          galleryModels.push({
            id,
            name: titleFromFile(file),
            category: 'Vehicles',
            description: t.description || `${rawCulture.name} (${dlc.title}) train.`,
            url: resolveDLCUrl(dlc, file),
            dlcId: dlc.id,
            dlcFile: file,
          });
        }
      }

      // Register optional era waterworks models as culture-scoped building overrides
      const ww = rawCulture.waterworksModels;
      const wwEntries: Array<[string, BuildingType, string | undefined]> = [
        ['waterworks-pump', BuildingType.WATER_PUMP_STATION, ww?.pump],
        ['waterworks-tower', BuildingType.WATER_TOWER, ww?.tower],
        ['waterworks-treatment', BuildingType.WATER_TREATMENT, ww?.treatment],
      ];
      for (const [key, bt, file] of wwEntries) {
        if (!file) continue;
        const fullModelId = `${fullCultureId}:${key}`;
        registerDLCBuildingModel(fullModelId, bt, resolveDLCUrl(dlc, file), fullCultureId);
        buildingModelIds.push(fullModelId);
      }

      // Resolve any pack-relative .svg or raster image icon files in buildingOverrides and toolbar
      const isRasterIcon = (icon: string | undefined): boolean =>
        Boolean(icon && /\.(png|webp|jpe?g)$/i.test(icon.trim()));
      const isPackIcon = (icon: string | undefined): boolean =>
        Boolean(icon && /\.(svg|png|webp|jpe?g)$/i.test(icon.trim()));
      const resolveIcon = async (icon: string | undefined): Promise<string | undefined> => {
        if (!icon) return icon;
        const trimmed = icon.trim();
        if (isRasterIcon(trimmed)) return resolveDLCUrl(dlc, trimmed);
        if (!trimmed.endsWith('.svg')) return icon;
        try {
          const res = await this.fetchFn(resolveDLCUrl(dlc, trimmed));
          if (!res.ok) return icon;
          const text = (await res.text()).trim();
          return text.startsWith('<svg') ? text : icon;
        } catch {
          return icon;
        }
      };

      let resolvedOverrides = rawCulture.buildingOverrides;
      if (resolvedOverrides) {
        const nextOverrides: NonNullable<CultureConfig['buildingOverrides']> = { ...resolvedOverrides };
        for (const [bt, ov] of Object.entries(resolvedOverrides)) {
          if (isPackIcon(ov?.icon)) {
            nextOverrides[bt as BuildingType] = { ...ov, icon: await resolveIcon(ov!.icon) };
          }
        }
        resolvedOverrides = nextOverrides;
      }

      let resolvedToolbar = rawCulture.toolbar;
      if (resolvedToolbar) {
        const nextCategories = resolvedToolbar.categories ? { ...resolvedToolbar.categories } : undefined;
        if (nextCategories) {
          for (const [k, g] of Object.entries(nextCategories)) {
            if (isPackIcon(g?.icon)) {
              nextCategories[k] = { ...g, icon: await resolveIcon(g!.icon) };
            }
          }
        }
        const nextServices = resolvedToolbar.services
          ? await Promise.all(resolvedToolbar.services.map(async g => (
              isPackIcon(g.icon) ? { ...g, icon: await resolveIcon(g.icon) } : g
            )))
          : undefined;
        const nextTools = resolvedToolbar.tools ? { ...resolvedToolbar.tools } : undefined;
        if (nextTools) {
          for (const [tool, icon] of Object.entries(nextTools)) {
            if (isPackIcon(icon)) {
              nextTools[tool as keyof typeof nextTools] = await resolveIcon(icon);
            }
          }
        }
        const nextLayerIcons = resolvedToolbar.layerIcons ? { ...resolvedToolbar.layerIcons } : undefined;
        if (nextLayerIcons) {
          for (const [layer, icon] of Object.entries(nextLayerIcons)) {
            if (isPackIcon(icon)) {
              nextLayerIcons[layer as keyof typeof nextLayerIcons] = await resolveIcon(icon);
            }
          }
        }
        resolvedToolbar = {
          ...resolvedToolbar,
          ...(nextCategories ? { categories: nextCategories } : {}),
          ...(nextServices ? { services: nextServices } : {}),
          ...(nextTools ? { tools: nextTools } : {}),
          ...(nextLayerIcons ? { layerIcons: nextLayerIcons } : {}),
        };
      }

      if (rawCulture.outfits?.length || rawCulture.shopOverrides || rawCulture.shopSign || rawCulture.shopProducts) {
        let resolvedShopOverrides = rawCulture.shopOverrides;
        if (resolvedShopOverrides) {
          const nextShopOverrides: NonNullable<CultureConfig['shopOverrides']> = { ...resolvedShopOverrides };
          for (const [kind, ov] of Object.entries(resolvedShopOverrides)) {
            if (ov?.signImage) {
              nextShopOverrides[kind as keyof typeof nextShopOverrides] = {
                ...ov,
                signImage: resolveDLCUrl(dlc, ov.signImage),
              };
            }
          }
          resolvedShopOverrides = nextShopOverrides;
        }
        const resolvedOutfits = rawCulture.outfits?.map(o => (
          o.model ? { ...o, model: resolveDLCUrl(dlc, o.model) } : o
        ));
        const resolvedShopProducts = rawCulture.shopProducts
          ? {
              ...rawCulture.shopProducts,
              ...(rawCulture.shopProducts.guns
                ? {
                    guns: rawCulture.shopProducts.guns.map(g => (
                      g.model ? { ...g, model: resolveDLCUrl(dlc, g.model) } : g
                    )),
                  }
                : {}),
            }
          : undefined;
        registerCultureClothing(
          fullCultureId,
          resolvedOutfits,
          Boolean(rawCulture.exclusiveOutfits),
          resolvedShopOverrides,
          rawCulture.shopSign,
          resolvedShopProducts,
        );
      }

      const sfResolved = resolveStreetFurniture(rawCulture.rules);
      const resolvedCulture: CultureConfig = {
        ...rawCulture,
        id: fullCultureId,
        dlcId: dlc.id,
        ...(resolvedOverrides ? { buildingOverrides: resolvedOverrides } : {}),
        ...(resolvedToolbar ? { toolbar: resolvedToolbar } : {}),
        aqueductModelUrl: rawCulture.aqueductModel ? resolveDLCUrl(dlc, rawCulture.aqueductModel) : undefined,
        wallModelUrl: rawCulture.wallModel ? resolveDLCUrl(dlc, rawCulture.wallModel) : undefined,
        scaffoldingPropModelUrl: rawCulture.scaffolding?.propModel ? resolveDLCUrl(dlc, rawCulture.scaffolding.propModel) : undefined,
        lampModelUrl: sfResolved.lampModel ? resolveDLCUrl(dlc, sfResolved.lampModel) : undefined,
        benchModelUrl: sfResolved.benchModel ? resolveDLCUrl(dlc, sfResolved.benchModel) : undefined,
        signModelUrl: sfResolved.signModel ? resolveDLCUrl(dlc, sfResolved.signModel) : undefined,
        styleId,
      };
      registerCulture(resolvedCulture);
      cultureIds.push(fullCultureId);
    }

    for (const g of pack.gallery ?? []) {
      galleryModels.push({
        id: `dlc/${dlc.id}:${g.id}`,
        name: g.name,
        category: g.category ?? 'DLC',
        description: g.description || `${dlc.title} DLC asset.`,
        url: resolveDLCUrl(dlc, g.file),
        dlcFile: g.file,
        dlcId: dlc.id,
      });
    }

    // Auto-discover .glb/.gltf files when a DLC has no explicit pack.json entries.
    if (!extraIds.length && !pack.buildings?.length && !pack.gallery?.length && !pack.cultures?.length && !pack.billboardAds?.length) {
      for (const file of dlc.files) {
        if (!/\.(glb|gltf)$/i.test(file)) continue;
        galleryModels.push({
          id: `dlc/${dlc.id}:${file}`,
          name: titleFromFile(file),
          category: 'DLC',
          description: `3D asset from ${dlc.title}.`,
          url: resolveDLCUrl(dlc, file),
          dlcFile: file,
          dlcId: dlc.id,
        });
      }
    }

    if (galleryModels.length) {
      this.options.addGalleryModels?.(galleryModels.map(m => ({ ...m, dlcTitle: dlc.title })));
    }

    const blobUrls = dlc.fileUrls
      ? Object.values(dlc.fileUrls).filter(u => u.startsWith('blob:'))
      : [];
    const record: MountedRecord = { dlc, pack, residentialIds, buildingModelIds, vehicleIds, boatIds, trainIds, extraIds, billboardAdIds, cultureIds, styleIds, blobUrls };
    this.mounted.set(dlc.id, record);

    // Older occupied-europe carts may still be saved in the browser. Their only
    // plugin put a separate campaign button over every era; that campaign is retired.
    const retiredCampaignPlugin = pack.module === 'plugin.js'
      && pack.cultures?.length === 1
      && pack.cultures[0].id === 'occupied-europe';
    if (pack.module && !retiredCampaignPlugin) {
      try {
        const mod = await this.importFn(resolveDLCUrl(dlc, pack.module));
        const ctx: DLCPluginContext = {
          dlc,
          pack,
          base: dlc.base,
          registerResidentialModel: (id, url, fp, cultureId) => {
            const fullId = id.includes(':') ? id : `${dlc.id}:${id}`;
            registerDLCResidentialModel(fullId, url, fp, cultureId ? normalizeCultureId(cultureId) : undefined);
            if (!record.residentialIds.includes(fullId)) record.residentialIds.push(fullId);
          },
          registerBuildingModel: (id, bt, url, cultureId) => {
            const fullId = id.includes(':') ? id : `${dlc.id}:${id}`;
            registerDLCBuildingModel(fullId, bt, url, cultureId ? normalizeCultureId(cultureId) : undefined);
            if (!record.buildingModelIds.includes(fullId)) record.buildingModelIds.push(fullId);
          },
          registerVehicleModel: (id, url, opts) => {
            const fullId = id.includes(':') ? id : `${dlc.id}:${id}`;
            registerDLCVehicleModel(fullId, url, opts ? { ...opts, cultureId: opts.cultureId ? normalizeCultureId(opts.cultureId) : undefined } : undefined);
            if (!record.vehicleIds.includes(fullId)) record.vehicleIds.push(fullId);
          },
          registerBoatModel: (id, url, opts) => {
            const fullId = id.includes(':') ? id : `${dlc.id}:${id}`;
            registerDLCBoatModel(fullId, url, opts ? { ...opts, cultureId: opts.cultureId ? normalizeCultureId(opts.cultureId) : undefined } : undefined);
            if (!record.boatIds.includes(fullId)) record.boatIds.push(fullId);
          },
          registerBillboardAd: (id, url, opts) => {
            const fullId = id.includes(':') ? id : `${dlc.id}:${id}`;
            registerDLCBillboardAd(fullId, url, opts);
            if (!record.billboardAdIds.includes(fullId)) record.billboardAdIds.push(fullId);
          },
          registerCulture: culture => {
            const fullId = normalizeCultureId(culture.id);
            registerCulture({ ...culture, id: fullId, dlcId: dlc.id });
            if (!record.cultureIds.includes(fullId)) record.cultureIds.push(fullId);
          },
          buildCityStyleFromPalette,
          registerCityStyle: (id, style) => {
            registerCityStyle(id, style);
            if (!record.styleIds.includes(id)) record.styleIds.push(id);
          },
          addGalleryModels: models => this.options.addGalleryModels?.(models.map(m => ({ ...m, dlcId: dlc.id, dlcTitle: dlc.title }))),
          notify: msg => this.options.notify?.(msg),
        };
        record.plugin = { mod, ctx };
        await mod.activate?.(ctx);
      } catch (err) {
        console.warn(`CityZen DLC "${dlc.id}" module failed to load:`, err);
      }
    }

    if (isHot) {
      this.options.notify?.(`DLC loaded: ${dlc.title}`);
    }
  }

  async unmount(dlcId: string, isHot = false): Promise<void> {
    const record = this.mounted.get(dlcId);
    if (!record) return;
    this.mounted.delete(dlcId);

    if (record.plugin) {
      try {
        await record.plugin.mod.deactivate?.(record.plugin.ctx);
      } catch (err) {
        console.warn(`CityZen DLC "${dlcId}" deactivate error:`, err);
      }
    }
    for (const id of record.cultureIds) {
      const culture = getCulture(id);
      const aqueduct = culture?.aqueductModelUrl, walls = culture?.wallModelUrl, sign = culture?.signModelUrl;
      const scaffoldingProp = culture?.scaffoldingPropModelUrl;
      unregisterCultureClothing(id);
      unregisterCulture(id);
      if (aqueduct) forgetAqueductKit(aqueduct);
      if (walls) forgetWallKit(walls);
      if (sign) forgetStreetSignModel(sign);
      if (scaffoldingProp) forgetScaffoldingProp(scaffoldingProp);
    }
    for (const id of record.styleIds) {
      unregisterCityStyle(id);
    }
    for (const id of record.residentialIds) {
      unregisterDLCResidentialModel(id);
    }
    for (const id of record.buildingModelIds) {
      unregisterDLCBuildingModel(id);
    }
    for (const id of record.vehicleIds) {
      unregisterDLCVehicleModel(id);
    }
    for (const id of record.boatIds) {
      unregisterDLCBoatModel(id);
    }
    for (const id of record.extraIds) unregisterExtraModel(id, dlcId);
    for (const id of record.trainIds) {
      unregisterDLCTrain(id);
    }
    for (const id of record.billboardAdIds) {
      unregisterDLCBillboardAd(id);
    }
    this.options.removeGalleryModels?.(dlcId);
    for (const url of record.blobUrls) {
      URL.revokeObjectURL(url);
    }

    if (isHot) {
      this.options.notify?.(`DLC unloaded: ${record.dlc.title}`);
    }
  }

  private async readPack(dlc: PngCartDLC): Promise<CityZenDLCPack> {
    if (!dlc.files.includes('pack.json')) return {};
    try {
      const res = await this.fetchFn(resolveDLCUrl(dlc, 'pack.json'));
      if (!res.ok) return {};
      const parsed = (await res.json()) as CityZenDLCPack;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
      console.warn(`CityZen DLC "${dlc.id}" pack.json unreadable:`, err);
      return {};
    }
  }
}
