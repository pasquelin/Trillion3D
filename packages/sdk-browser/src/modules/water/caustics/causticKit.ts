import {
  WATER_CAUSTICS_PASS,
  WATER_CAUSTICS_REACH_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { moduleStageOver } from '../../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { preparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { ProgramSet } from '../../../lighting/deferred/programSet.ts'
import { waterLevelKit } from '../levels.ts'
import { STAGE } from '../waterLayout.ts'
import { causticDrawShader, causticReachShader } from './causticsWgsl.ts'
import {
  CAUSTIC_DRAW_BINDINGS as D,
  CAUSTIC_MAP_FORMAT,
  CAUSTIC_REACH_BINDINGS as R,
  CAUSTIC_SAMPLES,
} from './layout.ts'

const LABEL = WATER_CAUSTICS_PASS
const ADD: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }

const drawStage = (device: GPUDevice, layout: GPUBindGroupLayout, ripples: boolean) => {
  const module = device.createShaderModule({ label: LABEL, code: causticDrawShader(ripples) })
  return preparedPipeline(device, {
    label: LABEL,
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: 'vsCaustic' },
    fragment: {
      module,
      entryPoint: 'fsCaustic',
      targets: [{ format: CAUSTIC_MAP_FORMAT, blend: { color: ADD, alpha: ADD } }],
    },
    primitive: { topology: 'triangle-strip' },
    multisample: { count: CAUSTIC_SAMPLES },
  })
}

const kitOf = (device: GPUDevice, ripples: boolean) => {
  const layoutOf = (name: string, entries: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({ label: `${LABEL} ${name}`, entries })
  const drawLayout = layoutOf('draw', [
    computeUniformEntry(D.map, {}, STAGE.vertex),
    computeBufferEntry(D.waves, 'read-only-storage', STAGE.vertex),
    computeBufferEntry(D.reach, 'read-only-storage', STAGE.vertex),
    ...(ripples
      ? [
          computeTextureEntry(D.images, 'float', '2d-array', STAGE.vertex),
          computeSamplerEntry(D.sampler, 'filtering', STAGE.vertex),
        ]
      : []),
  ])
  const reachLayout = layoutOf('reach', [
    computeUniformEntry(R.map),
    computeUniformEntry(R.view),
    computeTextureEntry(R.depth, 'depth'),
    computeStorageEntry(R.reach, true),
  ])
  const label = WATER_CAUSTICS_REACH_PASS,
    reach = device.createShaderModule({ label, code: causticReachShader() })
  const draw = drawStage(device, drawLayout, ripples),
    mark = moduleStageOver(device, [reachLayout], reach, 'csCausticMark', label),
    list = moduleStageOver(device, [reachLayout], reach, 'csCausticList', label)
  return {
    drawLayout,
    reachLayout,
    draw,
    mark,
    list,
    programs: new ProgramSet(LABEL, [draw, mark, list, waterLevelKit(device).level]),
  }
}
const plainKit = oncePerDevice((device: GPUDevice) => kitOf(device, false)),
  rippledKit = oncePerDevice((device: GPUDevice) => kitOf(device, true))

/** The programs of the caustics, one set a device, with the layouts of their groups; with `ripples`, those that add the
 *  fine ripples to the waves. */
export const causticKit = (device: GPUDevice, ripples = false) =>
  (ripples ? rippledKit : plainKit)(device)
export type CausticKit = ReturnType<typeof kitOf>
