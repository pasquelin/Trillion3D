import { NO_RASTERS, type GraphRasters } from '../../materials/graph/graphRasters.ts'
import type { GpuRasterInput } from '../../visibility/raster/types.ts'
import {
  LIST_TESS_DISPATCH,
  MODE_DEPTH,
  RASTER_PASSES,
  RASTER_PASS_MAIN,
  headerWord,
  type RasterPass,
} from '../../visibility/raster/contract.ts'
import {
  DISPATCH_DICE,
  DISPATCH_RESUME,
  DISPATCH_SPLIT,
  LOSS_WORDS,
  MAX_SPLIT_LEVELS,
  OCCLUSION_MAIN,
  OCCLUSION_NONE,
  OCCLUSION_POST,
  PASS_DISPATCH_WORDS,
  dispatchOffset,
} from '../../visibility/tessellation/contract.ts'
import { createTessellationGroups, type PassPyramid } from './groups.ts'
import { createTessellationPrograms } from './programs.ts'
import { growCapacity } from '../../visibility/tessellation/growth.ts'
import { createTessellationLosses } from './losses.ts'
import { createTessellationResources } from './resources.ts'
import type { TessellationOcclusion } from '../../visibility/tessellation/input.ts'
import type { TessellationResources } from './resources.ts'
import {
  TESS_CHAIN_SHADOW,
  TESS_CHAIN_SHADOW_POST,
  TESS_UNIFORM,
  writeTessellationUniform,
  type TessellationCapacity,
  type TessellationSettings,
  type TessellationSight,
  type TessellationView,
} from '../../visibility/tessellation/uniform.ts'
import type { DisplacementRecords } from '../../materials/table/displacementRecord.ts'

/** Dispatches a pass's levels encode: the seeding, then a plan and a split for each level, then the
 *  dicing's arguments — and the two that take up what the main pass's occlusion test hid, in the
 *  post pass that tests one (`RESUME_DISPATCHES`). */
const TESSELLATION_DISPATCHES = 2 + 2 * MAX_SPLIT_LEVELS
const RESUME_DISPATCHES = 2

/** What a pass that tests no previous pyramid writes for its matrix. */
const ZERO_MATRIX = new Float32Array(16)
const NO_VIEW = [0, 0]
/** @internal A chain that tests no pyramid: the cut in one pass, and the shadow maps' chain of a
 *  frame with no kept pyramid (`shadowSide`); the first value of every sight record, and what the
 *  uniform's fixture writes where a test names none (`uniform.fixture.ts`). */
export const NO_SIGHT: Readonly<TessellationSight> = {
  mode: OCCLUSION_NONE,
  prevViewProj: ZERO_MATRIX,
  depthMap: NO_VIEW,
  prevDepthMap: NO_VIEW,
  prevSize: NO_VIEW,
  maxOccluded: 0,
  mainArgs: 0,
}

type Programs = ReturnType<typeof createTessellationPrograms>
type Groups = ReturnType<typeof createTessellationGroups>

/** The pyramid each pass tests against, and whether it takes up what the main pass hid: set as the
 *  pass begins; the stand-in where it tests none. */
const standInPyramids = (resources: ReturnType<typeof createTessellationResources>) =>
  RASTER_PASSES.map((): PassPyramid => ({
    view: resources.standIn.pyramid,
    levels: resources.standIn.levels,
  }))

/** The dicing of `pass`'s visible patches, in the rule of `mode`, launched from `dispatch`. */
function encodeDice(
  compute: GPUComputePassEncoder,
  programs: Programs,
  groups: Groups,
  dispatch: GPUBuffer,
  input: GpuRasterInput,
  pass: RasterPass,
  mode: number,
) {
  const dice = programs.dice[mode === MODE_DEPTH ? 0 : 1]!.get()
  if (!dice) return
  compute.setBindGroup(0, groups.of('dice', pass, input))
  compute.setPipeline(dice)
  compute.dispatchWorkgroupsIndirect(dispatch, dispatchOffset(pass, DISPATCH_DICE))
}

/** The seeding of `pass` — a workgroup a cluster of the raster's list of tessellated clusters, which
 *  `lists` holds —, what the main pass's occlusion test hid taken up again when `resume`, the six
 *  levels of splitting each a plan and a split launched from the `dispatch` buffer, then the dicing's
 *  arguments, in `compute`, over `input`. */
