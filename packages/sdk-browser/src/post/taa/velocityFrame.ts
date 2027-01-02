import { velocityWpo } from './velocityWpo.ts'
import { stampFor } from '../../gpu/core/stampOnSubmit.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { WebgpuGpuState } from '../../frame/backend/state/gpu.ts'
import { bounceLitImage } from '../../lighting/bounce/screen/cast.ts'
import { tessellationDrawable, tessellationWanted } from '../../visibility/tessellation/wanted.ts'
import { firstImageShown, programSwapped } from '../../lighting/deferred/compileLedger.ts'
import { motionWanted } from '../../modules/effects/engine.ts'
import { waterTileVelocityWanted } from '../../modules/water/engine.ts'
import { slotsMoveBySelf } from '../../frame/slots/run.ts'
import {
  cameraSeen,
  NEVER_SEEN,
  NO_CAMERA,
  previousCameraOf,
} from '../../frame/backend/state/previousCamera.ts'
import { cameraStood, dropTaaHistory, followViewCut, standCamera } from './landing.ts'
import type { TaaFrameState } from './frameState.ts'
import type { VelocityInputs } from './inputs.ts'
import {
  askGrassVelocityProgram,
  askHairVelocityProgram,
  askVelocityProgram,
  createVelocity,
  velocityProgram,
} from './velocity.ts'
import { executionOf } from './waveOps.ts'
import { reducedResurrects } from './reducedReach.ts'
import { writeTaaView } from './view.ts'
import type { WpoSet } from '../../materials/graph/wpoProgram.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { offsetsMoving } from '../../materials/graph/offsetClocks.ts'

/**
 * THE VELOCITY STAGE OF THE IMAGE, once before the lighting: the motion of every render texel,
 * measured once and read by every pass that needs it — the indirect light, the temporal pass, the
 * motion blur. A view holds one stage (`velocityOf`) as soon as a pass reads it, and every image
 * asks whether one does (`readsVelocity`, `followVelocity`): the stage is then drawn
 * (`encodeVelocity`), once for all of them, the placements' motion read from the cut's poses now
 * and as the last drawn frame drew them (`../../geometry/dag/previousPoses.ts`).
 */

/** Whether a pass other than the temporal pass reads this image's vectors: the motion blur or the
 *  bounce's lit image (`bounceLitImage`: the view probes, the temporal filter's vectors). */
const readsVelocity = (rt: WebgpuPagesRuntime) => motionWanted(rt) || bounceLitImage(rt)

/** The view's velocity stage, made at the first ask. */
export const velocityOf = (
  gpu: Pick<WebgpuGpuState, 'velocity'>,
  device: GPUDevice,
  wpo?: WpoSet,
) => (gpu.velocity ??= createVelocity(device, wpo))

/** Whether the image draws the stage: a pass reads the vectors — the temporal pass, once rigged,
 *  or another. */
const drawsVelocity = (rt: WebgpuPagesRuntime) => !!rt.gpu.temporal || readsVelocity(rt)

/** Asks the stage's programs, off the frame, once the image draws the stage (`drawsVelocity`), for
 *  the session's first image, which waits for them. An image that draws displaced surfaces
 *  (`tessellationWanted`) asks the program that solves their flat points; any other the flat one.
 *  After the first image, a stage that starts drawing — a pass that reads the vectors turned on —,
 *  or that starts drawing displaced surfaces, swaps its program and the thin water's patch in, no
 *  frame held, and draws with what landed until they land, a stage none landed for measuring no
 *  vector (`velocityPass`). Where the image may tessellate but draws flat while its displaced
 *  programs are swapped in (`tessellationDrawable`), the flat one and the water's patch are swapped
 *  in alike, the first image's or a later one's: the tessellation's word waits for none of the
 *  stage's programs (`followTessellationReady`), and the water's texels are patched either way. */
export function askVelocity(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!drawsVelocity(rt)) return
  const wpo = velocityWpo(rt.vis.rasters.offsets),
    displaced = tessellationWanted(rt)
  if (!firstImageShown(device) && (displaced || !tessellationDrawable(rt))) {
    askVelocityProgram(device, displaced, wpo)
    return
  }
  const programs = velocityProgram(device, wpo)
  programSwapped(device, displaced ? programs.displaced : programs.flat, rt.run.gate)
  programSwapped(device, programs.water, rt.run.gate)
}

