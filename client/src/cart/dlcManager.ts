import type { BillboardAdEntry, BuildingType, CultureConfig } from '@cityzen/shared';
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
import {
  registerDLCResidentialModel,
  unregisterDLCResidentialModel,
} from '../world/ResidentialModels.js';
import { forgetAqueductKit } from '../world/Aqueduct.js';
import { getCulture, registerCulture, unregisterCulture } from './cultureRegistry.js';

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
  /** "residential" (default) or "building" (replaces a specific BuildingType). */
  kind?: 'residential' | 'building';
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

/** Optional pack.json manifest placed at the root of a CityZen DLC cart. */
export interface CityZenDLCPack {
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
  registerBillboardAd: (id: string, url: string, options?: { cultureId?: string; exclusive?: boolean }) => void;
  registerCulture: (culture: CultureConfig) => void;
  registerCityStyle: typeof registerCityStyle;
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
  billboardAdIds: string[];
  cultureIds: string[];
  styleIds: string[];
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

function resolveDLCUrl(base: string, rel: string): string {
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  return `${cleanBase}${rel.replace(/^\/+/, '')}`;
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

  async mount(dlc: PngCartDLC, isHot = false): Promise<void> {
    if (this.mounted.has(dlc.id)) {
      await this.unmount(dlc.id, false);
    }
    const pack = await this.readPack(dlc);
    const residentialIds: string[] = [];
    const buildingModelIds: string[] = [];
    const vehicleIds: string[] = [];
    const boatIds: string[] = [];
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
      registerDLCBillboardAd(fullId, resolveDLCUrl(dlc.base, file), options);
      billboardAdIds.push(fullId);
    };

    for (let i = 0; i < (pack.billboardAds?.length ?? 0); i++) {
      registerAdEntry(pack.billboardAds![i], i, dlc.id, {
        exclusive: Boolean(pack.exclusiveBillboardAds),
      });
    }

    for (const b of pack.buildings ?? []) {
      const fullId = `${dlc.id}:${b.id}`;
      const url = resolveDLCUrl(dlc.base, b.file);
      const footprint = b.footprint ?? { w: 3, d: 3 };
      const scopedCulture = b.cultureId
        ? (b.cultureId.includes(':') ? b.cultureId : `${dlc.id}:${b.cultureId}`)
        : undefined;
      if (b.kind === 'building' && b.buildingType) {
        registerDLCBuildingModel(fullId, b.buildingType, url, scopedCulture);
        buildingModelIds.push(fullId);
      } else if (!b.kind || b.kind === 'residential') {
        registerDLCResidentialModel(fullId, url, footprint, scopedCulture);
        residentialIds.push(fullId);
      }
      galleryModels.push({
        id: `dlc/${fullId}`,
        name: b.name || titleFromFile(b.file),
        category: 'Buildings',
        description: b.description || `${dlc.title} DLC building.`,
        url,
        dlcId: dlc.id,
      });
    }

    for (const rawCulture of pack.cultures ?? []) {
      if (!rawCulture?.id || !rawCulture?.name) continue;
      const fullCultureId = rawCulture.id.includes(':') ? rawCulture.id : `${dlc.id}:${rawCulture.id}`;
      let styleId: string = rawCulture.baseStyle ?? 'classic';
      if (rawCulture.palette) {
        styleId = `culture:${fullCultureId}`;
        const style = buildCityStyleFromPalette(rawCulture.name, rawCulture.baseStyle ?? 'classic', rawCulture.palette);
        registerCityStyle(styleId, style);
        styleIds.push(styleId);
      }

      for (const b of rawCulture.buildings ?? []) {
        const fullModelId = `${fullCultureId}:${b.id}`;
        const url = resolveDLCUrl(dlc.base, b.file);
        const footprint = b.footprint ?? { w: 3, d: 3 };
        if (b.kind === 'building' && b.buildingType) {
          registerDLCBuildingModel(fullModelId, b.buildingType, url, fullCultureId);
          buildingModelIds.push(fullModelId);
        } else if (!b.kind || b.kind === 'residential') {
          registerDLCResidentialModel(fullModelId, url, footprint, fullCultureId);
          residentialIds.push(fullModelId);
        }
        galleryModels.push({
          id: `dlc/${fullModelId}`,
          name: b.name || titleFromFile(b.file),
          category: 'Buildings',
          description: b.description || `${rawCulture.name} (${dlc.title}) building.`,
          url,
          dlcId: dlc.id,
        });
      }

      for (let i = 0; i < (rawCulture.billboardAds?.length ?? 0); i++) {
        registerAdEntry(rawCulture.billboardAds![i], i, fullCultureId, {
          cultureId: fullCultureId,
        });
      }

      for (const v of rawCulture.vehicles ?? []) {
        const fullVehicleId = `${fullCultureId}:${v.id}`;
        const url = resolveDLCUrl(dlc.base, v.file);
        registerDLCVehicleModel(fullVehicleId, url, {
          lengthMeters: v.lengthMeters,
          speedFactor: v.speedFactor,
          serviceRole: v.serviceRole,
          cultureId: fullCultureId,
        });
        vehicleIds.push(fullVehicleId);
        galleryModels.push({
          id: `dlc/${fullVehicleId}`,
          name: v.name || titleFromFile(v.file),
          category: 'Vehicles',
          description: v.description || `${rawCulture.name} (${dlc.title}) vehicle.`,
          url,
          dlcId: dlc.id,
        });
      }

      for (const b of rawCulture.boats ?? []) {
        const fullBoatId = `${fullCultureId}:${b.id}`;
        const url = resolveDLCUrl(dlc.base, b.file);
        registerDLCBoatModel(fullBoatId, url, {
          roles: b.roles,
          cultureId: fullCultureId,
        });
        boatIds.push(fullBoatId);
        galleryModels.push({
          id: `dlc/${fullBoatId}`,
          name: b.name || titleFromFile(b.file),
          category: 'Vehicles',
          description: b.description || `${rawCulture.name} (${dlc.title}) vessel.`,
          url,
          dlcId: dlc.id,
        });
      }

      const resolvedCulture: CultureConfig = {
        ...rawCulture,
        id: fullCultureId,
        dlcId: dlc.id,
        aqueductModelUrl: rawCulture.aqueductModel ? resolveDLCUrl(dlc.base, rawCulture.aqueductModel) : undefined,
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
        url: resolveDLCUrl(dlc.base, g.file),
        dlcId: dlc.id,
      });
    }

