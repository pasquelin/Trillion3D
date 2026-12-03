import type { Engine } from '../../session/engine/types.ts'
import type { ViewCamera } from '../../camera/world.ts'

/** A capture of the session, bottom row first, at the canvas's size; in reference mode the reference
 *  image, refused by name where `size` asks another (`../reference/referenceCapture.ts`). */
type SessionCapture = (size?: { width: number; height: number }) => Promise<Uint8Array>

/** What the session reads of its engine directly: its images. */
export function engineReads(engine: Engine, check: () => void, camera: ViewCamera) {
  /** The session's current image: the engine reads its GPU image back itself — the one its last
   *  flush read when it is still current, else one texture copy into a mapped buffer, awaited
   *  without stalling a frame. */
  const capture: SessionCapture = async () => (check(), engine.capture())
  return {
    capture,
    /** The composed image of the session's camera — or of `view`, a camera of the capture's own
     *  (`capture.model`) — at `width × height`, bottom row first, drawn OFFSCREEN in a view of the
     *  engine's own at that size: the page's canvas keeps its size and its image. */
    captureView: async (width: number, height: number, view = camera) => (
      check(),
      engine.captureColorView(view, { width, height })
    ),
  }
}
