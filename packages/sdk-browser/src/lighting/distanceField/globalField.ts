import { numClipmaps } from '../../../../sdk-core/src/lighting/worldField.ts'
import type { WorldFieldSettings } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import { createGlobalGroups, type GlobalGroups } from './globalGroups.ts'
import type { GlobalPipelines } from './globalPipelines.ts'
import { createGlobalResources, resourceShape, type GlobalResources } from './globalResources.ts'
import { encodeGlobalUpdate } from './globalUpdate.ts'
import { GDF_VIEW } from './globalReadWgsl.ts'
import { holdPlacements, holdRefined, holdStanding, type HeldBox } from './heldBox.ts'
import type { MeshFieldState } from './meshFieldScene.ts'
import { CACHE_FULL } from './objectTracker.ts'
import type { Vec3 } from './regionBounds.ts'
import type { LandingGate } from '../deferred/compileLedger.ts'
import {
  createRegionState,
  endFrame,
  planRegions,
  type RegionPlan,
  type RegionState,
} from './updateRegions.ts'
import {
  globalReadGroupEntries,
  writeGdfView,
  type AtlasLayout,
  type ReadResources,
} from './view.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/**
 * THE WORLD FIELD OF A VIEW, from the meshes' fields in the scene: its resources, made when
 * the settings give them a new shape, its plan of the clipmaps from frame to frame
 * (`updateRegions.ts`), the update encoded each frame (`globalUpdate.ts`), and the view block the
 * programs that read it are given (`view.ts`). The field is kept only while the setting is on and the
 * scene holds a placement with a mesh field; otherwise its resources are freed and the view
 * block answers as a scene with no distance field does. The resources a program binds change when
 * the field's shape does: `generation` says so.
 */

/** What a frame is updated for. */
export interface GlobalFieldFrame {
  /** The camera, centimetres. */
  readonly origin: Vec3
  /** Its world matrix, metres. */
  readonly view: ArrayLike<number>
  /** Whether the image is a barrier's (`MeshFieldFrame.barrier`). */
  readonly barrier?: boolean
  readonly frame: number
  /** Seconds since the frame before. */
  readonly delta: number
  /** The sky light's occlusion distance for the global field, centimetres. */
  readonly occlusionDistance: number
  /** Whether rays are marched through the field this frame: its pages keep a coverage atlas, flagged where only
   *  two-sided meshes reach them (`coverageWgsl.ts`). */
  readonly traced: boolean
  /** Whether a pass reads the field's object grid this frame (`objectGridWgsl.ts`): its pages keep one. */
  readonly grid: boolean
  /** The session's frame gate: the fields' programs, swapped in, tell it as they land (`ComputeStages.swapped`). */
  readonly gate: LandingGate
}

/** The atlas of a view that holds no clipmap, which nothing reads. */
const NO_ATLAS: AtlasLayout = { textured: false, coverageBase: 0 }

/** What the global field keeps from frame to frame. */
interface FieldState {
  readonly device: GPUDevice
  readonly pipelines: GlobalPipelines
  readonly viewBuffer: GPUBuffer
  readonly viewWords: Float32Array<ArrayBuffer>
  region: RegionState
  token: object
  res: GlobalResources | undefined
  groups: GlobalGroups | undefined
  generation: number
  forcedOnceBefore: boolean
  /** The box of what the field holds, for the marches to end past it. */
  readonly held: HeldBox
}

/** Frees the resources and forgets the field: the next time it is wanted it is composited whole. */
function release(state: FieldState) {
  const { res } = state
  if (!res) return
  retireDisposable(state.device, res)
  state.res = state.groups = undefined
  state.region = createRegionState()
  state.token = {}
  state.generation++
}

/** The resources of the settings' shape and the groups over them; whether the resources are new. */
function ensure(
  state: FieldState,
  settings: WorldFieldSettings,
  mesh: MeshFieldState,
  traced: boolean,
  grid: boolean,
) {
  const { device } = state
  let fresh = false
  if (!state.res || state.res.shape !== resourceShape(settings, traced, grid)) {
    const old = state.res
    retireDisposable(device, old)
    state.res = createGlobalResources(device, settings, traced, grid)
    fresh = true
    state.generation++
  }
  const res = state.res
  const stride = res.objectStride
  res.ensureObjects(mesh.objects)
  if (fresh || stride !== res.objectStride || !state.groups)
    state.groups = createGlobalGroups(device, state.pipelines, res)
  return fresh
}

/** The plan of the clipmaps for `frame`. */
function planFrame(
  state: FieldState,
  mesh: MeshFieldState,
  frame: GlobalFieldFrame,
  settings: WorldFieldSettings,
  clipmaps: number,
  reallocated: boolean,
) {
  const { region } = state
  if (settings.worldFieldForceUpdateOnce && !state.forcedOnceBefore) region.forcedOnce = true
  state.forcedOnceBefore = settings.worldFieldForceUpdateOnce
  return planRegions(region, {
    settings,
    clipmaps,
    origin: frame.origin,
    view: frame.view,
    barrier: frame.barrier,
    frame: frame.frame,
    delta: frame.delta,
    modified: mesh.modified,
    refined: holdRefined(state.held, mesh.refined),
    token: state.token,
    reallocated,
  })
}

