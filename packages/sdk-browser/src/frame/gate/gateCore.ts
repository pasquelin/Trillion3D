import { IMAGE_CAUSES } from './imageCauses.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { ViewHold } from '../view/viewRevision.ts'
import { createEngineCamera } from '../../camera/engineCamera.ts'
import type { HostWorldPlacements } from '../../scene/host/world/placements.ts'
import type { MovedNodes } from '../../scene/host/world/nodeMarks.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { stampCause, type WhyRecord } from '../../diagnostic/why/record.ts'
import {
  breakView,
  cutView,
  enterFrame,
  gateState,
  held,
  useViewHold,
  viewChanged,
  type GateState,
} from './gateState.ts'
import {
  engineWriting,
  movedInPlace,
  noteWorldsUpdated,
  readScene,
  sceneChanged,
  updateWorlds,
  type FrameGateSources,
} from './gateScene.ts'

export type FrameGateCore = ReturnType<typeof createFrameGateCore>

/** The gate's steps over the scene and the source graph the host writes (`gateScene.ts`). */
function sceneSteps(core: GateState) {
  return {
    sceneChanged: (cause: number) => sceneChanged(core, cause),
    /** The scene moved and its shape did not: a pose the engine wrote, a light, the environment,
     *  the lighting view or a material of its own store (`movedInPlace`). */
    movedInPlace: (cause: number) => movedInPlace(core, cause),
    readScene: (source: Object3D, drawn: FrameGateSources) => readScene(core, source, drawn),
    updateWorlds: (worlds: HostWorldPlacements, moved?: (nodes: MovedNodes) => void) =>
      updateWorlds(core, worlds, moved),
    /** The nodes the host wrote, its poses or its matrices, which no world pass read yet: an
     *  engine move takes them with its own, its pass refreshing them (`movedBatch.ts`). */
    takeHostMoves: () => core.sceneWatch.takeWritten(),
    /** The engine posed `node` itself: the scene watch takes its pose as the engine's, never as a
     *  host write read back. */
    adoptPose: (node: Object3D) => core.sceneWatch.adopt(node),
    noteWorldsUpdated: () => noteWorldsUpdated(core),
    /** The engine moved poses in place: `movedInPlace` and `noteWorldsUpdated`, `engineWriting`
     *  first so an unread host pose write stays owed. */
    engineMovedInPlace(cause: number) {
      engineWriting(core)
      movedInPlace(core, cause)
      noteWorldsUpdated(core)
    },
    /** Lets go of the source graph: its writes no longer reach this gate. */
    release: () => core.sceneWatch.release(),
  }
}

/**
 * The engine's frame gate: the three revisions, the view origin, the reread of the graph
 * the host may write, and the held-frame witness. `holdValues` is how many values a frame signature
 * of this engine carries. Its moves alone write the revisions, each naming its cause (`CAUSE`,
 * `../../diagnostic/why/names.ts`), stamped on the world's record `why` while a reader is open.
 */
export function createFrameGateCore(holdValues: number, why?: WhyRecord) {
  const core = gateState(holdValues, why)
  const { revisions } = core
  let imageResources = 0
  const gate = joined({
    revisions,
    /** The world's record of why each image was drawn or held, which the hold writes
     *  (`../../diagnostic/why/image.ts`); absent, nothing is recorded. */
    why,
    /** Discontinuities belong to this view; continuous motion preserves image history. */
    get temporalRevision() {
      return core.own.temporalRevision
    },
    /** The drawn view's held-frame witness: each view keeps its own (`useViewHold`). */
    get hold() {
      return core.own.hold
    },
    useViewHold: (next: ViewHold | undefined) => useViewHold(core, next),
    /** Copied engine camera of the drawn view (`../backend/state/viewSwitch.ts`). Frame
     *  entry copies the host's into it, once, and everything downstream reads it. Allocated here,
     *  never per frame. */
    cam: createEngineCamera(),
    /** Quality threshold `enterFrame` has just resolved for the current frame. */
    get pixelError() {
      return core.pixelError
    },
    ...sceneSteps(core),
    /** The changes of the resources that no ray of the bounce's probes meets (`IMAGE_CAUSES`), among all `revisions.resources` counts. */
    get imageResources() {
      return imageResources
    },
    resourcesChanged(cause: number) {
      revisions.resources++
      if (IMAGE_CAUSES.has(cause)) imageResources++
      stampCause(why, cause)
    },
    /** The drawn view's target will no longer carry its held frame, or a view drawn aside's,
     *  `hold` its own (`breakHeldFrame`): that hold alone breaks, and that view's image alone
     *  names `cause`. */
    breakView: (cause: number, hold?: ViewHold) => breakView(core, cause, hold),
    /** Cuts the drawn view as a camera cut does: its histories dropped at its next image
     *  (`cutView`). */
    cutView: () => cutView(core),
    /** Keeps the frame the drawn view has just produced (`keepWebgpuFrame`), with the causes
     *  stamped so far: its next image names those stamped after. */
    keep: () => core.own.hold.keep(revisions, why?.bumps ?? 0),
    viewChanged: (
      view: Parameters<typeof viewChanged>[1],
      viewport: Parameters<typeof viewChanged>[2],
      error: number,
    ) => viewChanged(core, view, viewport, error),
    /** True when two identical frames followed each other and nothing has moved since. */
    held: () => held(core),
    enterFrame: (
      context: Parameters<typeof enterFrame>[2],
      camera: Parameters<typeof enterFrame>[3],
      viewport: Parameters<typeof enterFrame>[4],
      source: Object3D,
      drawn: FrameGateSources,
      aspect?: number,
    ) => enterFrame(core, gate.cam, context, camera, viewport, source, drawn, aspect),
  })
  return gate
}
