import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { layoutsOf } from '../../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { zeroImage } from '../../../gpu/core/standIns.ts'
import { preparedPipelines } from '../../../gpu/core/preparedPipelines.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { compiledOrSwapped, type LandingGate } from '../../deferred/compileLedger.ts'
import type { PreparedPipeline } from '../../deferred/fullscreen.ts'
import type { ConeObjectsShape } from './coneObjectsWgsl.ts'
import { DFAO_STAND_IN_FORMAT } from './layout.ts'
import { dfaoLayoutsOf, type DfaoProgram } from './layouts.ts'
import { hasFloat32Filterable } from '../../../gpu/core/float32Filterable.ts'
import { coneObjectsKey, DFAO_SHADERS, dfaoShadersOf } from './shaders.ts'
import { tileScatterPipeline } from '../tileScatter.ts'
import { boundingSphere } from './sphere.ts'

const LABEL = 'Trillion3D distance-field occlusion'

/** The shaders of the passes that are single stages, by program, and the entry point of each. */
const SINGLE = {
  normals: ['normals', 'dfaoNormals'],
  clear: ['clear', 'dfaoClear'],
  combine: ['combine', 'dfaoCombine'],
  upsampleOnly: ['upsampleOnly', 'dfaoUpsampleOnly'],
  updateHistory: ['updateHistory', 'dfaoUpdateHistory'],
  filterHistory: ['filterHistory', 'dfaoFilterHistory'],
  pack: ['pack', 'dfaoPack'],
  cullObjects: ['cullObjects', 'dfaoCullObjects'],
  tileCones: ['tileCones', 'dfaoTileCones'],
  startOffsets: ['startOffsets', 'dfaoStartOffsets'],
} as const satisfies Partial<Record<DfaoProgram, readonly [keyof typeof DFAO_SHADERS, string]>>

/** The scatter's pipeline over `layout` that draws the bounding sphere's faces and runs the fragment entry `fragment`. */
function scatterPipeline(device: GPUDevice, layout: GPUPipelineLayout) {
  const module = device.createShaderModule({
    label: LABEL + ' scatter',
    code: DFAO_SHADERS.scatter,
  })
  return (fragment: string) =>
    tileScatterPipeline(device, {
      label: `${LABEL} ${fragment}`,
      layout,
      module,
      vertex: 'dfaoObjectCullVs',
      fragment,
      format: DFAO_STAND_IN_FORMAT,
      sphere: true,
    })
}

/**
 * THE OCCLUSION'S PIPELINES, once a device, each prepared off the thread (`PreparedPipeline`): a bind-group layout for
 * every program (`DFAO_LAYOUTS`); the single stages (`SINGLE`); the cones against the global field with and without the
 * meshes' fields beside it, and against the meshes' fields in each shape (`ConeObjectsShape`), made when asked; the
 * scatter's two draws (the count pass and the write pass) of the bounding sphere's faces into a stand-in target
 * that no colour is written to, back faces kept; and the sphere's buffers.
 */
export const dfaoPrograms = oncePerDevice((device: GPUDevice) => {
  const filterableMip = hasFloat32Filterable(device.features)
  const layouts = layoutsOf(device, LABEL, dfaoLayoutsOf(filterableMip))
  const pipelineLayout = (program: DfaoProgram) =>
    device.createPipelineLayout({ bindGroupLayouts: [layouts[program]] })
  const stage = (program: DfaoProgram, shader: keyof typeof DFAO_SHADERS, entry: string) => {
    const label = `${LABEL} ${shader}`
    return preparedComputeStage(
      device,
      pipelineLayout(program),
      device.createShaderModule({ label, code: dfaoShadersOf(filterableMip)[shader] }),
      entry,
      undefined,
      label,
    )
  }
  const single = Object.fromEntries(
    Object.entries(SINGLE).map(([program, [shader, entry]]) => [
      program,
      stage(program as DfaoProgram, shader, entry),
    ]),
  ) as { [K in keyof typeof SINGLE]: ReturnType<typeof stage> }
  const coneGlobal = preparedPipelines((objects: boolean) =>
    stage('coneGlobal', objects ? 'coneGlobalObjects' : 'coneGlobal', 'dfaoConeGlobal'),
  )
  const coneObjects = preparedPipelines(
    (shape: ConeObjectsShape) => stage('coneObjects', coneObjectsKey(shape), 'dfaoConeObjects'),
    coneObjectsKey,
  )
  const scatter = scatterPipeline(device, pipelineLayout('scatter'))
  return {
    layouts,
    // The engine's zero image, the device's tenure's: made on the session's handle, its close named it forgotten.
    noVectors: zeroImage(device, 'r32uint').createView(),
    single,
    coneGlobal: (objects: boolean) => coneGlobal.of(objects),
    coneObjects: (shape: ConeObjectsShape) => coneObjects.of(shape),
    countTiles: scatter('dfaoObjectCullCount'),
    writeTiles: scatter('dfaoObjectCullWrite'),
    sphere: boundingSphere(device),
    sampler: postSamplers(device).clamped,
  }
})

/** The occlusion's pipelines of a device (`dfaoPrograms`). */
export type DfaoPrograms = ReturnType<typeof dfaoPrograms>

/** What an image draws, which decides the pipelines it needs. */
export interface DfaoUse {
  /** The cones are traced against the global field. */
  global: boolean
  /** They are traced against the meshes' fields, in `shape`. */
  objects: ConeObjectsShape | undefined
}

/** The single stages that only the meshes' fields need: their culling, tile lists and offsets. */
const OBJECT_STAGES: readonly (keyof DfaoPrograms['single'])[] = [
  'cullObjects',
  'tileCones',
  'startOffsets',
]

/** The single stages by name, listed once. */
const SINGLE_NAMES = Object.keys(SINGLE) as (keyof DfaoPrograms['single'])[]

/** Whether `pipeline` of `device` is compiled; one that is not swapped in, `gate` told once it lands (`compiledOrSwapped`). */
const landed = (device: GPUDevice, pipeline: PreparedPipeline<unknown>, gate: LandingGate) =>
  compiledOrSwapped(device, pipeline, gate, CAUSE.programLanded)

/** Whether every pipeline an image of `use` draws with is compiled, each that is not swapped in (`compiledOrSwapped`): asked
 *  before the session's first image, which waits for it, so none is compiled on the frame that binds it; started after it, no
 *  frame held — the image draws no occlusion meanwhile —, `gate` told once it lands, which draws the view again. Where they
 *  were asked after it too, the first field that landed after the first image — the global field's passes, a mesh made at run
 *  time — held the frames while the whole chain compiled: the view stood frozen. Every pipeline is read, whatever the first
 *  answers. */
export function dfaoProgramsReady(
  device: GPUDevice,
  programs: DfaoPrograms,
  use: DfaoUse,
  gate: LandingGate,
) {
  let ready = true
  for (const name of SINGLE_NAMES)
    if (use.objects || !OBJECT_STAGES.includes(name))
      ready = landed(device, programs.single[name], gate) && ready
  if (use.global) ready = landed(device, programs.coneGlobal(!!use.objects), gate) && ready
  if (use.objects) {
    ready = landed(device, programs.coneObjects(use.objects), gate) && ready
    ready = landed(device, programs.countTiles, gate) && ready
    ready = landed(device, programs.writeTiles, gate) && ready
  }
  return ready
}