/** Starts the thin water's patch over its tiles, no frame held, once the session showed its first image, where an image may dispatch it
 *  (`waterTileVelocityWanted`): the patch over the view, which the stage's own programs come with (`askVelocity`), writes the same vectors
 *  until it lands: its landing is told to no one, a view held still stays held. Called by the water's code at each frame's entry (`PassSlotCode.ask`). */
export function askWaterVelocity(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!firstImageShown(device) || !drawsVelocity(rt) || !waterTileVelocityWanted(rt)) return
  velocityProgram(device, velocityWpo(rt.vis.rasters.offsets)).waterTiles().start()
}

/** Asks the hair strands' patch of the stage's program (`askHairVelocityProgram`) where the
 *  stage's own is asked (`askVelocity`), off the frame: called by the strands' code at each frame's
 *  entry where the image may draw strands (`PassSlotCode.ask`, `modules/hair/hairCode.ts`), so a
 *  page that draws none compiles none of it, and one that draws them has it made for the image that
 *  patches them. */
export function askStrandsVelocity(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (drawsVelocity(rt)) askHairVelocityProgram(device, velocityWpo(rt.vis.rasters.offsets))
}

/** Asks the grass's patch of the stage's program (`askGrassVelocityProgram`) where the stage's own
 *  is asked (`askVelocity`), off the frame: called by the blades' code at each frame's entry where
 *  the image may draw blades (`PassSlotCode.ask`, `modules/terrain/grass/blades/bladesCode.ts`). */
