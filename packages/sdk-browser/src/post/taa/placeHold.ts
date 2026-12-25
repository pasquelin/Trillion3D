import { TAA_HOLD_PLACES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { noModulationView } from '../../blend/translucencyLayers.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
  namedEntries,
} from '../../gpu/core/computeBindings.ts'
import { stageOver } from '../../gpu/core/computeStages.ts'
import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { programSwapped, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import type { TaaInputs } from './inputs.ts'
import { HOLD_BINDINGS as AT, HOLD_TILE, placeHoldShader } from './placeHoldWgsl.ts'

const HOLD_PASS: GPUComputePassDescriptor = { label: TAA_HOLD_PLACES_PASS }

/** The program of the pass and its layout, made at the first image that asks. */
function createHoldProgram(device: GPUDevice) {
  const layout = device.createBindGroupLayout({
    label: 'TAA_HOLD_PLACES',
    entries: [
      computeUniformEntry(AT.view),
      computeBufferEntry(AT.sceneColor, 'storage'),
      ...[AT.place, AT.distortion, AT.translucency, AT.modulation, AT.current].map((binding) =>
        computeTextureEntry(binding, 'unfilterable-float'),
      ),
    ],
  })
  const code = placeHoldShader()
  return { layout, stage: stageOver(device, [layout], code, 'holdPlaces', 'TAA_HOLD_PLACES') }
}

/** The pass that tells the history update which texels of the water's bed stay at their centre (`placeHoldShader`), over the scene colour
 *  the analysis wrote. An image without such water asks nothing of it: no program, no group, no dispatch. */
export function createPlaceHold(device: GPUDevice, uniform: GPUBuffer) {
  let program: ReturnType<typeof createHoldProgram> | undefined
  // The lit image is one of two targets that take turns.
  const identity = createWebgpuBindIdentity(2)
  const held: (GPUBindGroup | undefined)[] = []
  return {
    /** Whether the program is compiled; asked where it is not, `gate` told once it lands. */
    ready: (gate: LandingGate) =>
      programSwapped(device, (program ??= createHoldProgram(device)).stage, gate),
    /** The pass over the texels of `inputs.current`, `render` of them, whose words `sceneColor` holds. */
    encode(steps: ComputeRun, inputs: TaaInputs, sceneColor: GPUBuffer, render: ArrayLike<number>) {
      const pipeline = program?.stage.get()
      if (!pipeline) return
      const { next } = identity
      next[0] = inputs.place
      next[1] = inputs.distortion
      next[2] = inputs.translucency
      next[3] = inputs.modulation
      next[4] = inputs.current
      next[5] = sceneColor
      if (identity.moved() || !held[identity.slot])
        held[identity.slot] = device.createBindGroup({
          layout: program!.layout,
          entries: namedEntries(AT, {
            view: { buffer: uniform },
            sceneColor: { buffer: sceneColor },
            place: inputs.place!,
            distortion: inputs.distortion!,
            translucency: inputs.translucency!,
            modulation: inputs.modulation ?? noModulationView(device),
            current: inputs.current,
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
