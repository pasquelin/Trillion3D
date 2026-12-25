import { IMAGE_CAUSES } from './imageCauses.ts'
import { createFrameRevisions, type FrameRevisions } from '../revisions.ts'
import { trackViewCamera } from '../view/viewCamera.ts'
import { createViewHold, type ViewHold } from '../view/viewRevision.ts'
import { createHostSceneWatch } from '../../scene/host/scan/watch.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { readCameraWorld, type ViewCamera } from '../../camera/world.ts'
import type { CutOptions } from '../../../../sdk-core/src/contracts/cutOptions.ts'
import { DEFAULT_PIXEL_ERROR } from '../../../../sdk-core/src/lod/policy.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { readScene, type FrameGateSources, type HostWrite } from './gateScene.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { stampCause, stampViewCause, type WhyRecord } from '../../diagnostic/why/record.ts'
import { settingsRevision } from '../../../../sdk-core/src/contracts/settingRules.ts'

/** THE FRAME GATE'S STATE AND ITS VIEW STEPS (`gateCore.ts`): the revisions, the drawn view's hold
 *  and frame entry; what it reads of the source graph is `gateScene.ts`. */

/** What the gate's steps share: the revisions, the drawn view's hold, the watch over the source
 *  graph, and the revisions the gate last read. */
export type GateState = {
  holdValues: number
  revisions: FrameRevisions
  own: ViewHold
  sceneWatch: ReturnType<typeof createHostSceneWatch>
  worldsRevision: number
  watchRevision: number
  pixelError: number
  /** A host write no world pass has read yet: announced by the scan, or unread when the engine
   *  wrote. */
  hostPosesOwed: boolean
  /** The scene changed shape since the last world pass — the first image, a node destroyed, an
   *  engine edit that is not a pose —: the next one walks every root. A node the host reparented
   *  walks the roots under it alone (`takeWritten`, `takeFlipped`). */
  reshaped: boolean
  /** What the last world pass read, rewritten by the next. */
  write: HostWrite
  /** The world's record of why each image was drawn, which every revision's origin stamps with
   *  its cause (`stampCause`, the view's own `stampViewCause`); absent, nothing is stamped. */
  why: WhyRecord | undefined
  /** The revision of the settings the last frame entry read (`followSettings`), `NaN` before any. */
  settings: number
  /** The resources' changes that only the image shows (`IMAGE_CAUSES`). */
  imageResources: number
}

/** The gate's state before its first frame. */
export function gateState(holdValues: number, why?: WhyRecord): GateState {
  const revisions = createFrameRevisions()
  return {
    holdValues,
    revisions,
    own: createViewHold(holdValues, revisions.view, why?.bumps ?? 0),
    sceneWatch: createHostSceneWatch(),
    worldsRevision: 0,
    watchRevision: -1,
    pixelError: 0,
    hostPosesOwed: false,
    reshaped: true,
    write: { reshaped: true, flipped: [] },
    why,
    settings: NaN,
    imageResources: 0,
  }
}

/** The resources moved, for `cause`: the drawn image reads another, and so do the bounce's probes but for what only the image shows. */
export function resourcesChanged(core: GateState, cause: number) {
  core.revisions.resources++
  if (IMAGE_CAUSES.has(cause)) core.imageResources++
  stampCause(core.why, cause)
}

/**
 * A write of any setting the frame reads, at a still view too: every writer of the session's
 * context moves the settings' revision (`settingsWritten`, `settingsRevision`) — a family's, by its
 * rules (`settingWriter`), where the value changed; the named ones (the exposure's curves and meter
 * mask, the ambient cube: `api/ruleApi.ts`) at each write, the value held included, as a cube written
 * again is meant to be captured again. Read once a frame entry, before the hold, a revision that
 * moved since the last moves the resources' — every view's image is drawn again once, its own hold
 * kept — and names `settingsWritten`. A family added to the table is covered as it is written; a
 * family's write of the value held moves nothing, and a still view pays one compare. A context
 * nothing tracks (an engine's host writing it in place) has no revision: none of its writes is told here.
 * The revision is the context's own: another world's write, on the same device too, moves another
 * context's and draws nothing here. Nothing a setting decides is shared through the device: each
 * session reads its own context, and a program a write makes a session ask is drawn by its views.
 */
