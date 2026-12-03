import type { FieldSkyOcclusionSettings } from '../../../../../sdk-core/src/contracts/fieldSkyOcclusionOptions.ts'
import { linkHistories, stampFor } from '../../../gpu/core/stampOnSubmit.ts'
import { dispatchOn } from '../../../gpu/core/computeStages.ts'
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import {
  AO_DOWNSAMPLE,
  CONE_DIRECTIONS,
  TILE_SIZE,
  occlusionBuffers,
  tileCounts,
  type OcclusionBuffers,
} from './cones.ts'
import { CONE_GLOBAL_GROUP } from './coneGlobalWgsl.ts'
import { COMBINE_GROUP } from './combineWgsl.ts'
import { CULL_GROUP } from './cullWgsl.ts'
import { CLEAR_GROUP } from './gridWgsl.ts'
import { dfaoGroups, dfaoPackFrom, type DfaoSources } from './groups.ts'
import { DFAO_PARAMS } from './layout.ts'
import { dfaoPrograms, dfaoProgramsReady, type DfaoPrograms } from './pipelines.ts'
import { writeDfaoParams, type DfaoHistory, type DfaoImage, type DfaoScene } from './params.ts'
import { HISTORY_GROUP } from './historyWgsl.ts'
import { encodeTileScatter, tileScatterTargets } from '../tileScatter.ts'
import { ensureDfaoView, type DfaoShape, type DfaoView } from './view.ts'
import { objectCapacity } from '../../rays/meshTrace/gridPasses.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import type { DfaoState } from './state.ts'

const LABEL = 'Trillion3D field-sky occlusion'
const GRID_PASS: GPUComputePassDescriptor = { label: `${LABEL} grid` }
const CULL_PASS: GPUComputePassDescriptor = { label: `${LABEL} cull` }
const OFFSETS_PASS: GPUComputePassDescriptor = { label: `${LABEL} offsets` }
const CONES_PASS: GPUComputePassDescriptor = { label: `${LABEL} cones` }
const HISTORY_PASS: GPUComputePassDescriptor = { label: `${LABEL} history` }
const PACK_PASS: GPUComputePassDescriptor = { label: `${LABEL} pack` }
const SCATTER = frameRecord(tileScatterTargets(LABEL))
/** The image's compute passes that follow one another, one pass but on a frame timed per pass. */
const steps = new ComputeRun()

/** What an image gives the occlusion to draw. */
export interface DfaoInputs extends Omit<DfaoSources, 'vectors'> {
  /** The surfaces' vectors of motion, where the velocity stage drew them (`image.velocity`). */
  vectors?: GPUTextureView
  settings: FieldSkyOcclusionSettings
  image: DfaoImage
  /** The sky light's occlusion distances (`occlusionDistances`), in centimetres. */
  distances: DfaoScene['distances']
  /** The history is dropped this image: a camera cut, a transform reset, a cube capture. */
  historyCut: boolean
  /** Darkens the bent normals the history ended in before the lit pass reads them, without touching the history: given the
   *  encoder to dispatch on, the texture they are in (`rgba16float`, the bent normal and the depth in centimetres) and its size in
   *  pixels, it returns a texture of the same kind and size holding the image to light with, or nothing for the bent normals
   *  as they are (`encodeCapsuleSkyShadows`). */
  skyShadows?: (
    encoder: GPUCommandEncoder,
    bent: GPUTextureView,
    size: readonly [number, number],
  ) => GPUTextureView | undefined
}

const floats = new Float32Array(DFAO_PARAMS.words)
const words = new Uint32Array(floats.buffer)
/** The grid's and the cones' sizes and the tiles of an image, written over by each pass that reads them. */
const sized: OcclusionBuffers = { grid: [0, 0], cones: [0, 0] }
const tiled: [number, number] = [0, 0]
/** The groups that pack the image from either texture of the history (`packGroups`), by the texture. */
const PACKS = ['pack0', 'pack1'] as const

