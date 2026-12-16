import { createViewFingerprint } from './viewFingerprint.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { ViewCamera } from '../../camera/world.ts'
import { createFrameHold } from '../revisions.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { createCameraJump } from '../../camera/cameraJump.ts'

/**
 * Origin of the view revision. The camera is not written by the engine: the host hands it over
 * every frame. Comparing the sixteen view numbers and those of the projection, the resolution and
 * the quality threshold IS therefore the origin of the change, just as a `setTransform` is for the
 * scene.
 *
 * View, projection, near plane and viewport are the fingerprint (`viewFingerprint.ts`); far-plane
 * range and the quality threshold belong only to the hold.
 */
function createViewRevision() {
  const fingerprint = createViewFingerprint()
  // `NaN` never equals `cam.far`: the first read always counts as a motion.
  let far = NaN,
    quality = NaN
  return {
    same: fingerprint.same,
    /** Rereads this frame's view and returns what moved (`CAUSE`), which the gate's view
     *  revision follows at frame entry (`viewChanged`, `enterFrame`): the pose, the projection or
     *  the viewport (`viewMoved`),
     *  else the depth range or the quality threshold (`viewQuality`); -1 nothing. */
    read(cam: EngineCamera, viewportWidth: number, viewportHeight: number, pixelError: number) {
      // The camera pose, ancestors included, is the one frame entry has just copied: every entry
      // calls `readCameraWorld` before this read, and nothing else enters here. That is the order the contract (`../../camera/world.ts`) guarantees, and it is
      // by this fingerprint alone that a pose decides to hold or replay a frame.
      const same = fingerprint.same(cam, viewportWidth, viewportHeight)
      if (same && far === cam.far && quality === pixelError) return -1
      fingerprint.keep(cam, viewportWidth, viewportHeight)
      far = cam.far
      quality = pixelError
      return same ? CAUSE.viewQuality : CAUSE.viewMoved
    },
  }
}

/** One view's hold, which the frame gate holds while that view is drawn (`../gate/gateCore.ts`): its view
 *  fingerprint, its view revision and the frame it last kept, none yet, `seenAt` the causes
 *  stamped so far (`createFrameHold`), which counts its camera's moves read at frame entry
 *  (`cameraMoved`, `viewChanged`): its pose, projection or viewport, or a cut of it, never the
 *  quality threshold nor a view the engine replaced (a mirror, the sky meshes, a shadow setting); `jump`, whether its
 *  camera was put elsewhere since the last frame entry (`createCameraJump`). */
export type ViewHold = ReturnType<typeof createViewHold>
export const createViewHold = (values: number, view: number, seenAt: number) => ({
  fingerprint: createViewRevision(),
  hold: createFrameHold(values, seenAt),
  view,
  camera: undefined as ViewCamera | undefined,
  cameraRevision: 0,
  jump: createCameraJump(),
  /** The projection's clip-w weight its last image was drawn under (`EngineCamera.perspective`). */
  perspective: 1,
  temporalRevision: 0,
})
