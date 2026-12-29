import { TAA_HOLD_PLACES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { noModulationView } from '../../blend/translucencyLayers.ts'
import { createWebgpuBindIdentity, type WebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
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
import { HOLD_BINDINGS as AT, placeHoldOpenShader, placeHoldShader } from './placeHoldWgsl.ts'
import { HOLD_TILE } from './placeHoldOverWgsl.ts'

const HOLD_PASS: GPUComputePassDescriptor = { label: TAA_HOLD_PLACES_PASS }

/** The textures it reads of the layers over the water. */
const LAYERS = ['translucency', 'modulation', 'current', 'tint', 'added', 'layerMotion'] as const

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

/** What the pass binds whatever lies over the water. */
const openEntries = () => [
  computeUniformEntry(AT.view),
  computeBufferEntry(AT.sceneColor, 'storage'),
  computeTextureEntry(AT.place, 'unfilterable-float'),
  computeTextureEntry(AT.distortion, 'unfilterable-float'),
]

/** What it binds beside them where layers are drawn. */
const layerEntries = () => [
  ...LAYERS.map((name) =>
    computeTextureEntry(AT[name], FILTERED.has(name) ? 'float' : 'unfilterable-float'),
  ),
  computeTextureEntry(AT.rejection, 'unfilterable-float'),
  computeTextureEntry(AT.vectors, 'uint'),
  computeTextureEntry(AT.depth, 'depth'),
  computeSamplerEntry(AT.sampler),
  computeStorageTextureEntry(AT.field, FIELD_FORMAT, 'write-only', '2d-array'),
]

/** What the pass over layers binds beside the other's. */
const layerViews = (
  device: GPUDevice,
  inputs: TaaInputs,
  written: Written,
  vectors: GPUTextureView,
) => {
  const none = noModulationView(device) // One texel of white, which the program knows for none by its size.
  return {
    translucency: inputs.translucency!,
    modulation: inputs.modulation ?? none,
    current: inputs.current,
    tint: inputs.filter?.[0] ?? none,
    added: inputs.filter?.[1] ?? none,
    layerMotion: inputs.layerMotion!,
    vectors,
    depth: inputs.depth,
    field: written.field,
    rejection: written.rejection,
  }
}

/** Names what the pass over layers binds beside the other's in the group's identity; nothing where the image draws none. */
function nameLayers(
  next: WebgpuBindIdentity['next'],
  inputs?: TaaInputs,
  written?: Written,
  vectors?: GPUTextureView,
) {
  next[4] = inputs?.translucency
  next[5] = inputs?.modulation
  next[6] = inputs?.current
  next[7] = inputs?.filter?.[0]
  next[8] = inputs?.filter?.[1]
  next[9] = inputs?.layerMotion
  next[10] = vectors
  next[11] = inputs?.depth
  next[12] = written?.field
  next[13] = written?.rejection
}

/** The program of the pass and its layout, over layers (`layered`) or where the image draws none, made at the first image that asks. */
function createHoldProgram(device: GPUDevice, layered: boolean) {
  const label = layered ? 'TAA_HOLD_PLACES' : 'TAA_HOLD_PLACES open'
  const entries = layered ? [...openEntries(), ...layerEntries()] : openEntries()
  const layout = device.createBindGroupLayout({ label, entries })
  const code = layered ? placeHoldShader() : placeHoldOpenShader()
  return {
    layout,
    stage: stageOver(device, [layout], code, layered ? 'holdPlaces' : 'holdOpen', label),
  }
}

/** The pass that tells the history update which texels of the water's bed stay at their centre (`placeHoldShader`), over the scene colour
 *  the analysis wrote. An image without such water asks nothing of it: no program, no group, no dispatch. */
export function createPlaceHold(device: GPUDevice, uniform: GPUBuffer, sampler: GPUSampler) {
  // The one for an image that draws no layer, then the one over layers.
  let programs: ReturnType<typeof createHoldProgram>[] | undefined
  // The lit image is one of two targets that take turns.
  const identity = createWebgpuBindIdentity(2)
  const held: (GPUBindGroup | undefined)[] = []
  return {
    /** Whether its programs are compiled; asked where they are not, `gate` told once they land. */
    ready(gate: LandingGate) {
      programs ??= [false, true].map((layered) => createHoldProgram(device, layered))
      return programs.reduce((all, { stage }) => !!programSwapped(device, stage, gate) && all, true)
    },
    /** The pass over the texels of `inputs.current`, `render` of them, whose words and vectors the analysis wrote (`written`); `layered`
     *  where the image draws layers, or the display's. */
    encode(
      steps: ComputeRun,
      inputs: TaaInputs,
      written: Written,
      render: ArrayLike<number>,
      layered: boolean,
    ) {
      const program = programs?.[layered ? 1 : 0]
      const pipeline = program?.stage.get()
      if (!pipeline) return
      const vectors = inputs.bedMoves ? inputs.vectors : stillVectors(device)
      const { next } = identity
      next[0] = inputs.place
      next[1] = inputs.distortion
      next[2] = program!.layout
      next[3] = written.sceneColor
      if (layered) nameLayers(next, inputs, written, vectors)
      else nameLayers(next)
      if (identity.moved() || !held[identity.slot])
        held[identity.slot] = device.createBindGroup({
          layout: program!.layout,
          entries: namedEntries(AT, {
            view: { buffer: uniform },
            sceneColor: { buffer: written.sceneColor },
            place: inputs.place!,
            distortion: inputs.distortion!,
            ...(layered && { ...layerViews(device, inputs, written, vectors), sampler }),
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