function encodeLevels(
  compute: GPUComputePassEncoder,
  programs: Programs,
  groups: Groups,
  dispatch: GPUBuffer,
  lists: GPUBuffer,
  input: GpuRasterInput,
  pass: RasterPass,
  resume: boolean,
) {
  const split = dispatchOffset(pass, DISPATCH_SPLIT)
  const seed = programs.seed.get(),
    plan = programs.plan.get(),
    splitting = programs.split.get(),
    visibleArgs = programs.visibleArgs.get(),
    resumeArgs = resume ? programs.resumeArgs.get() : undefined,
    resuming = resume ? programs.resume.get() : undefined
  // The levels feed one another: none runs unless every program is compiled.
  if (!seed || !plan || !splitting || !visibleArgs || (resume && !(resumeArgs && resuming))) return
  compute.setBindGroup(0, groups.of('seed', pass, input))
  compute.setPipeline(seed)
  compute.dispatchWorkgroupsIndirect(lists, (headerWord(pass) + LIST_TESS_DISPATCH) * 4)
  if (resumeArgs && resuming) {
    runProgram(compute, groups, 'plan', pass, input, resumeArgs)
    compute.dispatchWorkgroups(1)
    compute.setBindGroup(0, groups.of('seed', pass, input))
    compute.setPipeline(resuming)
    compute.dispatchWorkgroupsIndirect(dispatch, dispatchOffset(pass, DISPATCH_RESUME))
  }
  for (let level = 0; level < MAX_SPLIT_LEVELS; level++) {
    runProgram(compute, groups, 'plan', pass, input, plan)
    compute.dispatchWorkgroups(1)
    runProgram(compute, groups, 'split', pass, input, splitting)
    compute.dispatchWorkgroupsIndirect(dispatch, split)
  }
  runProgram(compute, groups, 'plan', pass, input, visibleArgs)
  compute.dispatchWorkgroups(1)
}

/** `pipeline` set in `compute` over the group of `program` for `pass` on `input`. */
function runProgram(
  compute: GPUComputePassEncoder,
  groups: Groups,
  program: 'plan' | 'split',
  pass: RasterPass,
  input: GpuRasterInput,
  pipeline: GPUComputePipeline,
) {
  compute.setBindGroup(0, groups.of(program, pass, input))
  compute.setPipeline(pipeline)
}

/** What writes the uniform of a chain (`TESS_CHAIN_SHADOW`, or a pass of the cut): its regions of the
 *  `tess` buffer from the layout, the words laid in one scratch and sent. */
function uniformWriter(device: GPUDevice, resources: TessellationResources) {
  const floats = new Float32Array(TESS_UNIFORM.words),
    ints = new Uint32Array(floats.buffer)
  const { layout, capacity } = resources
  /** The regions of the chain written, rewritten in place at each write. */
  const regions = {
    args: 0,
    queue: layout.queue,
    visible: 0,
    occluded: layout.occluded,
    windows: layout.windows,
    dispatch: 0,
    disp: layout.disp,
    list: 0,
    lost: 0,
    layered: false,
  }
  return (
    chain: number,
    view: TessellationView,
    settings: TessellationSettings,
    sight: TessellationSight,
  ) => {
    regions.args = layout.args[chain]!
    regions.visible = layout.visible[chain]!
    regions.dispatch = chain * PASS_DISPATCH_WORDS
    regions.list = chain < RASTER_PASSES.length ? headerWord(chain as RasterPass) : 0
    regions.lost = layout.lost + chain * LOSS_WORDS
    regions.layered = chain >= RASTER_PASSES.length
    writeTessellationUniform(floats, ints, view, settings, capacity, regions, sight)
    device.queue.writeBuffer(resources.uniforms[chain]!, 0, floats)
  }
}

/** The pyramid `pass` tests its patches against and what its test reads of the views: the main
 *  pass's the previous image's, the post pass's this image's, once the main pass's depth built it;
 *  none where the cut runs in one pass, written in place into `sight`, the pass's record. Sets
 *  `pyramid` to it (the stand-in where there is none). */
