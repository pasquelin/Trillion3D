/**
 * THE MESHES A CHANGE LIST TOOK AWAY WHILE IT BROUGHT OTHERS: each drawn as it was until every mesh
 * that list brought draws, then let go in the write that draws them (`contents.ts`, `handOver`), as
 * the GPU scene applies the removals and the adds of one change set together, before the frame
 * that draws them (`FScene::Update`, its `PrimitiveUpdates`). A page that replaces a mesh by its
 * rebuilt copy in one frame never shows an image with neither, nor one with both: the copy's
 * resource is cut off the frame and joins the session over the frames that follow
 * (`joinNextFrame.test.ts`), the mesh it replaces drawn meanwhile. A list that only takes meshes
 * away lets them go at once; a mesh it brought that leaves before it draws hands its wait on to the
 * list that took it away, if that one brought others. A mesh brought back while it leaves stays.
 * The wait is bounded as a hand-over's is (`residentWait.ts`, `LIVE_MS`).
 */
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { LIVE_MS } from './residentWait.ts'

/** The meshes one change list took away, `leavers`, drawn until those it brought, `awaited`, are
 *  drawn as far as they will be; `waited` counts the time it waited (`LIVE_MS`). */
type Leaving = { leavers: Set<Mesh>; awaited: Set<Mesh>; waited: number }

/** The change lists whose meshes leave once those they brought draw. */
export type Leavings = Leaving[]

/**
 * A change list took `removed` away and brought `added`: returns the meshes let go now — every one
 * when it brought none, else those `drawn` says draw from no row —, the others drawn until `added`
 * draw. A mesh `added` that was leaving stays, and a mesh `removed` that a list before waited for
 * waits no more: what that list took away waits for `added` too, with the rest that list brought,
 * or goes now when none came.
 */
export function leave(
  leavings: Leavings,
  removed: readonly Mesh[],
  added: readonly Mesh[],
  drawn: (mesh: Mesh) => boolean,
) {
  const now: Mesh[] = []
  if (!removed.length && !leavings.length) return now
  for (const mesh of added) for (const { leavers } of leavings) leavers.delete(mesh)
  const list: Leaving = { leavers: new Set(), awaited: new Set(added), waited: 0 }
  for (const mesh of removed) {
    for (const before of leavings) {
      if (!before.awaited.delete(mesh) || !added.length) continue
      for (const leaver of before.leavers) list.leavers.add(leaver)
      for (const other of before.awaited) list.awaited.add(other)
      before.leavers.clear()
    }
    if (added.length && drawn(mesh)) list.leavers.add(mesh)
    else now.push(mesh)
  }
  if (list.leavers.size) leavings.push(list)
  return now.concat(settle(leavings, () => false, 0))
}

/**
 * The meshes let go now: those of each list whose brought meshes `arrived` says are drawn as far as
 * they will be, or that waited `LIVE_MS`, `dt` more counted. The lists let go leave `leavings`.
 */
export function settle(leavings: Leavings, arrived: (mesh: Mesh) => boolean, dt: number) {
  const gone: Mesh[] = []
  let kept = 0
  for (const list of leavings) {
    list.waited += dt
    const done = !list.leavers.size || list.waited >= LIVE_MS || [...list.awaited].every(arrived)
    if (done) for (const mesh of list.leavers) gone.push(mesh)
    else leavings[kept++] = list
  }
  leavings.length = kept
  return gone
}