    // Auto-discover .glb/.gltf files when a DLC has no explicit pack.json entries.
    if (!pack.buildings?.length && !pack.gallery?.length && !pack.cultures?.length && !pack.billboardAds?.length) {
      for (const file of dlc.files) {
        if (!/\.(glb|gltf)$/i.test(file)) continue;
        galleryModels.push({
          id: `dlc/${dlc.id}:${file}`,
          name: titleFromFile(file),
          category: 'DLC',
          description: `3D asset from ${dlc.title}.`,
          url: resolveDLCUrl(dlc.base, file),
          dlcId: dlc.id,
        });
      }
    }

    if (galleryModels.length) {
      this.options.addGalleryModels?.(galleryModels);
    }

    const record: MountedRecord = { dlc, pack, residentialIds, buildingModelIds, vehicleIds, boatIds, billboardAdIds, cultureIds, styleIds };
    this.mounted.set(dlc.id, record);

    if (pack.module) {
      try {
        const mod = await this.importFn(resolveDLCUrl(dlc.base, pack.module));
        const ctx: DLCPluginContext = {
          dlc,
          pack,
          base: dlc.base,
          registerResidentialModel: (id, url, fp, cultureId) => {
            const fullId = id.includes(':') ? id : `${dlc.id}:${id}`;
            registerDLCResidentialModel(fullId, url, fp, cultureId);
            if (!record.residentialIds.includes(fullId)) record.residentialIds.push(fullId);
          },
          registerBillboardAd: (id, url, opts) => {
            const fullId = id.includes(':') ? id : `${dlc.id}:${id}`;
            registerDLCBillboardAd(fullId, url, opts);
            if (!record.billboardAdIds.includes(fullId)) record.billboardAdIds.push(fullId);
          },
          registerCulture: culture => {
            const fullId = culture.id.includes(':') ? culture.id : `${dlc.id}:${culture.id}`;
            registerCulture({ ...culture, id: fullId, dlcId: dlc.id });
            if (!record.cultureIds.includes(fullId)) record.cultureIds.push(fullId);
          },
          registerCityStyle: (id, style) => {
            registerCityStyle(id, style);
            if (!record.styleIds.includes(id)) record.styleIds.push(id);
          },
          addGalleryModels: models => this.options.addGalleryModels?.(models.map(m => ({ ...m, dlcId: dlc.id }))),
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
      const aqueduct = getCulture(id)?.aqueductModelUrl;
      unregisterCulture(id);
      if (aqueduct) forgetAqueductKit(aqueduct);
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
    for (const id of record.billboardAdIds) {
      unregisterDLCBillboardAd(id);
    }
    this.options.removeGalleryModels?.(dlcId);

    if (isHot) {
      this.options.notify?.(`DLC unloaded: ${record.dlc.title}`);
    }
  }

  private async readPack(dlc: PngCartDLC): Promise<CityZenDLCPack> {
    if (!dlc.files.includes('pack.json')) return {};
    try {
      const res = await this.fetchFn(resolveDLCUrl(dlc.base, 'pack.json'));
      if (!res.ok) return {};
      const parsed = (await res.json()) as CityZenDLCPack;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
      console.warn(`CityZen DLC "${dlc.id}" pack.json unreadable:`, err);
      return {};
    }
  }
}
