import { startedComputeStages, type ComputeStages } from '../../../gpu/core/computeStages.ts'
import { wordViews } from '../../../gpu/core/wordViews.ts'
import { reflectionLayout } from '../view/layouts.ts'
import { sceneMaskKey, type SceneMaskPrograms } from './sceneMaskPrograms.ts'
import { sceneMaskedLayoutEntries } from './sceneMaskWgsl.ts'
import { sceneTraceGroupBinder } from './sceneTraceGroup.ts'

/**
 * The stage of each set of graph masks a ray traced kernel is cut by, started once and kept for the programs it was asked for: one set
 * swapped in (`ComputeStages.swapped`), which the mask hold asks (`isSwapped`) — the session's first image waits for it; after it no frame
 * is held, a page's read waits for it and its landing draws a view at rest again. Its pipeline is read once it is `ready`
 * (`pipelineOf(entry)`).
 */
export function sceneMaskStageOf<E extends string>(
  device: GPUDevice,
  layouts: () => GPUBindGroupLayout[],
  programOf: (programs: SceneMaskPrograms) => string,
  entry: E,
  label: string,
) {
  const stages = new WeakMap<SceneMaskPrograms, ComputeStages<E>>()
  return (programs: SceneMaskPrograms) => {
    let stage = stages.get(programs)
    if (!stage) {
      const named = `${label} ${sceneMaskKey(programs)}`
      stage = startedComputeStages(
        device,
        named,
        device.createPipelineLayout({ bindGroupLayouts: layouts() }),
        device.createShaderModule({ label: named, code: programOf(programs) }),
        [entry],
      )
      stages.set(programs, stage)
    }
    return stage
  }
}

/**
 * The scene-trace half of a ray traced kernel's kit on `device`, labelled `label`: its own group 0 `layout`, the scene trace's group
 * layout (its bindings from `first`) and the binder of that group, the `words` of its parameters with their unsigned and float views,
 * every one of whose fields a run writes, and the stage of each set of graph masks (`sceneMaskStageOf`) over its own group, the
 * reflection group and the scene trace's.
 */
export function sceneTracedKit<E extends string>(
  device: GPUDevice,
  label: string,
  layout: GPUBindGroupLayout,
  first: number,
  programOf: (programs: SceneMaskPrograms) => string,
  entry: E,
  words: number,
) {
  const scene = device.createBindGroupLayout({
    label: `${label} scene trace`,
    entries: sceneMaskedLayoutEntries(first),
  })
  const { u: ints, f: floats } = wordViews(new ArrayBuffer(words * 4))
  return {
    layout,
    scene,
    sceneGroup: sceneTraceGroupBinder(device),
    words: floats.buffer,
    ints,
    floats,
    stageOf: sceneMaskStageOf(
      device,
      () => [layout, reflectionLayout(device), scene],
      programOf,
      entry,
      label,
    ),
  }
}
