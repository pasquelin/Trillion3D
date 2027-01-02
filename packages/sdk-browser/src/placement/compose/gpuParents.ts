/**
 * PARENTS WHOSE WORLD THE GPU ALONE HOLDS (`gpuCompose.ts`): linked as any parent, at the world they
 * start at, then moved by a pass of their owner's that writes their worlds where the composition's
 * worlds pass reads them — the physics' debris, stepped on the GPU (`../../physics/debris/`). All that
 * follows a parent's move follows theirs: the composed worlds, the boxes, the tree, the shadows and
 * the motion. The CPU world of such a parent stays the one it was linked at.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { OpenPass } from '../../gpu/core/lazyComputePass.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { composeWebgpuPlacements, type PlacementLink } from './gpuCompose.ts'
import { moveSlotOnGpu } from './gpuComposeSlot.ts'

/** Dispatches into `open` what writes the worlds of an owner's parents into `parents`, sixteen doubles
 *  a slot (`slotOf`, none for a parent not linked); whether it dispatched. */
export type ParentWrite = (
  open: OpenPass,
  parents: GPUBuffer,
  slotOf: (parent: object) => number | undefined,
) => boolean

/** The composition as an owner of such parents drives it. */
export type ParentsOnGpu = {
  /** The device the engine draws on, which the owner's buffers are made on. */
  readonly device: GPUDevice
  /** `composeWebgpuPlacements`. */
  compose(
    parent: object,
    world: ArrayLike<number>,
    links: readonly PlacementLink[],
    whole: boolean,
  ): boolean
  /** `parents` moved: the next image composes their rows under the worlds `write` gives them, run
   *  again with every later composition until another takes its place; null for none. False where
   *  the composition let go of one since (its roots listed anew): its owner links it again. */
  move(parents: readonly object[], write: ParentWrite | null): boolean
}

function moveParents(
  rt: WebgpuPagesRuntime,
  parents: readonly object[],
  write: ParentWrite | null,
) {
  const state = rt.compose
  if (!state) return !parents.length
  state.written = write
  let moved = 0
  for (const parent of parents) {
    const slot = state.parentIds.get(parent)
    if (slot === undefined) continue
    moveSlotOnGpu(rt, state, slot)
    moved++
  }
  if (moved) rt.run.gate.engineMovedInPlace(CAUSE.placementsComposed)
  return moved === parents.length
}

/** The composition of `rt` for parents moved on the GPU; none while it draws on no device. */
export function parentsOnGpu(rt: WebgpuPagesRuntime): ParentsOnGpu | undefined {
  const { device } = rt.gpu
  return (
    device && {
      device,
      compose: (parent, world, links, whole) =>
        composeWebgpuPlacements(rt, parent, world, links, whole),
      move: (parents, write) => moveParents(rt, parents, write),
    }
  )
}
