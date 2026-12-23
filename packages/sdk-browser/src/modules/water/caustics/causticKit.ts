import {
  WATER_CAUSTICS_LAY_PASS,
  WATER_CAUSTICS_LEVELS_PASS,
  WATER_CAUSTICS_PASS,
  WATER_CAUSTICS_REACH_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import {
  computeStorageEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeSamplerEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { moduleStageOver } from '../../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { preparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { ProgramSet } from '../../../lighting/deferred/programSet.ts'
import { STAGE } from '../waterLayout.ts'
import {
  causticDrawShader,
  causticLayShader,
  causticLevelShader,
  causticReachShader,
} from './causticsWgsl.ts'
import {
  CAUSTIC_DRAW_BINDINGS as D,
  CAUSTIC_LAY_BINDINGS as L,
  CAUSTIC_LEVEL_BINDINGS as M,
  CAUSTIC_MAP_FORMAT,
  CAUSTIC_REACH_BINDINGS as R,
  CAUSTIC_SAMPLES,
} from './layout.ts'

const LABEL = WATER_CAUSTICS_PASS
const ADD: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }

const drawStage = (device: GPUDevice, layout: GPUBindGroupLayout) => {
  const module = device.createShaderModule({ label: LABEL, code: causticDrawShader() })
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

/** The programs of the caustics, one set a device, with the layouts of their groups. */
export const causticKit = oncePerDevice((device: GPUDevice) => {
  const layoutOf = (name: string, entries: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({ label: `${LABEL} ${name}`, entries })
  const stage = (layout: GPUBindGroupLayout, code: string, label: string, ...entries: string[]) => {
    const module = device.createShaderModule({ label, code })
    return entries.map((entry) => moduleStageOver(device, [layout], module, entry, label))
  }
  const drawLayout = layoutOf('draw', [
    { binding: D.map, visibility: STAGE.vertex, buffer: { type: 'uniform' } },
    { binding: D.waves, visibility: STAGE.vertex, buffer: { type: 'read-only-storage' } },
    { binding: D.reach, visibility: STAGE.vertex, buffer: { type: 'read-only-storage' } },
  ])
  const reachLayout = layoutOf('reach', [
    computeUniformEntry(R.map),
    computeUniformEntry(R.view),
    computeTextureEntry(R.depth, 'depth'),
    computeStorageEntry(R.reach, true),
  ])
  const levelLayout = layoutOf('level', [
    computeTextureEntry(M.finer, 'unfilterable-float', '2d-array'),
    computeStorageTextureEntry(M.coarser, CAUSTIC_MAP_FORMAT, 'write-only', '2d-array'),
  ])
  const layLayout = layoutOf('lay', [
    computeUniformEntry(L.map),
    computeUniformEntry(L.view),
    computeTextureEntry(L.depth, 'depth'),
    computeTextureEntry(L.caustics, 'float', '2d-array'),
    computeSamplerEntry(L.linear),
    computeStorageTextureEntry(L.sunMask, 'r32float', 'read-write', '2d-array'),
    computeStorageEntry(L.reach, false),
  ])
  const draw = drawStage(device, drawLayout),
    [mark, list] = stage(
      reachLayout,
      causticReachShader(),
      WATER_CAUSTICS_REACH_PASS,
      'csCausticMark',
      'csCausticList',
    ),
    [level] = stage(
      levelLayout,
      causticLevelShader(),
      WATER_CAUSTICS_LEVELS_PASS,
      'csCausticLevel',
    ),
    [lay] = stage(layLayout, causticLayShader(), WATER_CAUSTICS_LAY_PASS, 'csCausticLay')
  return {
    drawLayout,
    reachLayout,
    levelLayout,
    layLayout,
    draw,
    mark: mark!,
    list: list!,
    level: level!,
    lay: lay!,
    programs: new ProgramSet(LABEL, [draw, mark!, list!, level!, lay!]),
  }
})
export type CausticKit = ReturnType<typeof causticKit>
