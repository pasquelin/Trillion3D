/**
 * THE ROOTS' WORLDS AND LOCAL BOXES, SENT (`rootWorlds.ts`): the roots the running cut holds — the
 * session's, then those a growth appended into the cut's room before they join it
 * (`../growth/webgpuGrowth.ts`), at the ranks they will hold —, packed in doubles and written in runs; a root a
 * parent composes is the GPU's, never sent.
 */
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import { packDoubles } from '../../../../math/src/float/splitDouble.ts'
import { MARK_BITS } from '../../visibility/shader/castingMark.ts'
import { SPRITE_UNCULLED } from '../../visibility/shader/spriteWgsl.ts'
import { spriteTurnBox } from '../../geometry/dag/placement/rootReach.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { composedRoot } from '../compose/gpuComposeState.ts'

/** Doubles of a root's world box, six, then the stretch of its world, then its ball (the centre,
 *  three, and the radius), then its oriented box's three half axes (nine singles in five doubles);
 *  of its local box, six, then whether it has one (`rootBoxesWgsl.ts`). */
export const ROOT_BOX_DOUBLES = 16,
  ROOT_BOX_AXES = 11,
  ROOT_LOCAL_DOUBLES = 7
/** Words of a root's world, sixteen doubles; of its world box; of its local box. */
export const ROOT_WORLD_WORDS = 32,
  ROOT_BOX_WORDS = ROOT_BOX_DOUBLES * 2,
  ROOT_LOCAL_WORDS = ROOT_LOCAL_DOUBLES * 2
/** Roots one write sends at most: the scratch a run is packed in stays this size. */
const RUN_ROOTS = 1024

/** The roots the running cut holds: the session's, then those it took in place, waiting to join. */
export const cutRoots = ({ layout, growth }: WebgpuPagesRuntime) =>
  layout.selectionRoots.length + (growth?.appended ?? 0)

/** The root at `rank` of those the running cut holds (`cutRoots`). */
function rootAt({ layout, growth }: WebgpuPagesRuntime, rank: number) {
  const session = layout.selectionRoots
  return rank < session.length ? session[rank] : growth!.roots[rank - session.length]
}

/** Roots `[from, to]`, none composed, their worlds packed and sent in one write. */
function sendRun(rt: WebgpuPagesRuntime, device: GPUDevice, from: number, to: number) {
  const held = rt.rootWorlds!,
    count = to - from + 1
  held.worldWords = resized(held.worldWords, count * ROOT_WORLD_WORDS)
  for (let k = 0; k < count; k++)
    packDoubles(
      held.worldWords,
      k * ROOT_WORLD_WORDS,
      rootAt(rt, from + k).world.elements,
      0,
      MATRIX_VALUES,
    )
  const at = from * ROOT_WORLD_WORDS * 4
  device.queue.writeBuffer(held.worlds!, at, held.worldWords, 0, count * ROOT_WORLD_WORDS)
}

/** Roots `[from, to]` sent, the composed ones left to the GPU: runs of neighbours none composes,
 *  a run `RUN_ROOTS` roots at most. */
export function sendSpan(rt: WebgpuPagesRuntime, device: GPUDevice, from: number, to: number) {
  let first = -1
  for (let rank = from; rank <= to; rank++) {
    if (composedRoot(rt, rank)) {
      if (first >= 0) sendRun(rt, device, first, rank - 1)
      first = -1
      continue
    }
    if (first < 0) first = rank
    else if (rank - first === RUN_ROOTS) {
      sendRun(rt, device, first, rank - 1)
      first = rank
    }
  }
  if (first >= 0) sendRun(rt, device, first, to)
}

/** The box a sprite's quad turns in, axis by axis (`spriteTurnBox`), for a sprite that shrinks with
 *  distance: what the root boxes pass carries, as the transparent list's boxes are grown; any other
 *  root's own box. */
const turned = new Float64Array(6)
function turnedBox(root: Pick<ClusterRoot<PageRec>, 'mark' | 'world'>, box: Float64Array) {
  const mark = root.mark ?? 0
  if (!(mark & MARK_BITS.sprite) || mark & SPRITE_UNCULLED) return box
  turned.set(box)
  return spriteTurnBox(root.world.elements, turned)
}

/** The local boxes of roots `[from, to)`, sent: a root's own, read and never written, and whether
 *  it has a world box at all — the root boxes pass carries the one by its world. */
export function sendLocals(rt: WebgpuPagesRuntime, device: GPUDevice, from: number, to: number) {
  const held = rt.rootWorlds!,
    count = to - from
  if (count <= 0) return
  held.localWords = resized(held.localWords, count * ROOT_LOCAL_WORDS)
  held.localWords.fill(0, 0, count * ROOT_LOCAL_WORDS)
  for (let k = 0; k < count; k++) {
    const root = rootAt(rt, from + k),
      { localBox, worldBox } = root
    if (!localBox || !worldBox || !(localBox[3] >= localBox[0])) continue
    packDoubles(held.localWords, k * ROOT_LOCAL_WORDS, turnedBox(root, localBox), 0, 6)
    held.localWords[k * ROOT_LOCAL_WORDS + (ROOT_LOCAL_DOUBLES - 1) * 2] = 1
  }
  const at = from * ROOT_LOCAL_WORDS * 4
  device.queue.writeBuffer(held.locals!, at, held.localWords, 0, count * ROOT_LOCAL_WORDS)
}