export function askGrassVelocity(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (drawsVelocity(rt)) askGrassVelocityProgram(device, velocityWpo(rt.vis.rasters.offsets))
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
 * not read, the target it holds is given back. The grass's vectors an image drew and no measure
 * followed are forgotten (`Velocity.drawGrass`).
 */
export function followVelocity(rt: WebgpuPagesRuntime, taa: boolean) {
  const { gpu } = rt,
    wanted = taa || readsVelocity(rt)
  const velocity =
    gpu.velocity ??
    (wanted && gpu.device
      ? velocityOf(gpu, gpu.device, velocityWpo(rt.vis.rasters.offsets))
      : undefined)
  if (!velocity) return
  if (velocity.active && !wanted) velocity.release()
  velocity.active = wanted
  velocity.measured = false
  // No vector of the grass's drawn yet this image (`Velocity.drawGrass`).
  velocity.drawGrass(undefined)
}

/** Whether a deformation may have moved this image's vertices: a placement whose record moved (`DeformationFrame.moving`,
 *  what the hold's `deforming` reads), or a banked root that draws another pose (`BankTracks.poses`) than at
 *  the last image of this view (`tracksSeen`): another view drawn at the same step does not make it still. A deformed placement at rest, or a track that stands, is as still as any other. */
function deformationMoving({ vis, gpu }: WebgpuPagesRuntime) {
  const deformation = vis.deformation
  if (!vis.deformationCompute || !deformation) return false
  if (deformation.tracks.poses !== (gpu.velocity?.frame.tracksSeen ?? 0)) return true
  return deformation.frame.moving.includes(1)
}

/** @internal Whether something in the image moves by itself: a placement moved (`moved`), a
 *  deformation or an offset that reads a clock (`offsetsMoving`), what a pass slot's row drew that
 *  moved since the last image (`slotsMoveBySelf`: the grass's blades while the wind blows or a push
 *  relaxes). Where nothing does, every point of the image moves by the camera alone. */
export const imageMovers = (rt: WebgpuPagesRuntime, moved: boolean) =>
  moved || deformationMoving(rt) || offsetsMoving(rt) || slotsMoveBySelf(rt)

/** @internal Whether a see-through surface moves by itself this image: a transparent item whose
 *  world this image's walk of the poses found moved, or whose records were written whole
 *  (`WebgpuBlendState.posesMovedAt`), or, where an item is deformed or offset (`unposed`), a
 *  deformation or an offset that reads a clock moving. Where none does, the transparents' front
 *  surface moves by the camera alone, whatever else in the image moves by itself (`imageMovers`): a
 *  car driving below a glass tower leaves the tower's panes standing. */
export const layerMovers = (rt: WebgpuPagesRuntime) =>
  rt.blendState.posesMovedAt === rt.run.frame ||
  (rt.blendState.unposed && (deformationMoving(rt) || offsetsMoving(rt)))

/** @internal Whether the image shows what the last one did: its history kept, the scene, the
 *  resources, the placements, the deformations and the offsets that read a clock as they were
 *  (`imageMovers`), and the camera where it stood (`cameraStood`). A still image adds to the count
 *  the temporal pass's convergence is told by, and has no motion to blur; any motion starts it
 *  again. */
export const imageStill = (
  rt: WebgpuPagesRuntime,
  state: TaaFrameState,
  cam: EngineCamera,
  scan: boolean,
  moved: boolean,
) =>
  !scan &&
  rt.run.gate.revisions.resources === state.resourcesSeen &&
  cameraStood(state, cam) &&
  !imageMovers(rt, moved)

/** Keeps this image, drawn on the `render` grid, as the one the next is measured against: the
 *  scene and resources it saw, the camera's view and eye, the grid — once `encoder`, which drew it,
 *  is submitted (`stampFor`): an image asked and not drawn leaves the image before's, which its retry
 *  is measured against. The last pass that reads the last image's view does it (`encodeVelocity`,
 *  `encodeTaaPass`). Returns the stamp, which the pass adds its own counts to. */
export function keepImage(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  state: TaaFrameState,
  render: readonly number[],
) {
  const next = stampFor(encoder, state)
  next.set('sceneSeen', rt.run.gate.revisions.scene)
  next.set('seen', rt.run.images)
  const previous = next.list('previousRender', 2)
  previous[0] = render[0]!
  previous[1] = render[1]!
  next.set('resourcesSeen', rt.run.gate.revisions.resources)
  next.set('tracksSeen', rt.vis.deformation?.tracks.poses ?? 0)
  next.set('hasHistory', true)
  return next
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
const inputs = frameRecord({} as VelocityInputs)

/**
 * Draws the velocity stage of this image, before the lighting, in the image's encoder: the
 * placements' motion decided and written, the uniform, then the vectors of every render texel
 * (`velocity.vectors`). Nothing where no pass reads them (`followVelocity`) or the frame lacks what
 * the stage reads; no vector, the image judged and kept all the same, where no program of the stage
 * landed yet (`Velocity.encode`, `measured` false). Where the temporal pass does not run, the image
 * is kept here as the one the next is measured against; where it runs, it keeps it after its own use
 * of the last image's view.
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
  // A cut of the view the temporal pass's entry did not see — the pass off —: no vector measured from the view before.
  followViewCut(state, rt.run.gate.temporalRevision)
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
  // Its program, flat or displaced as `tessellationWanted` says, was asked at the frame's entry (`askVelocity`), or swapped in: the
  // stage draws with the one it drew with until it lands, and where none landed yet no vector is measured — the passes that read
  // them draw this image without them, as an image no pass asked them of. The image is judged and kept all the same: the next is
  // measured against it, so a still view stays still once the program lands.
  const encoded = velocity.encode(encoder, inputs, gpu.targetSize, state.tessellated)
  if (encoded) rt.run.gpuDrawCalls++
  velocity.scan = scan
  velocity.moved = moved
  // A scene that changed may have placed anew what it holds: something may move by itself.
  velocity.movers = scan || imageMovers(rt, moved)
  velocity.layerMovers = velocity.movers && (scan || layerMovers(rt))
  velocity.still = imageStill(rt, state, cam, scan, moved)
  // The images the camera stood, whatever else moves: what a still pixel's history reach grows by.
  standCamera(state, cam, encoder)
  velocity.measured = encoded
  if (!gpu.temporal?.frame.active) keepImage(rt, encoder, state, gpu.targetSize)
}

/** Whether the last image drawn carried motion its blur showed: a quiet view is drawn once more,
 *  its motion nil, or it would stay blurred. */
export const velocitySettling = (rt: WebgpuPagesRuntime) => {
  const velocity = rt.gpu.velocity
  return !!velocity?.active && !velocity.still
}
