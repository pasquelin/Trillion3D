import { TAA_HOLD_PLACES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { noModulationView } from '../../blend/translucencyLayers.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
  namedEntries,
} from '../../gpu/core/computeBindings.ts'
import { oncePerSharedDevice } from '../../gpu/core/deviceTenure.ts'
import { zeroImage } from '../../gpu/core/standIns.ts'
import { stageOver } from '../../gpu/core/computeStages.ts'
import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { programSwapped, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import type { TaaInputs } from './inputs.ts'
import { FIELD_FORMAT } from './reprojectionFieldWgsl.ts'
import { VECTOR_FORMAT } from './velocityWgsl.ts'
import { HOLD_BINDINGS as AT, placeHoldShader } from './placeHoldWgsl.ts'
import { HOLD_TILE } from './placeHoldOverWgsl.ts'

const HOLD_PASS: GPUComputePassDescriptor = { label: TAA_HOLD_PLACES_PASS }

/** The textures it reads. */
const READ = [
  'place',
  'distortion',
  'translucency',
  'modulation',
  'current',
  'tint',
  'added',
  'layerMotion',
] as const

/** Those it reads between their texels. */
const FILTERED: ReadonlySet<string> = new Set(['translucency', 'modulation', 'tint', 'added'])

/** What stands for the vectors where the bed's motion is not drawn over them: one texel, which the program knows by its size. */
const stillVectors = oncePerSharedDevice((device: GPUDevice) =>
  zeroImage(device, VECTOR_FORMAT).createView(),
)

/** What the analysis wrote: the texels' words beside the scene colour and the vectors their history follows, which the pass writes again; and
 *  its rejection, which tells whose history is an older image's. */
type Written = {
  readonly sceneColor: GPUBuffer
  readonly field: GPUTextureView
  readonly rejection: GPUTextureView
}

/** The program of the pass and its layout, made at the first image that asks. */
function createHoldProgram(device: GPUDevice) {
  const layout = device.createBindGroupLayout({
    label: 'TAA_HOLD_PLACES',
    entries: [
      computeUniformEntry(AT.view),
      computeBufferEntry(AT.sceneColor, 'storage'),
      ...READ.map((name) =>
        computeTextureEntry(AT[name], FILTERED.has(name) ? 'float' : 'unfilterable-float'),
      ),
      computeTextureEntry(AT.rejection, 'unfilterable-float'),
      computeTextureEntry(AT.vectors, 'uint'),
      computeTextureEntry(AT.depth, 'depth'),
      computeSamplerEntry(AT.sampler),
      computeStorageTextureEntry(AT.field, FIELD_FORMAT, 'write-only', '2d-array'),
    ],
  })
  const code = placeHoldShader()
  return { layout, stage: stageOver(device, [layout], code, 'holdPlaces', 'TAA_HOLD_PLACES') }
}

/** The pass that tells the history update which texels of the water's bed stay at their centre (`placeHoldShader`), over the scene colour
 *  the analysis wrote. An image without such water asks nothing of it: no program, no group, no dispatch. */
export function createPlaceHold(device: GPUDevice, uniform: GPUBuffer, sampler: GPUSampler) {
  let program: ReturnType<typeof createHoldProgram> | undefined
  // The lit image is one of two targets that take turns.
  const identity = createWebgpuBindIdentity(2)
  const held: (GPUBindGroup | undefined)[] = []
  return {
    /** Whether the program is compiled; asked where it is not, `gate` told once it lands. */
    ready: (gate: LandingGate) =>
      programSwapped(device, (program ??= createHoldProgram(device)).stage, gate),
    /** The pass over the texels of `inputs.current`, `render` of them, whose words and vectors the analysis wrote (`written`). */
    encode(steps: ComputeRun, inputs: TaaInputs, written: Written, render: ArrayLike<number>) {
      const pipeline = program?.stage.get()
      if (!pipeline) return
      const none = noModulationView(device) // One texel of white, which the program knows for none by its size.
      const vectors = inputs.bedMoves ? inputs.vectors : stillVectors(device)
      const { next } = identity,
        { sceneColor, field, rejection } = written
      next[0] = inputs.place
      next[1] = inputs.distortion
      next[2] = inputs.translucency
      next[3] = inputs.modulation
      next[4] = inputs.current
      next[5] = sceneColor
      next[6] = inputs.filter?.[0]
      next[7] = inputs.filter?.[1]
      next[8] = inputs.layerMotion
      next[9] = vectors
      next[10] = inputs.depth
      next[11] = field
      next[12] = rejection
      if (identity.moved() || !held[identity.slot])
        held[identity.slot] = device.createBindGroup({
          layout: program!.layout,
          entries: namedEntries(AT, {
            view: { buffer: uniform },
            sceneColor: { buffer: sceneColor },
            place: inputs.place!,
            distortion: inputs.distortion!,
            translucency: inputs.translucency!,
            modulation: inputs.modulation ?? none,
            current: inputs.current,
            tint: inputs.filter?.[0] ?? none,
            added: inputs.filter?.[1] ?? none,
            layerMotion: inputs.layerMotion!,
            vectors,
            depth: inputs.depth,
            field,
            rejection,
            sampler,
          }),
        })
      steps.tiled(HOLD_PASS, pipeline, held[identity.slot]!, render[0]!, render[1]!, HOLD_TILE)
    },
    /** Forgets the groups, which name targets that are gone. */
    drop() {
      identity.clear()
      held.length = 0
    },
  }
}