function passSight(
  pass: RasterPass,
  occlusion: TessellationOcclusion,
  resources: TessellationResources,
  pyramid: PassPyramid,
  sight: TessellationSight,
) {
  const main = pass === RASTER_PASS_MAIN
  const source = occlusion.previous && (main ? occlusion.previous : occlusion.current())
  if (source) resources.keepOccluded()
  pyramid.view = source?.view ?? resources.standIn.pyramid
  pyramid.levels = source?.levels ?? resources.standIn.levels
  const { uniforms } = occlusion
  sight.mode = !source ? OCCLUSION_NONE : main ? OCCLUSION_MAIN : OCCLUSION_POST
  sight.prevViewProj = uniforms.prevViewProj ?? ZERO_MATRIX
  sight.depthMap = uniforms.depthMap
  sight.prevDepthMap = uniforms.prevDepthMap ?? NO_VIEW
  sight.prevSize = uniforms.prevSize ?? NO_VIEW
  sight.maxOccluded = resources.maxOccluded
  sight.mainArgs = resources.layout.args[RASTER_PASS_MAIN]!
}

/** `pass` of the cut begins, before its binning, on the image's `input`: its uniform written with
 *  the pyramid it tests (`passSight`, which sets `pyramid` and writes the pass's record `sight`),
 *  whether it takes up what the main pass hid kept in `resumes`, its state cleared. */
function beginPass(
  encoder: GPUCommandEncoder,
  input: GpuRasterInput,
  pass: RasterPass,
  resources: TessellationResources,
  pyramid: PassPyramid,
  sight: TessellationSight,
  resumes: boolean[],
  write: ReturnType<typeof uniformWriter>,
) {
  const { displaced, view, settings, occlusion } = input.tessellation!
  resources.follow(displaced)
  passSight(pass, occlusion, resources, pyramid, sight)
  resumes[pass] = pass !== RASTER_PASS_MAIN && sight.mode !== OCCLUSION_NONE
  write(pass, view, settings, sight)
  resources.clearArgs(encoder, pass)
}

/**
 * What the shadow maps' chain shares with the cut's (`./shadows/`): the
 * buffers it runs in. Its two chains' uniforms — the main pass's and the post pass's, as the cut's two
 * passes — are written once an image, with the displaced surfaces' records (`prepare`: the image's threshold,
 * the settings and the shadow maps' level-of-detail scale), and again where the raster keeps a pyramid
 * to test the patches against (`sight`: the main pass tests the previous frame's and keeps the patches it
 * hides, the post pass this frame's and takes them up again); the state of a chain is cleared before each
 * chunk of casters (`clear`); the cut's passes have dealt with their lists by then.
 */
function shadowSide(resources: TessellationResources, write: ReturnType<typeof uniformWriter>) {
  /** The image's numbers (`prepare`), rewritten in place: a shadow map has no projection nor
   *  height of its own, its threshold and level-of-detail scale given. */
  const view: TessellationView = { projection: 0, height: 0, threshold: 0, lodScale: 1 }
  const settings: TessellationSettings = {
    tessellationDicingRate: 0,
    tessellationMaxPatchesPerGroup: 0,
  }
  /** The image gave its numbers (`prepare`) and no chain has written its uniforms from them yet:
   *  they are written when the first chain begins, or with the sight. */
  let unwritten = false
  /** The sights of the two chains testing the pyramid, rewritten in place (`sightOf`). */
  const mainSight: TessellationSight = { ...NO_SIGHT, mode: OCCLUSION_MAIN }
  const postSight: TessellationSight = { ...NO_SIGHT, mode: OCCLUSION_POST }
  /** `sight` as the instance's buffers stand now. */
  const sightOf = (sight: TessellationSight) => {
    sight.maxOccluded = resources.capacity.visible
    sight.mainArgs = resources.layout.args[TESS_CHAIN_SHADOW]!
    return sight
  }
  const writeBoth = (main: TessellationSight, post: TessellationSight) => {
    write(TESS_CHAIN_SHADOW, view, settings, main)
    write(TESS_CHAIN_SHADOW_POST, view, settings, post)
  }
  return {
    resources,
    prepare(
      displaced: Pick<DisplacementRecords, 'ints' | 'version'>,
      given: TessellationSettings,
      threshold: number,
      lodScale: number,
    ) {
      resources.follow(displaced)
      view.threshold = threshold
      view.lodScale = lodScale
      settings.tessellationDicingRate = given.tessellationDicingRate
      settings.tessellationMaxPatchesPerGroup = given.tessellationMaxPatchesPerGroup
      unwritten = true
    },
    /** The frame keeps a pyramid to test against: the main pass's chain tests the previous
     *  frame's, the post pass's this frame's. */
    sight() {
      writeBoth(sightOf(mainSight), sightOf(postSight))
      unwritten = false
    },
    clear(encoder: GPUCommandEncoder, post: boolean) {
      // A frame that keeps no pyramid writes its uniforms here, once, as the chains begin.
      if (unwritten) {
        writeBoth(NO_SIGHT, NO_SIGHT)
        unwritten = false
      }
      resources.clearArgs(encoder, post ? TESS_CHAIN_SHADOW_POST : TESS_CHAIN_SHADOW)
    },
  }
}

