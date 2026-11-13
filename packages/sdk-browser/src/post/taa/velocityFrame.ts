import { velocityWpo } from './velocityWpo.ts'
import { sameMatrixBits } from '../../../../math/src/matrix/matrixElements.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { WebgpuGpuState } from '../../frame/backend/state/gpu.ts'
import { bounceLitImage } from '../../lighting/bounce/screen/cast.ts'
import { tessellationWanted } from '../../visibility/tessellation/wanted.ts'
import { motionWanted } from '../effects/stagePlan.ts'
import {
  cameraSeen,
  NEVER_SEEN,
  NO_CAMERA,
  previousCameraOf,
} from '../../frame/backend/state/previousCamera.ts'
import { dropTaaHistory } from './landing.ts'
import type { TaaFrameState } from './frameState.ts'
import type { VelocityInputs } from './inputs.ts'
import { askVelocityProgram, createVelocity } from './velocity.ts'
import { executionOf } from './waveOps.ts'
import { reducedResurrects } from './reducedReach.ts'
import { writeTaaView } from './view.ts'
import { wpoOf, type WpoSet } from '../../materials/graph/wpoProgram.ts'
import { clockMoves, clocksReadBy } from '../../materials/graph/clocks.ts'
import { graphClassOf } from '../../materials/graph/surfaceClasses.ts'
import { presentClassKeys, type PresentClasses } from '../../gpu/core/presentClasses.ts'

/**
 * THE VELOCITY STAGE OF THE IMAGE, once before the lighting: the motion of every render texel,
 * measured once and read by every pass that needs it — the indirect light, the temporal pass, the
 * motion blur. A view holds one stage (`velocityOf`) as soon as a pass reads it, and every image
 * asks whether one does (`readsVelocity`, `followVelocity`): the stage is then drawn
 * (`encodeVelocity`), once for all of them, the placements' motion read from the cut's poses now
 * and as the last drawn frame drew them (`../../geometry/dag/previousPoses.ts`).
 */

/** Whether a pass other than the temporal pass reads this image's vectors: the motion blur or the
 *  bounce's lit image (`bounceLitImage`: the screen probes, the temporal filter's vectors). */
const readsVelocity = (rt: WebgpuPagesRuntime) => motionWanted(rt) || bounceLitImage(rt)

/** The view's velocity stage, made at the first ask. */
export const velocityOf = (
  gpu: Pick<WebgpuGpuState, 'velocity'>,
  device: GPUDevice,
  wpo?: WpoSet,
) => (gpu.velocity ??= createVelocity(device, wpo))

/** Asks the stage's program, off the frame, once a pass reads the vectors — the temporal pass, once
 *  rigged, or another —: the frame is held on it, never compiling it. An image that draws displaced
 *  surfaces (`tessellationWanted`) asks the program that solves their flat points; any other asks
 *  none of it. */
export function askVelocity(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rt.gpu.temporal || readsVelocity(rt))
    askVelocityProgram(device, tessellationWanted(rt), velocityWpo(rt.vis.rasters))
}

/**
 * By each frame entry, and by prepare once the first image's programs landed
 * (`startProgramsAhead`): the temporal pass's steps that read translucency drawn smaller than the
 * image (`TaaAnalysis.startReduced`), started where the scene holds a transparent — one a class
 * move retired too, which the move back draws at the next image — and its layers are made smaller
 * than the image (`TranslucencyTargets.reduced`), as the settings execute them, of a history that
 * resurrects where its frames do (`reducedResurrects`), on the grid step its targets are made for,
 * the one the next image binds (`drawnWork`; a step asked later is started by its swap, `swapTo`),
 * the thin geometry's relaxation where its detection runs — its setting on, or an analysis view
 * (`workOf`), the render texels' step — never first by the image whose share falls below the whole.
 * None before the targets are made, their step not known until then: the first entry after their
 * making starts them, prepare's after its first targets. The first layers a session gains that join
 * targets drawn smaller wait for them (`prepareTaaReduced`). No frame waits for them here; one that
 * binds them still compiling waits.
 */
