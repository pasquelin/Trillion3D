// THE PLANAR REFLECTIONS' CODE, the `planarReflections` family (`session/host/families.ts`): the
// mirrored views drawn before the main view, each from the camera reflected across its plane, their
// lit images prefiltered into the reflection images, and those laid over the reflection the opaque
// surfaces read; what a mirror in view says to a reference, and what it shows; the session's close of them; and what
// the module's stop gives back, as the pass slots call it once the family arrived
// (`frame/slots/run.ts`). Their row stands at no point of an image: the renderer calls the rest
// where it called it before it moved, through the door (`./engine.ts`), nothing while this is
// absent — the image a scene holding no planar reflection draws.
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { releasePlanarReflections } from './encodePlanarReflection.ts'

export {
  disposePlanarReflections,
  encodePlanarReflections,
  planarMirrorInView,
  renderPlanarReflections,
} from './encodePlanarReflection.ts'

export { mirrorSight } from './mirrorSight.ts'

export const passSlot: PassSlotCode = {
  release: releasePlanarReflections,
}
