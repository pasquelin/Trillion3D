// The stated world drawn by a session on a mocked device, as the proofs of its late actors
// (`lateActors.ts`) share it: what comes with a cell, and what the session refuses.
import type { TestContext } from 'node:test'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { session } from '../../placement/append/appendSession.fixture.ts'
import { joinLandedRoots } from '../../placement/webgpuGrownCut.ts'
import { addWebgpuWorldRoots } from '../../placement/append/webgpuAppendWorld.ts'
import { servedWorld } from '../../geometry/hlod/worldIndexed.fixture.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The surfaces of the stated world's actors, each `more` of its rank. */
export const surfacesOf = (more: (k: number) => object = () => ({})) =>
  Array.from({ length: 64 }, (_, k) => G.basicSurface({ color: k + 1, ...more(k) }))

/** An image of `rt` but for its drawing: its entry, its streaming update, the pool's pages told to
 *  the cut. */
async function imageOf(rt: WebgpuPagesRuntime) {
  const { clusters } = rt.layout
  joinLandedRoots(rt)
  rt.services.queueCutResidency()
  rt.services.syncClusters()
  rt.run.gpuSelection!.updateResidency(clusters.residency, clusters.residencyChanges)
  clusters.clearResidencyChanges()
  rt.run.frame++
  await new Promise((resolve) => setTimeout(resolve))
}

/** The served world, its actors wearing `surfaces`, and a session: drawing it, or `beside` it. */
async function opened(t: TestContext, surfaces: readonly PageSurface[], beside: boolean) {
  const world = await servedWorld(t)
  world.roots.wear(surfaces)
  // A session open on a glass has its view's front layer: a glass joins it with no image drawn.
  const own = beside ? G.standardSurface({ transparent: true, opacity: 0.5 }) : undefined
  const { rt, dispose } = await session(1, undefined, own, {
    ...{ worldRoots: beside ? undefined : world.roots, slotFloor: 1 },
    readGeometryPage: (url: string) => world.queue.readBytes(url, world.queue.signal),
    forgetPages: (urls: readonly string[]) => world.queue.forget(urls),
  })
  t.after(dispose)
  const actorOf = () =>
    rt.layout.selectionRoots.find(({ hlod }) => hlod?.cell === world.lower.cell)!
  return { ...world, rt, actorOf, image: () => imageOf(rt) }
}

/** The served world drawn by a session, its actors wearing `surfaces`. */
export async function drawn(t: TestContext, surfaces: readonly PageSurface[] = surfacesOf()) {
  const world = await opened(t, surfaces, false)
  return { ...world, actor: world.actorOf() }
}

/** The served world beside a session that runs without it: `join` has it join, images drawn till it
 *  has, `first` ahead of them. */
export async function joining(t: TestContext, surfaces: readonly PageSurface[] = surfacesOf()) {
  const world = await opened(t, surfaces, true),
    { rt, image, roots } = world
  const join = async (first?: () => Promise<void>) => {
    let settled = false
    const joined = addWebgpuWorldRoots(rt, roots).finally(() => (settled = true))
    // Its refusal is the caller's to read, once the images drawn meanwhile end.
    joined.catch(() => undefined)
    await first?.()
    while (!settled) await image()
    // Its roots wait for the cut made over them.
    for (let k = 0; k < 400 && rt.growth?.roots.length; k++) await image()
    return joined
  }
  return { ...world, join }
}