/** The normals and depths grid, and the cones' visibilities set to one. */
function encodeGrid(programs: DfaoPrograms, view: DfaoView, groups: Record<string, GPUBindGroup>) {
  const { grid, cones } = occlusionBuffers(view.shape.extent, sized)
  const pass = steps.pass(GRID_PASS)
  dispatchOn(
    pass,
    programs.single.normals,
    groups.normals,
    ceilDiv(grid[0], TILE_SIZE),
    ceilDiv(grid[1], TILE_SIZE),
  )
  dispatchOn(
    pass,
    programs.single.clear,
    groups.clear,
    ceilDiv(CONE_DIRECTIONS * cones[0] * cones[1], CLEAR_GROUP),
  )
}

/** The lists the tile lists fill, emptied: before the grid's pass, which they follow in the run. */
function clearTileLists(encoder: GPUCommandEncoder, view: DfaoView) {
  encoder.clearBuffer(view.objectArgs)
  encoder.clearBuffer(view.tileCounts)
  encoder.clearBuffer(view.tileArgs)
}

/** The meshes culled to the view, the tiles' cones, then each mesh's tiles counted, given their runs and written. */
function encodeTileLists(
  programs: DfaoPrograms,
  view: DfaoView,
  groups: Record<string, GPUBindGroup>,
  image: DfaoImage,
) {
  const tiles = tileCounts(image.view[0], image.view[1], tiled)
  const first = steps.pass(CULL_PASS)
  dispatchOn(
    first,
    programs.single.cullObjects,
    groups.cullObjects,
    ceilDiv(view.shape.objects, CULL_GROUP),
  )
  dispatchOn(first, programs.single.tileCones, groups.tileCones, tiles[0], tiles[1])
  scatter(steps.apart(), programs, view, groups, tiles, 'count')
  const offsets = steps.pass(OFFSETS_PASS)
  dispatchOn(
    offsets,
    programs.single.startOffsets,
    groups.startOffsets,
    ceilDiv(view.shape.objects, CULL_GROUP),
  )
  steps.apart().clearBuffer(view.tileCounts)
  scatter(steps.apart(), programs, view, groups, tiles, 'write')
}

/** The bounding spheres of the culled meshes drawn into the tile grid: the count pass or the write pass. */
function scatter(
  encoder: GPUCommandEncoder,
  programs: DfaoPrograms,
  view: DfaoView,
  groups: Record<string, GPUBindGroup>,
  tiles: readonly [number, number],
  which: 'count' | 'write',
) {
  SCATTER.target.view = view.standIn.view
  encodeTileScatter(
    encoder,
    SCATTER[which],
    which === 'count' ? programs.countTiles : programs.writeTiles,
    groups.scatter,
    tiles[0],
    tiles[1],
    view.objectArgs,
    programs.sphere,
  )
}

/** The cones traced against the global field and the meshes' fields where `global` and `traced`, then combined into bent normals. */
function encodeCones(
  programs: DfaoPrograms,
  view: DfaoView,
  groups: Record<string, GPUBindGroup>,
  global: boolean,
  traced: boolean,
  settings: FieldSkyOcclusionSettings,
) {
  const { cones } = occlusionBuffers(view.shape.extent, sized)
  const pass = steps.pass(CONES_PASS)
  if (global) {
    dispatchOn(
      pass,
      programs.coneGlobal(traced),
      groups.coneGlobal,
      ceilDiv(cones[0], CONE_GLOBAL_GROUP),
      ceilDiv(cones[1], CONE_GLOBAL_GROUP),
    )
  }
  const objects = traced ? programs.coneObjects(global, settings.traverseMips).get() : undefined
  if (objects) {
    pass.setPipeline(objects)
    pass.setBindGroup(0, groups.coneObjects)
    pass.dispatchWorkgroupsIndirect(view.tileArgs, 0)
  }
  dispatchOn(
    pass,
    programs.single.combine,
    groups.combine,
    ceilDiv(cones[0], COMBINE_GROUP),
    ceilDiv(cones[1], COMBINE_GROUP),
  )
}

