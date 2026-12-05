import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { layoutsOf } from '../../../gpu/core/computeBindings.ts'
import { pipelineLayoutOf } from '../../deferred/fullscreen.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { zeroImage } from '../../../gpu/core/standIns.ts'
import { preparedPipelines } from '../../../gpu/core/preparedPipelines.ts'
import { programSwapped, type LandingGate } from '../../deferred/compileLedger.ts'
import type { ConeObjectsShape } from './coneObjectsWgsl.ts'
import { DFAO_STAND_IN_FORMAT } from './layout.ts'
import { dfaoLayoutsOf, type DfaoProgram } from './layouts.ts'
import { hasFloat32Filterable } from '../../../gpu/core/float32Filterable.ts'
import { coneObjectsKey, DFAO_SHADERS, dfaoShadersOf } from './shaders.ts'
import { tileScatterPipeline } from '../tileScatter.ts'
import { boundingSphere } from './sphere.ts'

const LABEL = 'Trillion3D field-sky occlusion'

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
  const pipelineLayout = (program: DfaoProgram) => pipelineLayoutOf(device, [layouts[program]])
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
  /** Each shape's program, found by its place (`global` 1, `traverseMips` 2): no key's name made at an image. */
  const byShape: ReturnType<typeof coneObjects.of>[] = []
  const scatter = scatterPipeline(device, pipelineLayout('scatter'))
  return {
    layouts,
    // The engine's zero image, the device's tenure's: made on the session's handle, its close named it forgotten.
    noVectors: zeroImage(device, 'r32uint').createView(),
    single,
    coneGlobal: (objects: boolean) => coneGlobal.of(objects),
    coneObjects: (global: boolean, traverseMips: boolean) =>
      (byShape[(global ? 1 : 0) | (traverseMips ? 2 : 0)] ??= coneObjects.of({
        global,
        traverseMips,
      })),
    countTiles: scatter('dfaoObjectCullCount'),
    writeTiles: scatter('dfaoObjectCullWrite'),
    sphere: boundingSphere(device),
    sampler: postSamplers(device).clamped,
  }
})

/** The occlusion's pipelines of a device (`dfaoPrograms`). */
export type DfaoPrograms = ReturnType<typeof dfaoPrograms>

/** The single stages' names, listed once. */
const SINGLE_NAMES = Object.keys(SINGLE) as (keyof typeof SINGLE)[]

/** The single stages that only the meshes' fields need: their culling, tile lists and offsets. */
const OBJECT_STAGES: readonly (keyof DfaoPrograms['single'])[] = [
  'cullObjects',
  'tileCones',
  'startOffsets',
]

/** Whether every pipeline an image of `global` and `objects` (the meshes' fields, `traverseMips` their cones' walk) draws with is
 *  compiled, each that is not swapped in (`programSwapped`): asked before the session's first image, which waits for it, so none is
 *  compiled on the frame that binds it; started after it, no frame held — the image draws no occlusion meanwhile —, `gate` told
 *  once it lands, which draws the view again. Where they were asked after it too, the first field that landed after the first
 *  image — the global field's passes, a mesh made at run time — held the frames while the whole chain compiled: the view stood
 *  frozen. Every pipeline is read, whatever the first answers; nothing made (`SINGLE_NAMES`). */
export function dfaoProgramsReady(
  device: GPUDevice,
  programs: DfaoPrograms,
  global: boolean,
  objects: boolean,
  traverseMips: boolean,
  gate: LandingGate,
) {
  let ready = true
  for (let k = 0; k < SINGLE_NAMES.length; k++) {
    const name = SINGLE_NAMES[k]!
    if (!objects && OBJECT_STAGES.includes(name)) continue
    if (!programSwapped(device, programs.single[name], gate)) ready = false
  }
  if (global && !programSwapped(device, programs.coneGlobal(objects), gate)) ready = false
  if (!objects) return ready
  if (!programSwapped(device, programs.coneObjects(global, traverseMips), gate)) ready = false
  if (!programSwapped(device, programs.countTiles, gate)) ready = false
  return programSwapped(device, programs.writeTiles, gate) && ready
}
