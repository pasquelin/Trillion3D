/**
 * THE CASTERS THE SHADOW RASTER DRAWS, as the engine's decode makes them drawable: the candidates
 * kernel (`../../../modules/shadows/pagedShadow/render/renderCandidatesWgsl.ts`) lists the clusters the main view's cut would draw
 * there, whatever the frustum and the pyramid say — a shadow is of the world, not of the view —, in the
 * layout of the cut's list of visible clusters (`../../../geometry/dag/visible/layout.ts`: a page, a
 * placement, a tag); the decode of the visible clusters (`../../../visibility/decode/`) makes each its
 * `PageInfo` from its cluster's record, its placement's record and world, and the raster reads them
 * as the visibility raster does. A cluster is decoded once per frame, here or there: the list and the
 * decoded clusters are the casters' own, sized for the clusters that may cast
 * (`shadowCasterCount`). Each view picks its own level of detail, so a cluster that moves is
 * deformed after the decode that lists it (`encodeDeformedCasters`): the camera's passes deform
 * only the clusters they draw, and a coarser one only a shadow view keeps would cast nothing, or
 * the pose of the last image that drew it.
 */
import { grownLength } from '../../../../../math/src/sequence/resized.ts'
import { clampLowWins } from '../../../../../math/src/scalar/reals.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { RASTER_PASS_MAIN, type RasterPass } from '../../../visibility/raster/contract.ts'
import { createGpuDecode, type DecodeInputs } from '../../../visibility/decode/decode.ts'
import { DECODE_ARGS_BYTES } from '../../../visibility/decode/contract.ts'
import { visibleBytes } from '../../../geometry/dag/visible/layout.ts'
import { workBytes } from './rowBuffers.ts'
import { PAGE_INFO_STRIDE } from '../../../visibility/types.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

/** The decode of the casters on `device`, compiled once and kept for every session of it: its groups
 *  follow the buffers they name, which only the casters use. */
export const casterDecode = oncePerDevice(createGpuDecode)

/** The casters' buffers, held for `cap` candidates at most. */
export interface CasterFeed {
  device: GPUDevice
  cap: number
  /** The candidates kernel's list, in the layout of the cut's (`VISIBLE_HEADER_WORDS` words, then a
   *  page, a placement and a tag a cluster). */
  list: GPUBuffer
  /** Their decoded clusters, at their index in the list (`PAGE_INFO`). */
  pages: GPUBuffer
  /** The decode's work buffer: its ranges, and the casters that move with the deformation's
   *  dispatch over them, which reads its arguments there. */
  work: GPUBuffer
  args: GPUBuffer
  /** The buffers the decode names, rewritten before each encode. */
  inputs: DecodeInputs
}

/** The least candidates the casters hold room for. */
const FLOOR = 256

function createCasterFeed(device: GPUDevice, cap: number): CasterFeed {
  const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  const make = (label: string, size: number, usage = storage) =>
    device.createBuffer({ label: `Trillion3D shadow casters ${label}`, size, usage })
  return {
    device,
    cap,
    list: make('list', visibleBytes(cap)),
    pages: make('decoded clusters', cap * PAGE_INFO_STRIDE),
    work: make('decode work', workBytes(cap), storage | GPUBufferUsage.INDIRECT),
    args: make('decode arguments', DECODE_ARGS_BYTES, storage | GPUBufferUsage.INDIRECT),
    inputs: {} as DecodeInputs,
  }
}

/** The roots' worlds the casters' decode named, replaced (`../../../placement/roots/rootWorlds.ts`,
 *  `letReadersGo`): let go by the inputs and by the decode's groups, named again by the next frame
 *  that casts (`bindCasterInputs`). A frame that casts none binds nothing: kept, they reached the
 *  old table, destroyed after the frame's submit, for as long as no light cast. */
export function letCasterWorldsGo(feed: CasterFeed) {
  if (!feed.inputs.rootWorlds) return
  ;(feed.inputs as Partial<DecodeInputs>).rootWorlds = undefined
  casterDecode(feed.device).forget()
}

/**
 * The casters held for `need` candidates at least: made at the first frame that casts, and again,
 * larger by the engine's one growth, when the clusters that may cast outgrow them, never past
 * `limit`, the most a frame holds room for (`pagedShadowCasterLimit`: one binding of the device, the
 * cut's cap), which `need` never passes — what they held is rewritten every frame, nothing is copied. The ones replaced are retired, their bytes given back
 * to the budget at once (`GpuDeviceLedger.retiring`): the image encoded may still bind them, so
 * they go after its submit — at once where their device was replaced. A device that refuses the
 * allocation throws, as any shadow allocation does (`constructGpuResources`, `pagedShadowGrant.ts`).
 */
export function ensureCasterFeed(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  need: number,
  limit = Infinity,
) {
  const { lights } = rt
  const held = lights.casters
  if (held && held.device === device && held.cap >= need) return held
  const same = held?.device === device
  const cap = clampLowWins(
    grownLength(same && held ? held.cap : 0, Math.max(FLOOR, need)),
    need,
    limit,
  )
  if (held)
    for (const buffer of [held.list, held.pages, held.work, held.args])
      retire(held.device, buffer, !same)
  return (lights.casters = createCasterFeed(device, cap))
}

/**
 * Names to the decode the buffers it reads and writes this frame: the casters' list and decoded
 * clusters, and the cut's cluster records, the roots' worlds in doubles and the placements' records
 * and results. False while one is missing (no cut yet, no placement table): there is nothing to
 * decode them with.
 */
export function bindCasterInputs(rt: WebgpuPagesRuntime, feed: CasterFeed) {
  const cut = rt.run.gpuSelection,
    placements = rt.vis.placementGpu,
    worlds = rt.rootWorlds?.worlds
  if (!cut || !placements || !worlds) return false
  const { inputs } = feed
  inputs.visible = feed.list
  inputs.info = cut.info
  inputs.rootWorlds = worlds
  inputs.placements = placements.buffer
  inputs.outputs = placements.outputs
  inputs.fades = placements.fades
  inputs.pages = feed.pages
  inputs.work = feed.work
  inputs.args = feed.args
  return true
}

/** The decode of the casters in `compute`: the list the candidates closed (`pagedShadowRenderCandidatesDone`)
 *  read as the camera's main pass is, its clusters decoded to `feed.pages`; with `RASTER_PASS_POST`,
 *  the casters behind the list's split (`pagedShadowRenderCandidatesPostDone`), which the descent's post
 *  pass found, as the camera's post pass reads its own. Then, where the session deforms, the
 *  casters it listed because their vertices move deformed to this image's pose, in the same pass,
 *  before anything reads their vertices. */
export function encodeCasterDecode(
  rt: WebgpuPagesRuntime,
  compute: GPUComputePassEncoder,
  feed: CasterFeed,
  pass: RasterPass = RASTER_PASS_MAIN,
) {
  casterDecode(feed.device).encode(compute, pass, feed.inputs)
  rt.vis.deformationCode?.encodeDeformedCasters(rt, compute, feed)
}