/**
 * The bent normals upsampled to the grid and filtered over time: with a history to read, the upsample mixed with the last
 * image's where the surface was (and, with the stability pass, the values that dropped their history filled from the
 * stable ones round them, into the history's own texture); else the upsample alone, which becomes the history. Returns
 * the texture the image is in, and which holds the history next.
 */
function encodeHistory(
  programs: DfaoPrograms,
  view: DfaoView,
  groups: Record<string, GPUBindGroup>,
  read: boolean,
  stability: boolean,
) {
  const pass = steps.pass(HISTORY_PASS)
  historyStep(pass, programs, view, groups, read ? 'updateHistory' : 'upsampleOnly')
  const stable = read && stability
  if (stable) historyStep(pass, programs, view, groups, 'filterHistory')
  return stable ? view.historyAt : ((1 - view.historyAt) as 0 | 1)
}

/** One step of the history (`encodeHistory`) over the grid. */
function historyStep(
  pass: GPUComputePassEncoder,
  programs: DfaoPrograms,
  view: DfaoView,
  groups: Record<string, GPUBindGroup>,
  program: 'upsampleOnly' | 'updateHistory' | 'filterHistory',
) {
  const { grid } = occlusionBuffers(view.shape.extent, sized)
  dispatchOn(
    pass,
    programs.single[program],
    groups[program],
    ceilDiv(grid[0], HISTORY_GROUP),
    ceilDiv(grid[1], HISTORY_GROUP),
  )
}

/** The image the history ended in, in the texture `at` of the history (`encodeHistory`), packed into the buffer the lit pass
 *  reads (`packWgsl.ts`). */
function encodePack(programs: DfaoPrograms, view: DfaoView, group: GPUBindGroup) {
  const { grid } = occlusionBuffers(view.shape.extent, sized)
  const pass = steps.pass(PACK_PASS)
  dispatchOn(
    pass,
    programs.single.pack,
    group,
    ceilDiv(grid[0], HISTORY_GROUP),
    ceilDiv(grid[1], HISTORY_GROUP),
  )
}

type Dfao = {
  programs: ReturnType<typeof dfaoPrograms>
  view: NonNullable<DfaoState['view']>
}

/** The shape an image asks, written in place (`dfaoViewOf`): a frame record, the extent of a
 *  closed session's image let go (`frameRecord`). */
const asked: DfaoShape = frameRecord({ extent: [0, 0], objects: 0, perTile: 0 })

/** The view the image is drawn into, made again where it cannot hold the image (`state.why` says why it cannot be made). */
function dfaoViewOf(state: DfaoState, device: GPUDevice, inputs: DfaoInputs) {
  asked.extent = inputs.image.extent
  asked.objects = objectCapacity(inputs.objects?.count ?? 0)
  asked.perTile = inputs.settings.objectsPerCullTile
  const before = state.view,
    view = ensureDfaoView(state, device, asked)
  // A view made now is linked before its first stamp: its history is its state's, a reset of the
  // state one of the view's.
  if (view && view !== before) linkHistories(state, view)
  return view
}

/** What the image's uniform and groups are given, written over at each image (`uploadDfao`): frame
 *  records, the image's sources let go after the ask. */
const history: DfaoHistory = frameRecord({ lastView: undefined })
const scene: DfaoScene = frameRecord({
  objects: 0,
  sphereIndices: 0,
  distances: { object: 0, global: 0 },
})
const sources: DfaoSources = frameRecord({
  depth: undefined as never,
  surfaceNormals: undefined as never,
  vectors: undefined as never,
  field: undefined,
  objects: undefined,
})

