import { withRuntimeTrees } from '../../../../../sdk-core/src/lighting/rayTracingRuntime.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import { ledgerRoom } from '../../../gpu/core/deviceLedger.ts'
import { deformationRoom, sayLeftOut, scenesHeld, type SceneOfRays } from './runtimeRays.ts'
import { sceneTraceWords } from './sceneTraceResources.ts'
import { SCENE_TRACE_PARAMS } from './sceneTraceWgsl.ts'

/**
 * THE DEFORMED MESHES THE MEMORY BUDGET HAS NO ROOM FOR (#1867), left out of the scene of the rays (`runtimeRays.ts`) where a trace of it is refused. One choice
 * for all the traces of a cut: the last refused asks less, and the others are made again over what is left. It is made again from the whole once the budget has
 * free what two traces would take more, the surface atlas's and the path tracer's: whichever asks first, neither is refused for it.
 */

/** What a trace is counted at, past its bytes: the device may round a buffer up, and a trace at the very edge of the budget would go and come. */
const SLACK = 17 / 16
/** The traces a cut may have at once. */
const TRACES = 2

/** The bytes a trace of `rt`'s scene `file` is counted at, with `poses` words of poses. */
function countedBytes({ layout, run, vis }: SceneOfRays, file: RayTracing, poses: number) {
  const { length } = layout.selectionRoots
  const words = sceneTraceWords(file, length, run?.gpuSelection, poses, vis?.drawsCopies)
  return (words.geometry + words.table + SCENE_TRACE_PARAMS.words) * 4 * SLACK
}

/** The bytes the least scene asks (`fewerDeformed`), by the scene refused: an image that finds no room even for it makes nothing again. */
const leastOf = new WeakMap<RayTracing, number>()

/**
 * The scene of `rt`'s rays once the memory budget refused a trace of it with `poses` words of poses, the one held given back: the last trees that deform left
 * out, whole, as few as the budget asks, and said; so a budget nearly full loses some deformed meshes, never the rays. None where the budget has the room, or has none
 * even for what does not deform — the first tree where all do —: the refusal is then another's.
 */
export function fewerDeformed(rt: SceneOfRays, poses: number) {
  const before = scenesHeld.get(rt.layout),
    refused = before?.made
  if (!refused?.deformations) return undefined
  const room = ledgerRoom(rt.gpu?.device),
    asked = countedBytes(rt, refused, poses)
  if (asked <= room) return undefined
  const { file, trees } = before!,
    held = trees.filter(({ tree }) => !before!.leftOut?.has(tree)),
    deformed = held.filter(({ tree }) => tree.deformation)
  /** The scene without the last `count` trees that deform, and what it is counted at. */
  const without = (count: number) => {
    const gone = new Set(deformed.slice(deformed.length - count))
    const kept = held.filter((tree) => !gone.has(tree)),
      made = withRuntimeTrees(file, kept)!
    return { kept, made, bytes: countedBytes(rt, made, poses) }
  }
  let most = deformed.length
  if (!file && most === held.length) most--
  if (most < 1 || (leastOf.get(refused) ?? 0) > room) return undefined
  let chosen = without(most)
  leastOf.set(refused, chosen.bytes)
  if (chosen.bytes > room) return undefined
  // As few as fit: each try is counted on the scene itself.
  for (let least = 1; least < most;) {
    const middle = (least + most) >> 1,
      tried = without(middle)
    if (tried.bytes > room) least = middle + 1
    else {
      most = middle
      chosen = tried
    }
  }
  const { kept, made, bytes } = chosen,
    keeps = new Set(kept)
  sayLeftOut(rt, kept, trees)
  const whole = Math.max(asked, before!.refused?.whole ?? 0)
  scenesHeld.set(rt.layout, {
    ...before!,
    made,
    leftOut: new Set(trees.filter((tree) => !keeps.has(tree)).map(({ tree }) => tree)),
    refused: { whole, free: TRACES * (whole - bytes / SLACK) },
    // The table's own limit, where it left some out, read on what is left.
    room: before!.room === Infinity || !before!.leftOut ? Infinity : deformationRoom(rt, made),
  })
  return made
}
