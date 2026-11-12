// What decides the cut a world of the raster track rests on, read from its engine's runtime (`keepWorldRuntime`) and its scene: the
// streaming quality scale the pool's pressure moves (`../../../packages/sdk-browser/src/geometry/residency/poolPressure.ts`) and
// the threshold the selection was last given; the catalogue, the pool's slots and what the image asks of them; and the meshes
// drawn from a resource cut again with its coarser levels — a world's mesh is cut first on one level, then refined behind the
// others in the page worker (`../../../packages/sdk-browser/src/session/world/cuts.ts`, `refine`) —, at rest and once more after
// the reading (`later`).
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import {
  drawnFromIn,
  lastFrameOf,
} from '../../../packages/sdk-browser/src/session/world/session.ts'
import { Mesh } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'

type World = ReturnType<typeof createWorld>

/** The longest a world is followed after its reading for the refinements still on their way (`later`), in milliseconds. */
const LATER_MS = 20_000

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

/** The terms of the cut `world`, the world opened last, rests on. */
export function restTerms(world: World) {
  const rt = runtime()
  if (!rt) throw new Error('no engine runtime was kept')
  const { services, run, setup, layout } = rt,
    { residencySets: sets } = services
  return {
    scale: services.residency.qualityScale,
    threshold: run.selectionUniforms.pixelError,
    catalogue: layout.packedPages.length,
    pool: { slots: setup.geometryPool.slots, roots: setup.geometryPool.roots.slots },
    asked: {
      requested: sets.requestedCount,
      keep: sets.keepCount,
      cover: sets.coverSlots,
      drawnCoarse: sets.drawnCoarse,
    },
    meshes: refinedMeshes(world),
  }
}

/** The most meshes a world of the run drew refined at rest. */
let mostRefined = 0

/**
 * `world` after its reading, its device `device`, `atRest` of its meshes drawn refined then: frames drawn till it draws as many
 * meshes refined as the most a world of the run drew at rest — none for a world at that count —, or `LATER_MS` passed; then its
 * pages awaited and its image held. Its refined meshes, how long it was followed, and the cut its held image then shows: a world
 * whose refinements land after its reading rests on another cut once they have.
 */
export async function later(world: World, device: GPUDevice, atRest: number) {
  mostRefined = Math.max(mostRefined, atRest)
  const start = performance.now()
  let meshes = refinedMeshes(world)
  while (
    performance.now() - start < LATER_MS &&
    !(mostRefined > 0 && meshes.refined >= mostRefined)
  ) {
    await animationFrame()
    world.render()
    meshes = refinedMeshes(world)
  }
  const waitedMs = Math.round(performance.now() - start)
  await world.awaitPages()
  const frame = () => {
    world.render()
    return lastFrameOf(world)
  }
  const held = await settleBy(device, frame, 2)
  return {
    ...refinedMeshes(world),
    waitedMs,
    clusters: held?.clusters ?? null,
    selectedTriangles: held?.selectedTriangles ?? null,
  }
}

/** What `restTerms` reads. */
export type RestTerms = ReturnType<typeof restTerms>
/** What `later` reads. */
export type LaterTerms = Awaited<ReturnType<typeof later>>
