// Runs in headless Chrome, bundled against a ProcThreeTree (TreeGen) checkout by export-flora.mjs.
// For each requested plant: build it, reduce it to the triangle budget with TreeGen's own mesh LODs,
// export it as GLB and post the bytes and measurements back to the runner.
import * as T from 'three'
import { createTree, createMeshLOD } from './src/index.js'
import { canvasFrom } from './editor/export.js'
import { visibleGeometry } from './editor/model-export.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

const post = (path, body) => fetch(path, { method: 'POST', body })

/** The largest TreeGen mesh level at or under the budget; the full mesh when it already fits. */
function reduce(tree, budget) {
  if (tree.stats.triangles <= budget) return { model: tree, factor: 1 }
  let lo = 0.002, hi = 0.999, best = null, smallest = null
  for (let step = 0; step < 12; step++) {
    const factor = Math.sqrt(lo * hi)
    const model = createMeshLOD(tree, factor)
    const triangles = model.children.reduce((sum, m) => sum + m.geometry.index.count / 3, 0)
    if (triangles <= budget) {
      best?.model.dispose()
      best = { model, factor }
      lo = factor
    } else {
      if (!smallest || factor < smallest.factor) {
        smallest?.model.dispose()
        smallest = { model, factor, overBudget: true }
      } else model.dispose()
      hi = factor
    }
    if (hi / lo < 1.06) break
  }
  // TreeGen's coarsest level can still be over a small budget: keep that level.
  if (best) smallest?.model.dispose()
  return best ?? smallest
}

/** A canvas copy of a TreeGen map, at most `size` pixels square, encoded as WebP by the exporter. */
function webp(source, size) {
  let canvas = canvasFrom(source.image)
  if (canvas.width > size) {
    const small = document.createElement('canvas')
    small.width = small.height = size
    small.getContext('2d').drawImage(canvas, 0, 0, size, size)
    canvas = small
  }
  const map = new T.CanvasTexture(canvas)
  map.flipY = false
  map.wrapS = source.wrapS
  map.wrapT = source.wrapT
  map.colorSpace = source.colorSpace
  map.userData.mimeType = 'image/webp'
  return map
}

// Like TreeGen's own GLB export, but for a city seen from above: colour (with its cutout alpha) and
// normal maps only, as WebP; roughness and ambient occlusion become constants and vertex colours.
async function exportGlb(model, woodSize, upNormals) {
  const group = new T.Group()
  group.name = model.name
  for (const mesh of model.children) {
    if (!mesh.geometry.index.count) continue
    const wood = mesh.material.name === 'flora-wood'
    const src = mesh.material
    const mat = new T.MeshStandardMaterial({
      name: src.name, color: src.color, vertexColors: src.vertexColors, side: src.side,
      alphaTest: src.alphaTest, transparent: false, metalness: 0, roughness: wood ? 0.92 : 0.78,
      map: src.map ? webp(src.map, wood ? woodSize : Infinity) : null,
      normalMap: src.normalMap ? webp(src.normalMap, wood ? woodSize : Infinity) : null,
    })
    if (src.normalScale) mat.normalScale.copy(src.normalScale)
    const geometry = visibleGeometry(mesh.geometry)
    // Grass cards are lit from their edge-on normals: one face goes dark. Light them as the ground is.
    if (upNormals && !wood) {
      const normal = new T.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3)
      for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0)
      geometry.setAttribute('normal', normal)
      mat.normalMap = null
    }
    const copy = new T.Mesh(geometry, mat)
    copy.name = wood ? 'wood' : 'foliage'
    group.add(copy)
  }
  return new GLTFExporter().parseAsync(group, { binary: true })
}

async function run() {
  const plants = await (await fetch('/plants.json')).json()
  for (const plant of plants) {
    try {
      const tree = createTree({ species: plant.species, seed: plant.seed ?? 1, detail: plant.detail ?? 'balanced', resolution: plant.resolution })
      // The material names tell the export (and CityZen) which part is wood and which is foliage.
      const [wood, foliage] = tree.children
      if (wood) wood.material.name = 'flora-wood'
      if (foliage) foliage.material.name = 'flora-foliage'
      const { model, factor, overBudget } = reduce(tree, plant.budget)
      const bounds = new T.Box3().setFromObject(model)
      const size = bounds.getSize(new T.Vector3())
      const triangles = model.children.reduce((sum, m) => sum + (m.geometry.index.count / 3), 0)
      await post('/glb/' + plant.id, await exportGlb(model, plant.woodSize ?? plant.resolution, plant.upNormals))
      await post('/meta/' + plant.id, JSON.stringify({
        triangles, overBudget: !!overBudget, factor: +factor.toFixed(4), sourceTriangles: tree.stats.triangles,
        height: +size.y.toFixed(3), width: +Math.max(size.x, size.z).toFixed(3),
      }))
      if (model !== tree) model.dispose()
      tree.dispose()
    } catch (error) {
      await post('/error/' + plant.id, String(error?.stack || error))
    }
  }
  await post('/result', 'PASS')
}
run()