/**
 * THE TESSELLATION OF A FRAME'S DISPLACED SURFACES (`./`): the clusters whose surface names a
 * displacement are left to it by the cut (`VIS_TAG_TESSELLATED`) and listed by the bins, and each pass of
 * the cut turns their triangles into the patches its displaced micro-triangles are written from.
 * - `begin` (before the pass's binning): the pass's uniform written, its state cleared;
 * - `encodeLevels` (inside the binning's compute pass): the seeding, the six levels of splitting, and
 *   the dicing's arguments;
 * - `encodeDice` (inside a raster mode's compute pass): the dicing of the pass's visible patches into
 *   the visibility buffer, in the mode's rule.
 * `asked` is the capacity the settings name; a held instance is made again when it moves
 * (`../../visibility/raster/raster.ts`); `clipping` the project switch of the view's plane, which the splitting's
 * text follows as every program's does. Everything it holds is given back by `dispose`.
 */
export function createTessellation(
  device: GPUDevice,
  work: GPUBuffer,
  /** The raster's lists of clusters, read live: made again when the cut's room grows. */
  lists: () => GPUBuffer,
  asked: TessellationCapacity,
  clipping = false,
  rasters: GraphRasters = NO_RASTERS,
) {
  const resources = createTessellationResources(device, asked)
  const programs = createTessellationPrograms(device, clipping, rasters)
  const pyramids = standInPyramids(resources)
  const resumes = RASTER_PASSES.map(() => false)
  /** Each pass's sight, rewritten in place as it begins (`passSight`). */
  const sights = RASTER_PASSES.map((): TessellationSight => ({ ...NO_SIGHT }))
  const groups = createTessellationGroups(device, programs.layouts, {
    work,
    lists,
    resources,
    pyramids,
  })
  const write = uniformWriter(device, resources)
  const losses = createTessellationLosses(device, resources, (sample) =>
    growCapacity(device, resources, sample),
  )
  /** The frame's input, held from `begin` for the dicing of the same image. */
  let current: GpuRasterInput
  return {
    /** The capacity the settings named when it was made: a held instance is kept while they say it. */
    asked: { candidate: asked.candidate, visible: asked.visible, records: asked.records },
    begin(encoder: GPUCommandEncoder, input: GpuRasterInput, pass: RasterPass) {
      current = input
      if (pass === RASTER_PASS_MAIN) losses.begin(encoder)
      beginPass(encoder, input, pass, resources, pyramids[pass]!, sights[pass]!, resumes, write)
    },
    encodeLevels: (compute: GPUComputePassEncoder, pass: RasterPass) =>
      encodeLevels(
        compute,
        programs,
        groups,
        resources.dispatch,
        lists(),
        current,
        pass,
        resumes[pass]!,
      ),
    /** The dispatches `encodeLevels` makes for `pass`. */
    levelDispatches: (pass: RasterPass) =>
      TESSELLATION_DISPATCHES + (resumes[pass] ? RESUME_DISPATCHES : 0),
    encodeDice: (compute: GPUComputePassEncoder, pass: RasterPass, mode: number) =>
      encodeDice(compute, programs, groups, resources.dispatch, current, pass, mode),
    shadow: shadowSide(resources, write),
    /** The patches it lost (`losses.ts`). */
    losses,
    /** The bytes its resources and its losses' readback hold: what a retire of it whole gives back
     *  (`retireDisposable`). */
    get bytes() {
      return resources.bytes + losses.bytes
    },
    /** Destroys them at once: given back through `retireDisposable`. */
    dispose() {
      losses.dispose()
      resources.dispose()
    },
  }
}
export type Tessellation = ReturnType<typeof createTessellation>
