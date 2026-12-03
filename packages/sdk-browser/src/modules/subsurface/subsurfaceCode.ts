// THE SUBSURFACE SCATTERING'S CODE, the `subsurface` family (`session/host/families.ts`): its passes,
// encoded at the `beforeSky` point, its debug views at the `overImage` point, the lighting's
// switches of it, the mapping of its pixel reading once an image is submitted, and what the module's
// stop, or a view parked or let go, gives back — as the pass slots call them once the family arrived
// (`frame/slots/run.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import {
  encodeSubsurfaceScattering,
  subsurfaceDebugSubmitted,
  subsurfaceSwitches,
} from './frame.ts'
import { releaseSubsurface, releaseSubsurfaceView } from './release.ts'
import { encodeSubsurfaceDebug } from './visualize.ts'

export const passSlot: PassSlotCode = {
  encode(rt, point, { device, encoder, cam }) {
    if (point === 'beforeSky') encodeSubsurfaceScattering(rt, encoder, cam)
    else encodeSubsurfaceDebug(rt, device, encoder, cam)
  },
  switches: subsurfaceSwitches,
  submitted: subsurfaceDebugSubmitted,
  release: releaseSubsurface,
  releaseView: releaseSubsurfaceView,
}
