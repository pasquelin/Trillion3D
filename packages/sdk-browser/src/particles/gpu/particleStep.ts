// The particle step's pipelines (`webgpuParticles.ts`): the layouts of its groups, `bound` and
// `reframe` compiled once, and `main` and `emit` compiled once a set of modules (`moduleSet.ts`) — the
// first pool of a set starts its compile, every pool of that set steps with it once it lands.
import { gpuCapsOf, nativeOrPolyfill } from '../../gpu/core/gpuCaps.ts'
import { createCheckedShaderModule } from '../../gpu/core/shaderModule.ts'
import { buildComputeStage } from '../../gpu/core/computeStages.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { boundWgsl, stepWgsl } from './stepWgsl.ts'
import { REFRAME_BYTES, reframeWgsl } from './reframeWgsl.ts'
import type { StepModules } from './moduleSet.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { STEP } from './stepLayout.ts'

/** The pipelines of a set's two entries (`stepWgsl`), and whether they read the scene's depth from
 *  a second group (`collisionWgsl.ts`). */
export type StepPipelines = {
  main: GPUComputePipeline
  emit: GPUComputePipeline
  collides: boolean
}

/** The step's buffers — its words, the modules' words, the state, the partial windows, the curves'
 *  table and a mesh shape's triangles —, and the bound's — its words, the state, the partials and
 *  the window dispatch: the layouts of `main` and `emit`, and of `bound`; the scene's depth a
 *  colliding step reads, in a group of its own; and a re-expression's words and the state
 *  (`reframeWgsl.ts`). The step's words are a slot of the image's (`stepSlots.ts`), read at its
 *  dynamic offset. */
export function stepLayouts(device: GPUDevice) {
  const words = computeUniformEntry(0, { hasDynamicOffset: true, minBindingSize: STEP.words * 4 })
  const layoutOf = (types: GPUBufferBindingType[]) =>
    device.createBindGroupLayout({
      entries: [words, ...types.map((type, at) => computeBufferEntry(at + 1, type))],
    })
  return {
    layout: layoutOf(['uniform', 'storage', 'storage', 'read-only-storage', 'read-only-storage']),
    boundLayout: layoutOf(['storage', 'storage', 'storage']),
    depthLayout: device.createBindGroupLayout({
      entries: [computeTextureEntry(0, 'depth')],
    }),
    reframeLayout: device.createBindGroupLayout({
      entries: [
        computeUniformEntry(0, { minBindingSize: REFRAME_BYTES }),
        computeBufferEntry(1, 'storage'),
      ],
    }),
  }
}

/** The step's pipelines: `bound`'s and `reframe`'s once, and each set of modules' once, compiled off
 *  the thread — folded by subgroup where the device has them, through workgroup memory elsewhere.
 *  `of` gives a set's pipelines once they landed, nothing while they compile, `null` when they could
 *  not be made (`fail` heard why); `bound` the same for `bound`, which lands with `reframe`: no pool
 *  is stepped, so none holds a particle, before a switch of its space can be re-expressed. */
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
  let bound: GPUComputePipeline | null | undefined, reframe: GPUComputePipeline | undefined
  Promise.all([
    build(boundWgsl(native), 'bound', ['bound'], [layouts.boundLayout]),
    build(reframeWgsl(), 'reframe', ['reframe'], [layouts.reframeLayout]),
  ])
    .then(([[made], [turned]]) => ((reframe = turned), (bound = made)))
    .catch((error) => ((bound = null), fail(error)))
  return {
    bound: () => bound,
    /** `reframe`'s pipeline, landed with `bound`. */
    reframe: () => reframe,
    /** The pipelines of `modules`, whose key (`moduleKey`) is `key`. */
    of(key: string, modules: StepModules) {
      if (!sets.has(key)) {
        sets.set(key, undefined)
        const collides = modules.collision,
          groups = collides ? [layouts.layout, layouts.depthLayout] : [layouts.layout]
        build(stepWgsl(native, modules), `[${key}]`, ['main', 'emit'], groups)
          .then(([main, emit]) => sets.set(key, { main, emit, collides }))
          .catch((error) => (sets.set(key, null), fail(error)))
      }
      return sets.get(key)
    },
  }
}
