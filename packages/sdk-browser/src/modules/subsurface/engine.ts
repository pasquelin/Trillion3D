// The subsurface scattering's door to the renderer: what it reads of the module while its code may
// be absent — its row of the pass slots (`SUBSURFACE_SLOT`), decided by the module's word, the
// settings and the view's surfaces (`./wanted.ts`). Its code — the passes, their programs, the
// view's state and the debug views — is the `subsurface` family's (`./subsurfaceCode.ts`), fetched
// by the first image that wants it. What the lighting reads of the scattering whatever the module
// says — the lit programs' hook, the profiles the materials name and the lights read, the view's
// settings — is no part of it (`lighting/subsurfaceProfile/`).
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { subsurfaceWanted } from './wanted.ts'

/** The subsurface scattering's row of the pass slots: its passes drawn at the `beforeSky` point, its
 *  debug views at the `overImage` point, the lighting's switches of it its code's to set
 *  (`PassSlotCode.switches`) — none while it is absent, a surface of the model then lit as a plain
 *  one. It fills no resource of the lit program, owes no settling and publishes no metric. */
export const SUBSURFACE_SLOT: PassSlot = {
  family: 'subsurface',
  points: ['beforeSky', 'overImage'],
  wanted: subsurfaceWanted,
}
