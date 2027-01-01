import {
  geometryWordsOf,
  withRuntimeTrees,
} from '../../../../../sdk-core/src/lighting/rayTracingRuntime.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import { ledgerRoom } from '../../../gpu/core/deviceLedger.ts'
import { sayLeftOut, scenesHeld, type SceneOfRays } from './runtimeRays.ts'
import { sceneTraceWords } from './sceneTraceResources.ts'
import { SCENE_TRACE_PARAMS } from './sceneTraceWgsl.ts'

// The deformed meshes the memory budget has no room for, left out of the scene of the rays (`runtimeRays.ts`) where a trace of it is refused.

/** What the budget must leave past the bytes it refused before the trees it left out are asked again: a trace at its very edge would go and come. */
const REFUSED_SLACK = 17 / 16

/** The bytes the trace of `rt`'s scene asks with `poses` words of poses. */
function bytesAsked({ layout, run, vis }: SceneOfRays, file: RayTracing, poses: number) {
  const { length } = layout.selectionRoots
  const { geometry, table } = sceneTraceWords(
    file,
    length,
    run?.gpuSelection,
    poses,
    vis?.drawsCopies,
  )
  return (geometry + table + SCENE_TRACE_PARAMS.words) * 4
}

/**
 * The scene of `rt`'s rays once the memory budget refused the trace `owner` asked of it with `poses` words of poses, its held one given back: the last
 * trees that deform left out, whole, as many as what it lacks, and said; so a budget nearly full loses some deformed meshes, never the rays. None where
 * the budget has the room, or no tree that deforms is left: the refusal is then another's.
 */
export function fewerDeformed(rt: SceneOfRays, owner: object, poses: number) {
  const before = scenesHeld.get(rt.layout)
  if (!before?.made?.deformations) return undefined
  const bytes = bytesAsked(rt, before.made, poses)
  let over = bytes - ledgerRoom(rt.gpu?.device)
  if (over <= 0) return undefined
  const { trees } = before,
    leftOut = new Set(before.leftOut)
  for (let k = trees.length - 1; k >= 0 && over > 0; k--) {
    const { tree } = trees[k]!
    if (!tree.deformation || leftOut.has(tree)) continue
    leftOut.add(tree)
    over -= (tree.deformation.words.length + geometryWordsOf(tree)) * 4
  }
  const kept = trees.filter(({ tree }) => !leftOut.has(tree))
  sayLeftOut(rt, kept, trees)
  const made = withRuntimeTrees(before.file, kept)
  // The most asked: a second refusal of the same image asks less.
  const refused = { owner, bytes: Math.max(bytes, before.refused?.bytes ?? 0) }
  scenesHeld.set(rt.layout, {
    ...before,
    ...{ made, leftOut, refused, room: before.leftOut ? before.room : Infinity },
  })
  return made
}

/** Has the next image ask again the trees the budget left out of the trace of `owner`, which holds `bytes`, once it has the room it lacked. */
export function askRefusedAgain({ layout, gpu }: SceneOfRays, owner: object, bytes: number) {
  const before = scenesHeld.get(layout)
  if (before?.refused?.owner !== owner) return
  if (ledgerRoom(gpu?.device) + bytes >= before.refused.bytes * REFUSED_SLACK)
    scenesHeld.set(layout, { ...before, trees: [], count: -1, refused: undefined })
}
