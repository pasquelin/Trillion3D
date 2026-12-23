import {
  WATER_CAUSTICS_PASS,
  WATER_CAUSTICS_REACH_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import {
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
  const stage = (layout: GPUBindGroupLayout, code: string, label: string, ...entries: string[]) => {
    const module = device.createShaderModule({ label, code })
    return entries.map((entry) => moduleStageOver(device, [layout], module, entry, label))
  }
  const read: GPUBindGroupLayoutEntry[] = [
    { binding: D.map, visibility: STAGE.vertex, buffer: { type: 'uniform' } },
    { binding: D.waves, visibility: STAGE.vertex, buffer: { type: 'read-only-storage' } },
    { binding: D.reach, visibility: STAGE.vertex, buffer: { type: 'read-only-storage' } },
  ]
  const drawLayout = layoutOf('draw', [
    ...read,
    ...((ripples
      ? [
          { binding: D.images, visibility: STAGE.vertex, texture: { viewDimension: '2d-array' } },
          { binding: D.sampler, visibility: STAGE.vertex, sampler: {} },
        ]
      : []) as GPUBindGroupLayoutEntry[]),
  ])
  const reachLayout = layoutOf('reach', [
    computeUniformEntry(R.map),
    computeUniformEntry(R.view),
    computeTextureEntry(R.depth, 'depth'),
    computeStorageEntry(R.reach, true),
  ])
  const draw = drawStage(device, drawLayout, ripples),
    [mark, list] = stage(
      reachLayout,
      causticReachShader(),
      WATER_CAUSTICS_REACH_PASS,
      'csCausticMark',
      'csCausticList',
    )
  return {
    drawLayout,
    reachLayout,
    draw,
    mark: mark!,
    list: list!,
    programs: new ProgramSet(LABEL, [draw, mark!, list!, waterLevelKit(device).level]),
  }
}
const plainKit = oncePerDevice((device: GPUDevice) => kitOf(device, false)),
  rippledKit = oncePerDevice((device: GPUDevice) => kitOf(device, true))

/** The programs of the caustics, one set a device, with the layouts of their groups; with `ripples`, those that add the
 *  fine ripples to the waves. */
export const causticKit = (device: GPUDevice, ripples = false) =>
  (ripples ? rippledKit : plainKit)(device)
export type CausticKit = ReturnType<typeof kitOf>
