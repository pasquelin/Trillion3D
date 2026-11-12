// What a world of the raster track rests on, read from its engine's runtime (`keepWorldRuntime`) and its scene: the catalogue,
// the pool's slots and what the image asks of them, and the meshes drawn from a resource cut again with its coarser levels — a
// world's mesh is cut first on one level, then refined behind the others in the page worker
// (`../../../packages/sdk-browser/src/session/world/cuts.ts`, `refine`), and the world's image waits for them
// (`readiness.ts` there). Two worlds of one scene resting on other catalogues drew other resources.
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { drawnFromIn } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { Mesh } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'

type World = ReturnType<typeof createWorld>

const runtime = keepWorldRuntime()

/** The meshes of `world`'s scene the world draws from a resource (`drawnFromIn`), and those among them drawn from one refined with
 *  its coarser levels (its key the first one's and `/levels`, `refine`). */
function refinedMeshes(world: World) {
  const meshes = { drawn: 0, refined: 0 }
  world.scene.traverse((node) => {
    const cut = node instanceof Mesh && (drawnFromIn(world, node) as { key?: string } | undefined)
    if (!cut) return
    meshes.drawn++
    if (cut.key?.endsWith('/levels')) meshes.refined++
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
    // a mesh handed over to its refined row waits on the pages the camera asks of it, none prefetched.
    asked: {
      requested: sets.requestedCount,
      keep: sets.keepCount,
      cover: sets.coverSlots,
      drawnCoarse: sets.drawnCoarse,
      prefetched: services.residency.counters.prefetched,
    },
    meshes: refinedMeshes(world),
  }
}

/** What `restTerms` reads. */
export type RestTerms = ReturnType<typeof restTerms>
