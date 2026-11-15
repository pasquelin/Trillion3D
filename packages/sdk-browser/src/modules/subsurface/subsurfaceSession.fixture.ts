// The subsurface scattering in a session of the lit quad (`litSession`,
// `../../frame/slots/passSlot.fixture.ts`): the quad wearing a thin sheet that transmits — a surface
// whose view carries the subsurface target the passes draw over —, the scattering's passes its
// device recorded. For the scattering's arrival and module tests.
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { litSession } from '../../frame/slots/passSlot.fixture.ts'
import type { SubsurfaceGate } from './world/engine.ts'

type Session = ReturnType<typeof litSession>

/** The lit quad wearing a double-sided sheet that transmits, the module's word on it `gate`'s
 *  (none: no world, it runs). */
export const sheetSession = (gate?: SubsurfaceGate) =>
  litSession(
    gate ? { subsurfaceGate: gate } : {},
    G.standardSurface({ side: 'double', subsurfaceColor: 0x33aa22 }),
  )

/** The scattering's passes `session`'s device recorded, by their label (`SUBSURFACE_PASS`). */
export const scatterings = (session: Pick<Session, 'passes'>) =>
  session.passes('Trillion3D subsurface scattering')
