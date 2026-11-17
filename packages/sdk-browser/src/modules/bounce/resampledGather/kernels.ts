import {
  heldMakerOf,
  oncePerDeviceOverPrograms,
  sceneMaskKey,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { startedComputeStages } from '../../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import { TRACE_TRACED_SCENE } from '../../../lighting/rays/sceneTrace/tracedBindings.ts'
import { IMAGE_ENTRIES, imageEntries, imageProgram } from './imageWgsl.ts'
import { RESAMPLE_ENTRIES, resampleEntries, resampleProgram } from './resampleWgsl.ts'
import {
  RESERVOIR_TRACE_ENTRY,
  reservoirTraceEntries,
  reservoirTraceProgram,
  reservoirTraceSceneEntries,
} from './traceWgsl.ts'

/** A set of kernels compiled off the frame: the layouts of its groups, in the order of the groups, and whether every kernel is ready to bind. */
function started<E extends string>(
  device: GPUDevice,
  label: string,
  groups: readonly GPUBindGroupLayout[],
  code: string,
  entries: readonly E[],
) {
  const stages = startedComputeStages(
    device,
    label,
    device.createPipelineLayout({ bindGroupLayouts: groups }),
    device.createShaderModule({ label, code }),
    entries,
  )
  return {
    layouts: groups,
    get ready() {
      return stages.ready
    },
    get pending() {
      return stages.pending
    },
    /** Whether every kernel is compiled, swapped in while one is not (`ComputeStages.swapped`): what a frame that runs them reads. */
    swapped: (gate: LandingGate) => stages.swapped(gate),
    pipeline: (entry: E) => stages.pipelineOf(entry),
  }
}

/** The kernel that casts the rays of the reservoirs through the scene's triangles (the first rays and the validation), for a surface atlas stored in `light`: its group 0 with the cut's tables and the imprints, the reflection group, the scene trace's. */
export const traceKernel = oncePerDeviceOverPrograms(
  (device: GPUDevice, light: LightAtlasFormat, programs) => {
    const label = `Trillion3D reservoir rays ${light}|${sceneMaskKey(programs)}`
    const groups: GPUBindGroupLayout[] = []
    groups[0] = device.createBindGroupLayout({ label, entries: reservoirTraceEntries(light) })
    groups[1] = reflectionLayout(device)
    groups[TRACE_TRACED_SCENE.group] = device.createBindGroupLayout({
      label,
      entries: reservoirTraceSceneEntries(),
    })
    return started(device, label, groups, reservoirTraceProgram(light, programs), [
      RESERVOIR_TRACE_ENTRY,
    ])
  },
)

/** The maker of the trace kernel for a device and a light format, as the mask hold takes it (`maskHold.use`): one function each, not one an image. */
export const traceMaker = heldMakerOf(traceKernel)

/** The kernels that resample the reservoirs (clearing, temporal, one spatial pass). */
export const resampleKernel = oncePerDevice((device: GPUDevice) => {
  const label = 'Trillion3D reservoir resampling'
  return started(
    device,
    label,
    [device.createBindGroupLayout({ label, entries: resampleEntries() }), reflectionLayout(device)],
    resampleProgram(),
    Object.values(RESAMPLE_ENTRIES),
  )
})

/** The kernels that work on the pixels (upsampling, accumulation, bilateral filter). */
export const imageKernel = oncePerDevice((device: GPUDevice) => {
  const label = 'Trillion3D reservoir pixels'
  return started(
    device,
    label,
    [device.createBindGroupLayout({ label, entries: imageEntries() }), reflectionLayout(device)],
    imageProgram(),
    Object.values(IMAGE_ENTRIES),
  )
})
