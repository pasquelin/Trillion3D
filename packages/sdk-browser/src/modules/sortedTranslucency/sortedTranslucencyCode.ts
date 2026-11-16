// THE SORTED TRANSLUCENCY'S CODE, the `sortedTranslucency` family (`session/host/families.ts`): the
// passes that collect a pixel's layers into the image's buffers and compose them front to back onto
// the translucency target, the buffers, their grants and the combination's pipelines — called where
// the renderer called them before they moved, through the door's reading of the family
// (`./engine.ts`, `sortedTranslucencyCode`): the draw's sorting (`prepareOit`, `encodeOit`), the
// combination started after the first image (`startOitStages`), the buffers of the targets about to
// be swapped in (`oitReadyFor`, `oitBytesFor`), a barrier's and a frame's wait for the first buffers
// (`oitLanding`, `oitBuffersAwaited`) and the targets' release (`disposeOit`) —; the frame's ask of
// its combination and first buffers (`askOit`), the submit (`oitSubmitted`), a view's release
// (`releaseOitView`) and the stop's release,
// as the pass slots call them once the family arrived (`frame/slots/run.ts`). What the
// frame reads of the sorting while this is absent — the stage that collects in the blend programs,
// its layouts, the device's verdicts, the debug figures — is the blend's (`blend/oit/`): the layers
// are drawn blended, as while the combination compiles.
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { askOit } from './oitPass.ts'
import { oitSubmitted, releaseOitView } from './oitResources.ts'
import { releaseSortedTranslucency } from './release.ts'

export {
  encodeOit,
  oitBytesFor,
  oitLanding,
  oitReadyFor,
  prepareOit,
  startOitStages,
} from './oitPass.ts'
export { disposeOit, oitBuffersAwaited } from './oitResources.ts'

export const passSlot: PassSlotCode = {
  // The combination and the first buffers the next image sorts with, at each frame's entry and once
  // more at the preparation's end: the first image of a session that sorts waits for them, an image
  // after it draws the layers blended until they landed.
  ask: askOit,
  release: releaseSortedTranslucency,
  // A view parked or let go: its buffers given back, retired (a mirrored view's, parked between
  // its images, among them).
  releaseView: releaseOitView,
  // The image submitted: the copy of its demand maps, the pool sized by it a few images late.
  submitted: (rt) => oitSubmitted(rt.gpu),
}
