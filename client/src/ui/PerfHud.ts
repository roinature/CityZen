import type * as THREE from 'three';

/** How often the numbers on screen change, in seconds. */
const REFRESH_SECONDS = 0.5;

/**
 * A small readout of how hard each frame is: frames per second, the slowest
 * frame, draw calls, triangles, how often the shadow map was redrawn and the
 * share of full resolution the scene is drawn at.
 * F3 shows and hides it; `?perf` in the address opens with it showing.
 *
 * three counts draw calls per render() call, and the post-processing makes
 * several per frame, so while the readout is showing it counts the whole frame
 * (scene, shadow map and post passes) and resets the count itself.
 */
export class PerfHud {
  private element = document.createElement('div');
  private visible = false;
  private elapsed = 0;
  private frames = 0;
  private worst = 0;
  private calls = 0;
  private triangles = 0;
  private shadowRedraws = 0;
  private lastShadowRedraws = 0;
  private lastFrame = 0;

  constructor(private renderer: THREE.WebGLRenderer, private shadowRedrawCount: () => number, private resolutionScale: () => number) {
    Object.assign(this.element.style, {
      position: 'fixed', left: '8px', top: '8px', zIndex: '10000',
      padding: '6px 8px', borderRadius: '6px',
      background: 'rgba(10, 14, 24, 0.78)', color: '#e8eef8',
      font: '11px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace',
      whiteSpace: 'pre', pointerEvents: 'none', display: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    this.element.setAttribute('aria-hidden', 'true');
    document.body.appendChild(this.element);
    window.addEventListener('keydown', event => {
      if (event.code !== 'F3' || event.repeat) return;
      event.preventDefault();
      this.setVisible(!this.visible);
    });
    if (new URLSearchParams(location.search).has('perf')) this.setVisible(true);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.element.style.display = visible ? 'block' : 'none';
    // Only while showing: other readers of renderer.info (the QA scripts) expect three's default.
    this.renderer.info.autoReset = !visible;
    this.renderer.info.reset();
    this.elapsed = this.frames = this.worst = this.calls = this.triangles = 0;
    this.lastShadowRedraws = this.shadowRedrawCount();
    this.lastFrame = performance.now();
  }

  /** Call once per frame, after the frame has been drawn. */
  frameDone(): void {
    if (!this.visible) return;
    // Measured here rather than taken from the game loop, which caps its step.
    const now = performance.now();
    const deltaTime = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    const info = this.renderer.info;
    this.frames++;
    this.elapsed += deltaTime;
    this.worst = Math.max(this.worst, deltaTime);
    this.calls += info.render.calls;
    this.triangles += info.render.triangles;
    info.reset();
    if (this.elapsed < REFRESH_SECONDS) return;

    const redraws = this.shadowRedrawCount();
    this.shadowRedraws = (redraws - this.lastShadowRedraws) / this.elapsed;
    this.lastShadowRedraws = redraws;
    const fps = this.frames / this.elapsed;
    const calls = Math.round(this.calls / this.frames);
    const triangles = this.triangles / this.frames;
    this.element.textContent = [
      `${fps.toFixed(0).padStart(4)} fps   worst ${(this.worst * 1000).toFixed(1)} ms`,
      `${String(calls).padStart(4)} draw calls`,
      `${(triangles / 1e6).toFixed(2).padStart(4)}M triangles`,
      `${this.shadowRedraws.toFixed(1).padStart(4)} shadow redraws/s`,
      `${(this.resolutionScale() * 100).toFixed(0).padStart(4)}% resolution`,
      `${info.memory.geometries} geometries  ${info.memory.textures} textures`,
    ].join('\n');
    this.elapsed = this.frames = this.worst = this.calls = this.triangles = 0;
  }
}