export function startTaaReach(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { temporal, translucency } = rt.gpu
  if (!temporal || !translucency?.reduced || !rt.blendState.blendGpu.length) return
  temporal.startReduced(executionOf(rt, device), reducedResurrects(temporal))
}

/**
 * The image's entry for the velocity stage: whether a pass reads this image's vectors — the
 * temporal pass `taa` where it runs, or another. Read, the stage is made where the view has none;
 * not read, the target it holds is given back.
 */
export function followVelocity(rt: WebgpuPagesRuntime, taa: boolean) {
  const { gpu } = rt,
    wanted = taa || readsVelocity(rt)
  const velocity =
    gpu.velocity ??
    (wanted && gpu.device ? velocityOf(gpu, gpu.device, velocityWpo(rt.vis.rasters)) : undefined)
  if (!velocity) return
  if (velocity.active && !wanted) velocity.release()
  velocity.active = wanted
  velocity.measured = false
}

/** Whether a deformation may have moved this image's vertices: a placement whose record moved (`DeformationFrame.moving`,
 *  what the hold's `deforming` reads), or any bank's track, whose roots the GPU moves. A deformed placement at rest is as
 *  still as any other. */
function deformationMoving({ vis }: WebgpuPagesRuntime) {
  const deformation = vis.deformation
  if (!vis.deformationCompute || !deformation) return false
  if (deformation.tracks.count > 0) return true
  return deformation.frame.moving.includes(1)
}

/** The clocks the offsets of the classes among `keys` read (`timeReadOf`), 0 for none: a class whose
 *  offset reads a clock moves its vertices with it; one whose colour alone reads it moves none. */
export const offsetClocksOf = (keys: readonly number[]) =>
  clocksReadBy(keys, (key) => {
    const program = graphClassOf(key)?.program
    return program && wpoOf(program)?.uses
  })

/** The offsets' clocks of each tally of drawn classes, made again only when its classes change. */
const offsetClocksHeld = new WeakMap<PresentClasses, { revision: number; clocks: number }>()

/** Whether an offset that reads a clock moved this image's vertices: one of the classes the last image
 *  drew (`drawnClasses`), its clock moving (`clockMoves`) — a placement at rest whose offsets sway with
 *  the clock is not still. A view with no such offset, or whose clocks stand, reads one tally. */
function offsetsMoving(rt: WebgpuPagesRuntime) {
  const drawn = rt.vis.drawnClasses,
    keys = presentClassKeys(drawn)
  let held = offsetClocksHeld.get(drawn)
  if (!held || held.revision !== drawn.revision) {
    held = { revision: drawn.revision, clocks: offsetClocksOf(keys) }
    offsetClocksHeld.set(drawn, held)
  }
  return clockMoves(rt, held.clocks)
}

/** @internal Whether the image shows what the last one did: its history kept, the scene, the
 *  resources, the placements, the deformations and the offsets that read a clock as they were, and
 *  the camera where it stood. A still image adds to the count the temporal pass's convergence is told
 *  by, and has no motion to blur; any motion starts it again. */
export const imageStill = (
  rt: WebgpuPagesRuntime,
  state: TaaFrameState,
  cam: EngineCamera,
  scan: boolean,
  moved: boolean,
) =>
  state.hasHistory &&
  !scan &&
  rt.run.gate.revisions.resources === state.resourcesSeen &&
  !moved &&
  !deformationMoving(rt) &&
  state.before.image !== NEVER_SEEN &&
  sameMatrixBits(state.before.viewProjection, cam.viewProjection) &&
  !offsetsMoving(rt)

/** Keeps this image, drawn on the `render` grid, as the one the next is measured against: the
 *  scene and resources it saw, the camera's view and eye, the grid. The last pass that reads the
 *  last image's view does it (`encodeVelocity`, `encodeTaaPass`). */
export function keepImage(
  rt: WebgpuPagesRuntime,
  state: TaaFrameState,
  cam: EngineCamera,
  render: readonly number[],
) {
  state.sceneSeen = rt.run.gate.revisions.scene
  state.seen = rt.run.frame
  state.previousRender[0] = render[0]
  state.previousRender[1] = render[1]
  state.resourcesSeen = rt.run.gate.revisions.resources
  state.hasHistory = true
}