/** Encodes the update `plan` plans on `encoder`. */
function encodeFrame(
  state: FieldState,
  encoder: GPUCommandEncoder,
  mesh: MeshFieldState,
  frame: GlobalFieldFrame,
  settings: WorldFieldSettings,
  plan: RegionPlan,
) {
  return encodeGlobalUpdate(encoder, {
    device: state.device,
    res: state.res!,
    pipelines: state.pipelines,
    groups: state.groups!,
    scene: mesh.group,
    settings,
    plan,
    origin: frame.origin,
    objects: mesh.objects,
    traced: frame.traced,
    grid: frame.grid,
  })
}

/** How many clipmaps of its caches `plan` composites whole (`ClipmapPlan.reason`): its first composite,
 *  its resources made anew, its settings or extent changed, too many regions. Walked by index: no
 *  iterator, no closure. */
function wholeCount({ caches }: RegionPlan) {
  let whole = 0
  for (let cache = 0; cache < caches.length; cache++)
    for (let at = 0; at < caches[cache].length; at++) if (caches[cache][at].reason) whole++
  return whole
}

/** Updates the field for `frame` on `encoder`: planned, encoded and its view block written. Returns
 *  whether a clipmap was composited whole (`wholeCount`): a fill, which the image's cut ends its
 *  part after (`../../frame/render/imageCut.ts`). */
function updateField(
  state: FieldState,
  encoder: GPUCommandEncoder,
  mesh: MeshFieldState,
  frame: GlobalFieldFrame,
  settings: WorldFieldSettings,
) {
  const { device, pipelines, viewWords, viewBuffer } = state
  const clipmaps = numClipmaps(settings)
  holdPlacements(state.held, mesh)
  if (!settings.worldField || mesh.objects === 0 || clipmaps === 0) {
    // No field to composite the refined copies again in: a view at rest waits for none.
    holdRefined(state.held, mesh.refined)?.(() => undefined)
    release(state)
    writeGdfView(viewWords, 0, settings, [], frame.origin, 0, NO_ATLAS)
    device.queue.writeBuffer(viewBuffer, 0, viewWords)
    return false
  }
  if (frame.grid) pipelines.wantObjectGrid()
  // The regions this frame named are taken whatever happens: a field composited before has them all composited at its next update.
  if (!pipelines.swapped(frame.gate)) {
    if (state.res && mesh.modified.some((boxes) => boxes.length)) state.region.forcedOnce = true
    return false
  }
  const reallocated = ensure(state, settings, mesh, frame.traced, frame.grid)
  const plan = planFrame(state, mesh, frame, settings, clipmaps, reallocated)
  const encoded = encodeFrame(state, encoder, mesh, frame, settings, plan)
  endFrame(state.region, frame.frame, encoded)
  const whole = encoded ? wholeCount(plan) : 0
  if (whole && whole === plan.caches[0].length + plan.caches[1].length)
    holdStanding(state.held, mesh)
  writeGdfView(
    viewWords,
    0,
    settings,
    plan.caches[CACHE_FULL],
    frame.origin,
    frame.occlusionDistance,
    state.res!,
    state.held.box,
  )
  device.queue.writeBuffer(viewBuffer, 0, viewWords)
  return whole > 0
}

/** The uniform buffer of the view block. */
const createViewBuffer = (device: GPUDevice) =>
  uniformBuffer(device, 'Trillion3D world field view', GDF_VIEW.words * 4)

/** The global field over `pipelines`, its view block written each frame. */
export function createGlobalField(device: GPUDevice, pipelines: GlobalPipelines) {
  const viewBuffer = createViewBuffer(device)
  const state: FieldState = {
    device,
    pipelines,
    viewBuffer,
    viewWords: new Float32Array(GDF_VIEW.words),
    region: createRegionState(),
    token: {},
    res: undefined,
    groups: undefined,
    generation: 0,
    forcedOnceBefore: false,
    held: { box: undefined, grew: false },
  }

  return {
    viewBuffer,
    /** Changes whenever the resources the programs bind were made again. */
    get generation() {
      return state.generation
    },
    /** Whether copies of a mesh that took a mip still wait to be composited again. */
    get refining() {
      return state.region.refining
    },
    get resources() {
      return state.res
    },
    /** The camera's offset by its velocity, centimetres, as the last update moved it: none outside the fast camera mode. */
    get cameraOffset() {
      return state.region.cameraOffset
    },
    /**
     * Updates the field for the frame `frame` on `encoder`: planned, encoded and its view block
     * written. `mesh` is the meshes' scene as the frame left it. Nothing is encoded while the field
     * is off or its pipelines are compiling. Returns whether a clipmap was composited whole.
     */
    update(
      encoder: GPUCommandEncoder,
      mesh: MeshFieldState,
      frame: GlobalFieldFrame,
      settings: WorldFieldSettings,
    ) {
      return updateField(state, encoder, mesh, frame, settings)
    },
    /** The bind group entries of the reads from `first`, over the resources now, none while off. */
    readEntries: (first: number, none: ReadResources) =>
      globalReadGroupEntries(first, { buffer: viewBuffer }, state.res ?? none),
    /** The field composited whole at its next update, its pages taken from a list made anew: the places the updates before gave them are
     *  forgotten (`restartLight`). */
    restart: () => release(state),
    dispose() {
      release(state)
      viewBuffer.destroy()
    },
  }
}
