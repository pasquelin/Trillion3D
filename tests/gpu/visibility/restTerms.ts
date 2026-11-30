// What a world of the raster track rests on, read from its engine's runtime (`keepWorldRuntime`) and its scene: the catalogue,
// the pool's slots and what the image asks of them, and the meshes drawn from a resource cut with its coarser levels — a
// world's static mesh is cut once so (`../../../packages/sdk-browser/src/session/world/cutContent.ts`, `refinable`), and
// the world's image waits for its cut (`readiness.ts` there). Two worlds of one scene resting on other catalogues drew
// other resources.
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { drawnFromIn } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { Mesh } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { onLevels } from '../world/brushRewritePage.ts'

type World = ReturnType<typeof createWorld>

const runtime = keepWorldRuntime()

/** The meshes of `world`'s scene the world draws from a resource (`drawnFromIn`), and those among them drawn from one cut with
 *  its coarser levels (`onLevels`). */
function leveledMeshes(world: World) {
  const meshes = { drawn: 0, levels: 0 }
  world.scene.traverse((node) => {
    if (!(node instanceof Mesh) || !drawnFromIn(world, node)) return
    meshes.drawn++
    if (onLevels(world, node)) meshes.levels++
  })
  return meshes
}

/** What `world`, the world opened last, rests on. */
export function restTerms(world: World) {
  const rt = runtime()
  if (!rt) throw new Error('no engine runtime was kept')
  const { services, setup, layout } = rt,
    { residencySets: sets } = services
  return {
    catalogue: layout.packedPages.length,
    pool: { slots: setup.geometryPool.slots, roots: setup.geometryPool.roots.slots },
    // What the image asks and keeps, and the pages asked for whole sources since the world opened:
    // a mesh handed over to another row waits on the pages the camera asks of it, none prefetched.
    asked: {
      requested: sets.requestedCount,
      keep: sets.keepCount,
      cover: sets.coverSlots,
      drawnCoarse: sets.drawnCoarse,
      prefetched: services.residency.counters.prefetched,
    },
    meshes: leveledMeshes(world),
  }
}

/** What `restTerms` reads. */
export type RestTerms = ReturnType<typeof restTerms>
