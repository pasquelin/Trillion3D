// The particle step's pipelines (`webgpuParticles.ts`): the layouts of its groups, `bound`, `plan`
// and `reframe` compiled once, and `main` and `emit` compiled once a set of modules (`moduleSet.ts`) —
// the first pool of a set starts its compile, every pool of that set steps with it once it lands.
import { gpuCapsOf, nativeOrPolyfill } from '../../../gpu/core/gpuCaps.ts'
import { createCheckedShaderModule } from '../../../gpu/core/shaderModule.ts'
import { buildComputeStage } from '../../../gpu/core/computeStages.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { stepWgsl } from './stepWgsl.ts'
import { boundWgsl } from './boundWgsl.ts'
import { planWgsl } from './planWgsl.ts'
import { REFRAME, reframeWgsl } from './reframeWgsl.ts'
import type { StepModules } from './moduleSet.ts'
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { SET_HEAD, SIGHT, STEP } from './stepLayout.ts'

/** The pipelines of a set's two entries (`stepWgsl`), and whether they read the scene's depth from
 *  a second group (`collisionWgsl.ts`). */
export type StepPipelines = {
  main: GPUComputePipeline
  emit: GPUComputePipeline
  collides: boolean
}

/** A read-only run of the image's words at a dynamic offset, `bytes` of them at least. */
const wordsEntry = (binding: number, bytes: number): GPUBindGroupLayoutEntry => ({
  ...computeBufferEntry(binding, 'read-only-storage'),
  buffer: { type: 'read-only-storage', hasDynamicOffset: true, minBindingSize: bytes },
})

/** The step's groups: `main`'s and `emit`'s — the entries of the image's round (from their set's
 *  first), the arena's modules' words, state, partials, tables, and the image's counts —;
 *  `bound`'s — the round's entries, the state, the partials, the arena's dispatches —; `plan`'s —
 *  the round's sets' heads and entries, the state read, the partials and the dispatches —; the
 *  scene's depth with the colliding pools' sights, a colliding step's second group; and a
 *  re-expression's — its words at a dynamic offset, the arena's state (`reframeWgsl.ts`). */
export function stepLayouts(device: GPUDevice) {
  const layoutOf = (entries: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({ label: PARTICLES_PASS, entries })
  const step = wordsEntry(0, STEP.words * 4)
  const buffers = (types: GPUBufferBindingType[], from: number) =>
    types.map((type, at) => computeBufferEntry(at + from, type))
  return {
    layout: layoutOf([
      step,
      ...buffers(['read-only-storage', 'storage', 'storage', 'read-only-storage', 'storage'], 1),
    ]),
    boundLayout: layoutOf([step, ...buffers(['storage', 'storage', 'storage'], 1)]),
    planLayout: layoutOf([
      wordsEntry(0, SET_HEAD.words * 4),
      wordsEntry(1, STEP.words * 4),
      ...buffers(['read-only-storage', 'storage', 'storage'], 2),
    ]),
    depthLayout: layoutOf([computeTextureEntry(0, 'depth'), wordsEntry(1, SIGHT.words * 4)]),
    reframeLayout: layoutOf([
      computeUniformEntry(0, { hasDynamicOffset: true, minBindingSize: REFRAME.words * 4 }),
      computeBufferEntry(1, 'storage'),
    ]),
  }
}

/** The step's pipelines: `bound`'s, `plan`'s and `reframe`'s once, and each set of modules' once,
 *  compiled off the thread — folded by subgroup where the device has them, through workgroup memory
 *  elsewhere. `of` gives a set's pipelines once they landed, nothing while they compile, `null` when
 *  they could not be made (`fail` heard why); `common` the same for `bound`, `plan` and `reframe`
 *  together: no pool is stepped, so none holds a particle, before a switch of its space can be
 *  re-expressed. */
export function createStepPipelines(
  device: GPUDevice,
  layouts: ReturnType<typeof stepLayouts>,
  fail: (error: unknown) => void,
) {
  const { native, tag } = nativeOrPolyfill(gpuCapsOf(device), 'subgroups')
  const build = async (
    code: string,
    name: string,
    entries: string[],
    groups: GPUBindGroupLayout[],
  ) => {
    const module = await createCheckedShaderModule(device, code, `PARTICLES ${name} (${tag})`)
    return Promise.all(
      entries.map((entryPoint) =>
        buildComputeStage(
          device,
          groups,
          module,
          entryPoint,
          undefined,
          `${PARTICLES_PASS} ${entryPoint} ${name} (${tag})`,
        ),
      ),
    )
  }
  const sets = new Map<string, StepPipelines | null | undefined>()
  let common: CommonPipelines | null | undefined
  Promise.all([
    build(boundWgsl(native), 'bound', ['bound'], [layouts.boundLayout]),
    build(planWgsl(), 'plan', ['plan'], [layouts.planLayout]),
    build(reframeWgsl(), 'reframe', ['reframe'], [layouts.reframeLayout]),
  ])
    .then(([[bound], [plan], [reframe]]) => (common = { bound, plan, reframe }))
    .catch((error) => ((common = null), fail(error)))
  /** Starts compiling the pipelines of `modules` under `key`, kept in `sets` as they land. */
  const compile = (key: string, modules: StepModules) => {
    sets.set(key, undefined)
    const collides = modules.collision,
      groups = collides ? [layouts.layout, layouts.depthLayout] : [layouts.layout]
    build(stepWgsl(native, modules), `[${key}]`, ['main', 'emit'], groups)
      .then(([main, emit]) => sets.set(key, { main, emit, collides }))
      .catch((error) => (sets.set(key, null), fail(error)))
  }
  return {
    /** The pipelines every arena runs (`CommonPipelines`) once they landed. */
    common: () => common,
    /** The pipelines of `modules`, whose key (`moduleKey`) is `key`. It defines no function,
     *  `compile` does (docs/engine/rules-across-files.md, "No garbage in a frame"). */
    of(key: string, modules: StepModules) {
      if (!sets.has(key)) compile(key, modules)
      return sets.get(key)
    },
  }
}

/** The pipelines every arena runs: a round's plan and bound, and a pool's re-expression. */
export type CommonPipelines = {
  bound: GPUComputePipeline
  plan: GPUComputePipeline
  reframe: GPUComputePipeline
}