/** The image's parameters written and the bind groups of its passes. */
function uploadDfao(
  device: GPUDevice,
  programs: Dfao['programs'],
  view: Dfao['view'],
  inputs: DfaoInputs,
  reading: boolean,
) {
  history.lastView = reading ? view.lastView : undefined
  scene.objects = inputs.objects?.count ?? 0
  scene.sphereIndices = programs.sphere.indexCount
  scene.distances = inputs.distances
  writeDfaoParams(floats, words, inputs.image, inputs.settings, scene, history)
  device.queue.writeBuffer(view.params, 0, floats)
  sources.depth = inputs.depth
  sources.surfaceNormals = inputs.surfaceNormals
  sources.vectors = inputs.vectors ?? programs.noVectors
  sources.field = inputs.field
  sources.objects = inputs.objects
  const groups = dfaoGroups(device, programs, view, sources, view.historyAt)
  sources.depth = sources.surfaceNormals = sources.vectors = undefined as never
  sources.field = sources.objects = undefined
  return groups
}

/** The passes of an image in order: the grid, the tile lists and the cones, the history and the pack; the view's history moved on. */
function encodeDfaoChain(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  programs: Dfao['programs'],
  view: Dfao['view'],
  groups: ReturnType<typeof dfaoGroups>,
  inputs: DfaoInputs,
  global: boolean,
  traced: boolean,
  reading: boolean,
) {
  const { settings, image } = inputs
  if (traced) clearTileLists(encoder, view)
  steps.begin(encoder)
  encodeGrid(programs, view, groups)
  if (traced) encodeTileLists(programs, view, groups, image)
  encodeCones(programs, view, groups, global, traced, settings)
  const at = encodeHistory(programs, view, groups, reading, settings.stabilityPass)
  const lit = inputs.skyShadows?.(
    steps.apart(),
    view.history[at].view,
    occlusionBuffers(view.shape.extent, sized).grid,
  )
  encodePack(programs, view, lit ? dfaoPackFrom(device, programs, view, lit) : groups[PACKS[at]])
  steps.end()
  // The next image's history once this one is submitted (`stampFor`): a dropped image leaves it.
  const next = stampFor(encoder, view)
  next.set('historyAt', at)
  next.set('historyValid', settings.useHistory)
  const last = next.list('lastView', 2)
  last[0] = Math.floor(image.view[0] / AO_DOWNSAMPLE)
  last[1] = Math.floor(image.view[1] / AO_DOWNSAMPLE)
}

/**
 * THE FIELD-SKY OCCLUSION OF AN IMAGE (`encodeFieldSkyOcclusion`), before the lighting that reads it:
 * the normals and depths grid; the cones' visibilities set to one; where the meshes' fields are traced, the
 * meshes culled to the view, their tiles listed and the cones traced against them; the cones traced against the global
 * field; the visibilities combined into bent normals; the bent normals upsampled and filtered over time; the image
 * packed into the buffer the lit pass reads (`view.packed`). It returns the view that holds the image, at the grid's
 * resolution, or nothing — and states why — where it cannot be drawn: no field to trace, the programs still compiling
 * (swapped in after the first image, `dfaoProgramsReady`), or the memory budget.
 */
export function encodeFieldSkyOcclusion(
  state: DfaoState,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  inputs: DfaoInputs,
) {
  const { settings, field, objects } = inputs
  const global = !!field && inputs.distances.global > 0 && (objects?.count ?? 0) > 0
  const traced = settings.objects && !!objects && objects.count > 0
  if (!global && !traced) return undefined
  const programs = dfaoPrograms(device)
  // Every pipeline of the chain asked or swapped in here, before the view, the params or the history move.
  if (!dfaoProgramsReady(device, programs, global, traced, settings.traverseMips, state.gate))
    return undefined
  const view = dfaoViewOf(state, device, inputs)
  if (!view) return undefined
  const reading = settings.useHistory && view.historyValid && !inputs.historyCut
  const groups = uploadDfao(device, programs, view, inputs, reading)
  encodeDfaoChain(device, encoder, programs, view, groups, inputs, global, traced, reading)
  return view
}
