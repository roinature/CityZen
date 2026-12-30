import * as THREE from 'three';

/**
 * Snow settled on what is built: roofs, ledges, lot paving, street trees and lawns. Materials
 * take it on only once a snowy climate is on screen, so the others never pay
 * for it, and one shared amount turns it off again.
 */

/** 0 none, 1 everything that faces the sky is white. Shared by every material. */
export const snowCover = { value: 0 };

export function setSnowCover(amount: number): void {
  snowCover.value = THREE.MathUtils.clamp(amount, 0, 1);
}

/** Settled snow, in linear colour. */
export const SNOW_GLSL = 'vec3(0.80, 0.85, 0.92)';

/** Marks the programs with snow in them. */
const SNOWY = '|snow';
/** Rooms, seen through a window or an open door, and things snow slides off or melts into. */
const SHELTERED = /interior|indoor|floor|glass|window|water|glow/i;
const LIGHTS = /#include <lights_(physical|lambert|phong)_fragment>/;

function whiten(material: THREE.Material): void {
  const compile = material.onBeforeCompile;
  // By default a program is told apart by onBeforeCompile's own text, which would now be the same for all.
  const ownKey = material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey;
  const key = ownKey ? material.customProgramCacheKey.bind(material) : () => compile.toString();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    // Either the road surface, which clears its streets and whitens its lawns itself, or snow is already in it.
    if (shader.fragmentShader.includes('uniform float snowCover;')) return;
    const lights = LIGHTS.exec(shader.fragmentShader);
    if (!lights || !shader.vertexShader.includes('#include <project_vertex>')) return;
    shader.uniforms.snowCover = snowCover;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSnowXZ;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 snowAt = vec4(transformed, 1.0);
          #ifdef USE_BATCHING
            snowAt = batchingMatrix * snowAt;
          #endif
          #ifdef USE_INSTANCING
            snowAt = instanceMatrix * snowAt;
          #endif
          vSnowXZ = (modelMatrix * snowAt).xz;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSnowXZ;\nuniform float snowCover;')
      .replace(lights[0], `{
          // How far the surface faces the sky; pitched roofs hold snow, walls do not.
          float snowUp = dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float snowDrift = 0.5 + 0.25 * sin(vSnowXZ.x * 5.3 + 1.7 * sin(vSnowXZ.y * 3.1)) + 0.25 * sin(vSnowXZ.y * 6.7 + 1.3 * sin(vSnowXZ.x * 2.3));
          #ifdef USE_ALPHATEST
            // Leaves face every way: the snow is on the crown, not on each of them.
            float snowLies = snowCover * smoothstep(-0.5, 0.7, snowUp + 0.3 * snowDrift);
          #else
            float snowLies = snowCover * smoothstep(0.32, 0.62, snowUp - 0.12 * snowDrift);
          #endif
          diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_GLSL}, snowLies * 0.94);
          totalEmissiveRadiance *= 1.0 - snowLies;
          ${lights[1] === 'physical' ? 'roughnessFactor = mix(roughnessFactor, 0.92, snowLies);\n          metalnessFactor *= 1.0 - snowLies;' : ''}
        }
        ${lights[0]}`);
  };
  material.customProgramCacheKey = () => key() + SNOWY;
  material.needsUpdate = true;
}

/** Let snow settle on everything under `root` that it hasn't yet. Cheap to call again as models arrive. */
export function settleSnow(root: THREE.Object3D): void {
  if (SHELTERED.test(root.name)) return;
  if (root instanceof THREE.Mesh) {
    for (const material of Array.isArray(root.material) ? root.material : [root.material]) {
      // Asked of the material as it is now: one that finishes construction may get its bare shader back.
      if (material.customProgramCacheKey().includes(SNOWY)) continue;
      const lit = material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshLambertMaterial
        || material instanceof THREE.MeshPhongMaterial;
      if (lit && !material.transparent && !SHELTERED.test(material.name)) whiten(material);
    }
  }
  for (const child of root.children) settleSnow(child);
}