function followSettings(core: GateState, context: object) {
  const revision = settingsRevision(context)
  if (revision === core.settings || Number.isNaN(revision)) return
  // The first reading has no image of the settings before it to draw again.
  if (!Number.isNaN(core.settings)) {
    core.revisions.resources++
    stampCause(core.why, CAUSE.settingsWritten)
  }
  core.settings = revision
}

/** Switches this view's hold and revision; scene/resources remain shared across all views. */
export function useViewHold(core: GateState, next: ViewHold | undefined) {
  const { revisions } = core
  const from = core.own
  from.view = revisions.view
  core.own = next ?? createViewHold(core.holdValues, revisions.view, core.why?.bumps ?? 0)
  revisions.view = core.own.view
  return from
}

/** Breaks the held image of `hold`, the drawn view's or one drawn aside, for `cause` (`CAUSE`):
 *  its view revision moves — the gate's while it is drawn, its own else — and its next image alone
 *  names `cause`. */
export function breakView(core: GateState, cause: number, hold: ViewHold = core.own) {
  if (hold === core.own) core.revisions.view++
  else hold.view++
  stampViewCause(core.why, hold.hold, cause)
}

/** A cut of the drawn view the engine asks itself (`restartImageSequences`), as a camera's own cut
 *  does at frame entry (`trackViewCamera`): its temporal revision moves, so every history of the
 *  view is dropped at its next image, and its hold breaks naming the camera cut. */
export function cutView(core: GateState) {
  core.own.temporalRevision++
  breakView(core, CAUSE.cameraCut)
}

/** Rereads this frame's view — the engine camera, the viewport when known, the quality threshold —
 *  and breaks its hold with what moved (`viewMoved`, `viewQuality`); returns true if any of its
 *  numbers moved. Its hold counts one camera move an entry (`cameraMoved`): a pose, projection or
 *  viewport moved, or the cut the entry read of its camera (`cut`, `enterFrame`), or both — a cut
 *  to another camera elsewhere is read by its cut and by its fingerprint. */
export function viewChanged(
  core: GateState,
  view: EngineCamera,
  viewport: readonly [number, number] | undefined,
  error: number,
  cut = false,
) {
  const cause = core.own.fingerprint.read(
    view,
    viewport ? viewport[0] : -1,
    viewport ? viewport[1] : -1,
    error,
  )
  if (cause >= 0) breakView(core, cause)
  if (cut || cause === CAUSE.viewMoved) core.own.hold.cameraMoved()
  return cause >= 0
}

export const held = ({ own, revisions }: GateState) => own.hold.stable && own.hold.same(revisions)

/**
 * Frame entry, in the order every engine follows, and which carries the hold verdict.
 *
 * The camera world pose, ancestors included, is resolved and copied into the engine camera
 * first and once — view, view-projection, frustum planes, eye: the view fingerprint reads it
 * (contract and guarantees: `../../camera/world.ts`). Finally the host may write the source graph
 * without going through the engine: the reread is what announces it, and it precedes the hold
 * decision.
 *
 * It reads the quality threshold (`pixelError`, `DEFAULT_PIXEL_ERROR` when the host names none),
 * the host camera — an orthographic one with the planes the context's settings and the viewport
 * name (`readCameraWorld`) —, the source graph and what to reread of it, the settings written since
 * the last entry (`followSettings`), and the aspect ratio the image is drawn at when a second view
 * renders aside at its own.
 */
export function enterFrame(
  core: GateState,
  cam: EngineCamera,
  context: { pixelError?: number } & CutOptions,
  camera: ViewCamera,
  viewport: readonly [number, number] | undefined,
  source: Object3D,
  drawn: FrameGateSources,
  aspect?: number,
) {
  readCameraWorld(cam, camera, aspect, context, viewport)
  const cut = trackViewCamera(core.own, camera, cam, viewport?.[0] ?? -1, viewport?.[1] ?? -1)
  if (cut) breakView(core, CAUSE.cameraCut)
  core.pixelError = context.pixelError ?? DEFAULT_PIXEL_ERROR
  viewChanged(core, cam, viewport, core.pixelError, cut)
  readScene(core, source, drawn)
  followSettings(core, context)
  return held(core)
}
