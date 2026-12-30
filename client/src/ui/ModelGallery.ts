import { StreetSigns } from '../world/StreetSigns.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createGalleryCatalog, disposeGalleryObject, type GalleryModel } from './ModelGalleryCatalog.js';
import { modelPath } from './modelPath.js';
import { bobPrompt, type ModelStats } from './bobPrompt.js';
import { formaPrompt } from './formaPrompt.js';
import { tripoPrompt } from './tripoPrompt.js';
import './styles/model-gallery.css';

/** One lazy WebGL stage for the whole collection. No city templates are mutated. */
export class ModelGallery {
  private readonly overlay = document.createElement('div');
  private readonly models = createGalleryCatalog();
  private filtered = this.models;
  private selected = this.models[0];
  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.PerspectiveCamera;
  private controls?: OrbitControls;
  private observer?: ResizeObserver;
  private model?: THREE.Object3D;
  private stats?: ModelStats;
  private copyReset?: ReturnType<typeof setTimeout>;
  private mixer?: THREE.AnimationMixer;
  private releaseModel?: () => void;
  private revision = 0;
  private visible = false;
  private autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private previousFocus: HTMLElement | null = null;
  private draco?: import('three/addons/loaders/DRACOLoader.js').DRACOLoader;
  private readonly viewport: HTMLDivElement;
  private readonly status: HTMLDivElement;
  private readonly list: HTMLDivElement;
  private readonly search: HTMLInputElement;
  private readonly category: HTMLSelectElement;
  private readonly dlc: HTMLSelectElement;

