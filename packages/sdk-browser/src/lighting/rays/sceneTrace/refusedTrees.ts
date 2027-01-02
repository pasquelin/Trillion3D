import { withRuntimeTrees } from '../../../../../sdk-core/src/lighting/rayTracingRuntime.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { imagePoseRoom } from './imagePoses.ts'
import { sayLeftOut, scenesHeld } from './runtimeRays.ts'
import { sceneTraceWords } from './sceneTraceResources.ts'
import { SCENE_TRACE_PARAMS } from './sceneTraceWgsl.ts'

/** What is asked free past the bytes of the deformed meshes left out before they are met again, as a part of those bytes. */
const SLACK = 17 / 16

/**
 * The scene of `rt`'s rays once the memory budget refused a trace of it: without any of the meshes that deform (#1867), and said, for every trace of the cut. A
 * budget nearly full takes them all out of the rays together, never the rays of the rest. They are met again once the budget has free the bytes they take, poses
 * too, in each trace of the scene (`choiceHolds`). None where nothing deforms, or nothing else is left: the refusal stands, and the next image asks again.
 */
export function rigidAlone(rt: WebgpuPagesRuntime) {
  const { layout, run, vis } = rt,
    before = scenesHeld.get(layout)
  if (!before?.made?.deformations) return undefined
  const { file, trees } = before,
    kept = trees.filter(({ tree }) => !tree.deformation)
  if (!file && !kept.length) return undefined
  const wordsOf = (scene: RayTracing, poses: number) => {
    const { length } = layout.selectionRoots
    const words = sceneTraceWords(scene, length, run.gpuSelection, poses, vis.drawsCopies)
    return words.geometry + words.table + SCENE_TRACE_PARAMS.words
  }
  const made = withRuntimeTrees(file, kept)!
  const rigid = wordsOf(made, 0) * 4
  const theirs = (wordsOf(before.made, imagePoseRoom(rt)) * 4 - rigid) * SLACK
  const leftOut = new Set(trees.filter(({ tree }) => tree.deformation).map(({ tree }) => tree))
  sayLeftOut(rt, kept, trees)
  scenesHeld.set(layout, { ...before, made, leftOut, refused: { theirs, rigid }, room: Infinity })
  return made
}