/**
 * Writes into `inputs` what the velocity passes read of the frame — its depth, identifiers and page
 * records, the placements' poses now and as the last drawn frame drew them, the pools and the normal atlas a deformed or displaced pixel's
 * triangle is read from; false, with nothing written, while the frame lacks any of them.
 */
export function readVelocityInputs(rt: WebgpuPagesRuntime, inputs: VelocityInputs): boolean {
  const { gpu, vis } = rt,
    pool = gpu.cache?.buffer,
    selection = rt.run.gpuSelection
  if (!gpu.depthView || !vis.visView || !vis.pageTable || !selection) return false
  if (!pool || !vis.concatPos || !vis.concatUv || !vis.concatNrm) return false
  inputs.depth = gpu.depthView
  inputs.ids = vis.visView
  inputs.pages = vis.pageTable
  inputs.worlds = selection.worlds
  inputs.previous = selection.previous
  inputs.pool = pool
  inputs.positions = vis.concatPos
  inputs.uvs = vis.concatUv
  inputs.normals = vis.concatNrm
  // The records that hold the values of the offsets the stage places a pixel's triangle by, and the
  // frame they are evaluated at.
  const material = vis.materialTable.view
  if (!material || !gpu.device) return false
  inputs.material = material
  inputs.frame = vis.graphFrame.bufferOn(gpu.device)
  // The colour atlas an offset reads a texture from.
  if (!vis.textures || !vis.mapsSampler) return false
  inputs.textures = vis.textures
  inputs.sampler = vis.mapsSampler
  return true
}

/** What the stage reads of the frame, rewritten by each image: an image allocates none. */
const inputs = {} as VelocityInputs

/**
 * Draws the velocity stage of this image, before the lighting, in the image's encoder: the
 * placements' motion decided and written, the uniform, then the vectors of every render texel
 * (`velocity.vectors`). Nothing where no pass reads them (`followVelocity`) or the frame lacks what
 * the stage reads. Where the temporal pass does not run, the image is kept here as the one the next
 * is measured against; where it runs, it keeps it after its own use of the last image's view.
 */
export function encodeVelocity(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu, vis } = rt,
    velocity = gpu.velocity
  if (!velocity?.active || !readVelocityInputs(rt, inputs)) return
  const state = velocity.frame
  // The history's camera: the view's, kept once, where the history's image is the one before. A history that skipped an image
  // holds a camera no one kept, and starts again, as after a cut.
  state.before = cameraSeen(previousCameraOf(rt), state.seen) ?? NO_CAMERA
  if (state.hasHistory && state.before.image === NEVER_SEEN) dropTaaHistory(state)
  velocity.ensure(...gpu.allocatedSize)
  const scan = state.sceneSeen !== rt.run.gate.revisions.scene
  // The placements' motion is measured from the scene's kept poses (`../../geometry/dag/previousPoses.ts`),
  // the last drawn frame's, whichever view drew it: a view drawn less often keeps its history.
  const moved = rt.run.gpuSelection!.posesMoving
  state.tessellated = tessellationWanted(rt)
  const grids = [gpu.targetSize, gpu.displaySize, velocity.size] as const
  writeTaaView(
    device,
    velocity.uniform,
    state,
    cam,
    ...grids,
    moved,
    false,
    !!vis.deformationCompute || vis.rasters.offsets.length > 0,
  )
  // Its program, flat or displaced as `tessellationWanted` says, was asked at the frame's entry (`askVelocity`).
  velocity.encode(encoder, inputs, gpu.targetSize, state.tessellated)
  rt.run.gpuDrawCalls++
  velocity.scan = scan
  velocity.moved = moved
  velocity.still = imageStill(rt, state, cam, scan, moved)
  velocity.measured = true
  if (!gpu.temporal?.frame.active) keepImage(rt, state, cam, gpu.targetSize)
}

/** Whether the last image drawn carried motion its blur showed: a quiet view is drawn once more,
 *  its motion nil, or it would stay blurred. */
export const velocitySettling = (rt: WebgpuPagesRuntime) => {
  const velocity = rt.gpu.velocity
  return !!velocity?.active && !velocity.still
}