  constructor(parent: HTMLElement, private readonly onClose: () => void, private readonly streetNames?: () => [string, string]) {
    this.overlay.className = 'model-gallery';
    this.overlay.hidden = true;
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-labelledby', 'gallery-title');
    this.overlay.innerHTML = `
      <header class="gallery-header">
        <div><span class="gallery-eyebrow">CITYZEN COLLECTION</span><h2 id="gallery-title">Model gallery</h2></div>
        <button type="button" class="gallery-button" data-action="close" aria-label="Close model gallery">Back to menu <span aria-hidden="true">×</span></button>
      </header>
      <div class="gallery-body">
        <aside class="gallery-browser" aria-label="Model collection">
          <label class="gallery-search-label" for="gallery-search">Find a model</label>
          <input id="gallery-search" type="search" placeholder="Search the collection…" autocomplete="off">
          <select data-filter="category" aria-label="Filter model category"><option value="All">All categories</option>${[...new Set(this.models.map(model => model.category))].map(category => `<option>${category}</option>`).join('')}</select>
          <select data-filter="dlc" aria-label="Filter by DLC" hidden></select>
          <div class="gallery-count" aria-live="polite"></div>
          <div class="gallery-list"></div>
        </aside>
        <main class="gallery-exhibit">
          <div class="gallery-viewport" aria-label="Interactive 3D model stage">
            <div class="gallery-stage-label"><span class="gallery-eyebrow">ON THE STAGE</span><span class="gallery-stage-category"></span></div>
            <div class="gallery-status" role="status" aria-live="polite"></div>
            <div class="gallery-controls" aria-label="Stage controls">
              <button type="button" class="gallery-button" data-action="zoom-out" aria-label="Zoom out">−</button>
              <button type="button" class="gallery-button" data-action="zoom-in" aria-label="Zoom in">+</button>
              <button type="button" class="gallery-button" data-action="reset">Reset view</button>
              <button type="button" class="gallery-button" data-action="rotate" aria-pressed="true">Auto-rotate</button>
            </div>
          </div>
          <section class="gallery-details" aria-labelledby="gallery-model-name">
            <div class="gallery-detail-heading"><h3 id="gallery-model-name"></h3><div class="gallery-navigation"><button type="button" class="gallery-button" data-action="previous" aria-label="Previous model">←</button><button type="button" class="gallery-button" data-action="next" aria-label="Next model">→</button></div></div>
            <p class="gallery-description"></p>
            <div class="gallery-credit"></div>
            <div class="gallery-path"><span class="gallery-path-label">File</span><code></code><button type="button" class="gallery-button" data-action="copy-path">Copy file path</button></div>
            <div class="gallery-prompt"><button type="button" class="gallery-button" data-action="copy-bob">Copy Bob improve prompt</button><button type="button" class="gallery-button" data-action="copy-forma">Copy Forma improve prompt</button><button type="button" class="gallery-button" data-action="copy-tripo">Copy Tripo improve prompt</button><span role="status" aria-live="polite"></span><textarea readonly hidden rows="6" aria-label="Text to copy"></textarea></div>
            <p class="gallery-hint">Drag to orbit · Scroll or pinch to zoom · Arrow keys to browse · Esc to close</p>
          </section>
        </main>
      </div>`;
    parent.appendChild(this.overlay);
    this.viewport = this.overlay.querySelector('.gallery-viewport')!;
    this.overlay.querySelector('[data-action="rotate"]')!.setAttribute('aria-pressed', String(this.autoRotate));
    this.status = this.overlay.querySelector('.gallery-status')!;
    this.list = this.overlay.querySelector('.gallery-list')!;
    this.search = this.overlay.querySelector('input')!;
    this.category = this.overlay.querySelector('[data-filter="category"]')!;
    this.dlc = this.overlay.querySelector('[data-filter="dlc"]')!;
    this.refreshDlcs();
    this.search.addEventListener('input', () => this.filter());
    this.category.addEventListener('change', () => this.filter());
    this.dlc.addEventListener('change', () => this.filter());
    this.overlay.addEventListener('click', event => {
      const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
      if (action === 'close') this.hide();
      if (action === 'reset') this.resetView();
      if (action === 'zoom-in') this.zoom(0.8);
      if (action === 'zoom-out') this.zoom(1.25);
      if (action === 'next') this.browse(1);
      if (action === 'previous') this.browse(-1);
      if (action === 'copy-path') void this.copyText(modelPath(this.selected) ?? '');
      if (action === 'copy-bob') void this.copyText(bobPrompt(this.selected, this.stats));
      if (action === 'copy-forma') void this.copyText(formaPrompt(this.selected, this.stats));
      if (action === 'copy-tripo') void this.copyText(tripoPrompt(this.selected, this.stats));
      if (action === 'rotate') {
        this.autoRotate = !this.autoRotate;
        this.overlay.querySelector('[data-action="rotate"]')!.setAttribute('aria-pressed', String(this.autoRotate));
      }
    });
    // Capture before city movement and gameplay shortcuts see gallery input.
    window.addEventListener('keydown', event => {
      if (!this.visible) return;
      event.stopImmediatePropagation();
      if (event.code === 'Escape') { event.preventDefault(); this.hide(); return; }
      if (event.key === 'Tab') {
        const focusable = [...this.overlay.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea:not([hidden]), a[href], canvas')];
        const index = focusable.indexOf(document.activeElement as HTMLElement);
        if (event.shiftKey && index <= 0) { event.preventDefault(); focusable.at(-1)?.focus(); }
        else if (!event.shiftKey && (index < 0 || index === focusable.length - 1)) { event.preventDefault(); focusable[0]?.focus(); }
        return;
      }
      if ((event.target as Element).closest('input, select, textarea')) return;
      if (event.code === 'ArrowRight') { event.preventDefault(); this.browse(1); }
      if (event.code === 'ArrowLeft') { event.preventDefault(); this.browse(-1); }
      if (event.key === '+' || event.key === '=') { event.preventDefault(); this.zoom(0.8); }
      if (event.key === '-') { event.preventDefault(); this.zoom(1.25); }
    }, true);
    this.renderList();
  }

  isVisible(): boolean { return this.visible; }

  /** Add models dynamically (e.g. from a hot-loaded pngcart DLC). */
  addModels(entries: readonly GalleryModel[]): void {
    if (!entries.length) return;
    for (const entry of entries) {
      const idx = this.models.findIndex(m => m.id === entry.id);
      if (idx >= 0) this.models[idx] = entry;
      else this.models.push(entry);
    }
    this.refreshCategories();
    this.refreshDlcs();
    this.filter();
  }

  /** Remove all gallery models belonging to a hot-unloaded DLC cart. */
  removeModelsByDLC(dlcId: string): void {
    const before = this.models.length;
    for (let i = this.models.length - 1; i >= 0; i--) {
      if (this.models[i].dlcId === dlcId) this.models.splice(i, 1);
    }
    if (this.models.length === before) return;
    this.refreshCategories();
    this.refreshDlcs();
    this.filter();
  }

  private refreshCategories(): void {
    const current = this.category.value;
    const cats = [...new Set(this.models.map(m => m.category))];
    this.category.replaceChildren(
      new Option('All categories', 'All'),
      ...cats.map(c => new Option(c, c)),
    );
    this.category.value = cats.includes(current as GalleryModel['category']) ? current : 'All';
  }

  /** Lists the mounted DLCs. The filter stays hidden while there are none. */
  private refreshDlcs(): void {
    const current = this.dlc.value;
    const titles = new Map<string, string>();
    for (const { dlcId, dlcTitle } of this.models) if (dlcId) titles.set(dlcId, dlcTitle || dlcId);
    const options = [...titles].sort((a, b) => a[1].localeCompare(b[1]));
    this.dlc.replaceChildren(
      new Option('Base game & all DLCs', 'all'),
      new Option('Base game only', 'base'),
      ...options.map(([id, title]) => new Option(title, `dlc:${id}`)),
    );
    const kept = titles.size > 0 && [...this.dlc.options].some(option => option.value === current);
    this.dlc.value = kept ? current : 'all';
    this.dlc.hidden = !titles.size;
  }

  show(): void {
    if (this.visible) return;
    this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.visible = true;
    this.overlay.hidden = false;
    try {
      this.createStage();
      void this.select(this.selected);
    } catch (error) {
      console.error('Gallery renderer unavailable', error);
      this.status.textContent = 'The 3D stage could not start. Close the gallery and try again.';
    }
    this.search.focus();
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.overlay.hidden = true;
    this.revision++;
    this.clearModel();
    this.observer?.disconnect();
    this.controls?.dispose();
    if (this.scene) disposeGalleryObject(this.scene);
    this.scene = undefined;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer?.domElement.remove();
    this.renderer = undefined;
    // Its decoding workers are started again on the next Pascal piece.
    this.draco?.dispose();
    this.draco = undefined;
    this.controls = undefined;
    this.camera = undefined;
    this.onClose();
    this.previousFocus?.focus();
  }

  /** Called by the existing game loop, so closed galleries never render. */
  update(deltaTime: number): void {
    if (!this.visible || !this.renderer || !this.scene || !this.camera) return;
    if (this.controls) {
      this.controls.autoRotate = this.autoRotate && !!this.model;
      this.controls.update(deltaTime);
    }
    this.mixer?.update(deltaTime);
    this.renderer.render(this.scene, this.camera);
  }

  private createStage(): void {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    const canvas = this.renderer.domElement;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '3D stage. Drag to rotate, scroll or pinch to zoom.');
    this.viewport.prepend(canvas);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x101c2b);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.autoRotateSpeed = 0.65;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.scene.add(new THREE.HemisphereLight(0xdcefff, 0x64717e, 2.6));
    const key = new THREE.DirectionalLight(0xffeddb, 4.2); key.position.set(4, 7, 5); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x78bdff, 3); rim.position.set(-4, 3, -4); this.scene.add(rim);
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.95, 0.22, 96), new THREE.MeshStandardMaterial({ color: 0x293e50, metalness: 0.4, roughness: 0.48 }));
    stage.position.y = -0.11;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.012, 8, 96), new THREE.MeshBasicMaterial({ color: 0x86dfd0 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.006;
    this.scene.add(stage, ring);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.viewport);
    this.resize();
  }

  private resize(): void {
    if (!this.renderer || !this.camera) return;
    const { width, height } = this.viewport.getBoundingClientRect();
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.resetView();
  }

  private resetView(): void {
    if (!this.camera || !this.controls) return;
    const vertical = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const horizontal = Math.atan(Math.tan(vertical) * this.camera.aspect);
    const distance = 3.5 / Math.sin(Math.min(vertical, horizontal));
    this.controls.target.set(0, 1, 0);
    this.camera.position.set(distance * 0.62, 1 + distance * 0.42, distance * 0.66);
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = distance * 2.2;
    this.controls.update();
  }

  private zoom(factor: number): void {
    if (!this.camera || !this.controls) return;
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, this.controls.minDistance, this.controls.maxDistance));
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  private filter(): void {
    const query = this.search.value.trim().toLowerCase();
    this.filtered = this.models.filter(model => (this.category.value === 'All' || this.category.value === model.category)
      && (this.dlc.value === 'all' || this.dlc.value === (model.dlcId ? `dlc:${model.dlcId}` : 'base'))
      && `${model.name} ${model.category} ${model.description}`.toLowerCase().includes(query));
    this.renderList();
    if (this.filtered.length && !this.filtered.includes(this.selected)) void this.select(this.filtered[0]);
  }

  private renderList(): void {
    this.list.replaceChildren();
    this.overlay.querySelector('.gallery-count')!.textContent = `${this.filtered.length} of ${this.models.length} models`;
    if (!this.filtered.length) {
      const empty = document.createElement('p'); empty.className = 'gallery-empty';
      empty.textContent = 'No models found. Try another name or filter.'; this.list.append(empty);
    }
    for (const [index, model] of this.filtered.entries()) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'gallery-model-card';
      button.dataset.modelId = model.id;
      button.setAttribute('aria-pressed', String(model === this.selected));
      const number = document.createElement('span'); number.className = 'gallery-model-number'; number.textContent = String(index + 1).padStart(2, '0');
      const label = document.createElement('span');
      const name = document.createElement('strong'); name.textContent = model.name;
      const category = document.createElement('small'); category.textContent = model.category;
      label.append(name, category); button.append(number, label);
      button.addEventListener('click', () => void this.select(model)); this.list.append(button);
    }
    this.overlay.querySelectorAll<HTMLButtonElement>('.gallery-navigation button').forEach(button => { button.disabled = !this.filtered.length; });
  }

  private browse(direction: number): void {
    if (!this.filtered.length) return;
    const index = this.filtered.indexOf(this.selected);
    void this.select(this.filtered[(index + direction + this.filtered.length) % this.filtered.length]);
    this.list.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  private async copyText(text: string): Promise<void> {
    const entry = this.selected;
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch (error) {
      console.warn('Clipboard unavailable', error);
    }
    if (entry !== this.selected) return; // Browsed on while the clipboard was busy.
    this.resetCopyPrompt();
    const note = this.overlay.querySelector('.gallery-prompt span')!;
    if (copied) {
      note.textContent = 'Copied';
      this.copyReset = setTimeout(() => { note.textContent = ''; }, 2500);
    } else {
      // No clipboard access: leave the text selected, to copy by hand.
      note.textContent = 'Copy the selected text';
      const box = this.overlay.querySelector<HTMLTextAreaElement>('.gallery-prompt textarea')!;
      box.value = text; box.hidden = false; box.focus(); box.select();
    }
  }

  private resetCopyPrompt(): void {
    clearTimeout(this.copyReset);
    this.overlay.querySelector('.gallery-prompt span')!.textContent = '';
    this.overlay.querySelector<HTMLTextAreaElement>('.gallery-prompt textarea')!.hidden = true;
  }

  private clearModel(): void {
    this.mixer?.stopAllAction();
    this.mixer = undefined;
    if (this.model) {
      this.model.removeFromParent();
      if (this.releaseModel) this.releaseModel();
      else disposeGalleryObject(this.model);
    }
    this.model = undefined; this.releaseModel = undefined; this.stats = undefined;
  }

  private async select(entry: GalleryModel): Promise<void> {
    this.selected = entry;
    const revision = ++this.revision;
    this.clearModel();
    this.resetCopyPrompt();
    for (const button of this.list.querySelectorAll<HTMLButtonElement>('[data-model-id]')) button.setAttribute('aria-pressed', String(button.dataset.modelId === entry.id));
    this.overlay.querySelector('#gallery-model-name')!.textContent = entry.name;
    this.overlay.querySelector('.gallery-description')!.textContent = entry.description;
    this.overlay.querySelector('.gallery-stage-category')!.textContent = entry.category;
    const path = modelPath(entry);
    this.overlay.querySelector<HTMLElement>('.gallery-path')!.hidden = !path;
    this.overlay.querySelector('.gallery-path code')!.textContent = path ?? '';
    const credit = this.overlay.querySelector('.gallery-credit')!;
    credit.replaceChildren();
    if (entry.file) {
      const link = document.createElement('a');
      link.href = `${import.meta.env.BASE_URL}${entry.credit ?? `${entry.file.slice(0, entry.file.lastIndexOf('/'))}/ATTRIBUTION.txt`}`;
      link.textContent = 'Model credits & license'; link.target = '_blank'; link.rel = 'noopener'; credit.append(link);
    } else if (entry.dlcId) {
      const tag = document.createElement('span');
      tag.textContent = `Loaded from DLC: ${entry.dlcTitle || entry.dlcId}`;
      credit.append(tag);
    }
    this.status.textContent = 'Preparing the stage…';
    this.status.classList.remove('gallery-error');
    try {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      // The guns, the Pascal Editor's pieces and DLC models may be Draco-compressed. The decoder is only fetched for a file that is.
      const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');
      loader.setDRACOLoader(this.draco ??= new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`));
      const gltf = entry.url
        ? await loader.loadAsync(entry.url)
        : entry.file ? await loader.loadAsync(`${import.meta.env.BASE_URL}${entry.file}`) : undefined;
      const prepared = gltf && entry.prepare?.(gltf.scene);
      const animations = prepared?.animations ?? gltf?.animations ?? [];
      const result = gltf ? { object: prepared?.object ?? gltf.scene, dispose: undefined } : await entry.create!();
      if (revision !== this.revision || !this.visible || !this.scene) {
        if (result.dispose) result.dispose(); else disposeGalleryObject(result.object);
        return;
      }
      const object = result.object;
      if ((prepared || entry.category === 'People') && animations.length) {
        this.mixer = new THREE.AnimationMixer(object);
        this.mixer.clipAction(animations[0]).play();
        this.mixer.update(0);
      }
      // Measured before the gallery adds its own labels and display scale.
      const stats = measure(object, animations);
      if (entry.id === 'street-sign/street-sign') {
        const [upper, lower] = this.streetNames?.() ?? ['Your street', 'Your avenue'];
        const labels = StreetSigns.previewLabels(upper, lower); object.add(labels.group);
      }
      object.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(object);
      if (bounds.isEmpty()) throw new Error('Model has no geometry');
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const scale = 4.4 / Math.max(size.x, size.y, size.z);
      // A wrapper preserves instanced meshes and each source model's authored transforms.
      const wrapper = new THREE.Group();
      wrapper.add(object); wrapper.scale.setScalar(scale);
      wrapper.position.set(-center.x * scale, -bounds.min.y * scale + 0.012, -center.z * scale);
      this.model = wrapper; this.releaseModel = result.dispose;
      this.scene.add(wrapper);
      this.stats = stats;
      this.status.textContent = '';
      this.resetView();
    } catch (error) {
      if (revision !== this.revision || !this.visible) return;
      console.error('Gallery model unavailable', entry.id, error);
      this.status.classList.add('gallery-error');
      this.status.replaceChildren(document.createTextNode('This model could not load. '));
      const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'gallery-button'; retry.textContent = 'Retry';
      retry.addEventListener('click', () => void this.select(entry)); this.status.append(retry);
    }
  }
}

function measure(object: THREE.Object3D, clips: THREE.AnimationClip[]): ModelStats {
  object.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(object, true).getSize(new THREE.Vector3());
  const materials = new Set<string>();
  const nodes = new Set<string>();
  let triangles = 0;
  let skinned = false;
  object.traverse(child => {
    if (child.name) nodes.add(child.name);
    if (!(child instanceof THREE.Mesh)) return;
    const { index, attributes } = child.geometry as THREE.BufferGeometry;
    const copies = child instanceof THREE.InstancedMesh ? child.count : 1;
    triangles += ((index ?? attributes.position)?.count ?? 0) / 3 * copies;
    skinned ||= child instanceof THREE.SkinnedMesh;
    for (const material of [child.material].flat()) if (material.name) materials.add(material.name);
  });
  return { size: size.toArray(), triangles: Math.round(triangles), materials: [...materials], nodes: [...nodes], animations: clips.map(clip => clip.name), skinned };
}
