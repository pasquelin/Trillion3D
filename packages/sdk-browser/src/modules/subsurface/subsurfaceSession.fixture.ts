// The subsurface scattering in a session of the lit quad (`litSession`,
// `../../frame/slots/passSlot.fixture.ts`): the quad wearing a thin sheet that transmits — a surface
// whose view carries the subsurface target the passes draw over —, the scattering's passes its
// device recorded, and a still view's images. For the scattering's tests.
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { draw, litSession } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import type { SlotGate } from '../../session/world/worldModules.ts'
import { createSubsurfaceGate } from './world/engine.ts'

type Session = ReturnType<typeof litSession>

/** The lit quad wearing a double-sided sheet that transmits, the module's word on it `gate`'s
 *  (none: no world, it runs). Its context tracked before its first image, as a session's engine
 *  tracks its own (`session/engine.ts`): a write told of it (`settingsWritten`) — the module's stop
 *  or start among them — draws a view at rest again, where an untracked one moves no revision. */
export function sheetSession(gate?: SlotGate) {
  const session = litSession(
    gate ? { subsurfaceGate: gate } : {},
    G.standardSurface({ side: 'double', subsurfaceColor: 0x33aa22 }),
  )
  trackSettings(session.rt.context)
  return session
}

/** The sheet's session under a gate of its own whose word is off, and that gate, for a test to turn
 *  it on. */
export function sheetSessionOff() {
  const gate = createSubsurfaceGate()
  gate.drawn = false
  return { gate, session: sheetSession(gate) }
}

/** The scattering's passes `session`'s device recorded, by their label (`SUBSURFACE_PASS`). */
export const scatterings = (session: Pick<Session, 'passes'>) =>
  session.passes('Trillion3D subsurface scattering')

/** The one pose of a still view. */
const STILL = cameraAt(0, 5)

/** An image of `session` from the still pose, drawn and flushed. */
export async function drawStill(session: Pick<Session, 'backend'>) {
  session.backend.render(STILL)
  await session.backend.flush()
}

/** Images of `session` drawn from the still pose until one is held — the view at rest, nothing to
 *  draw again — or two hundred of them; whether one was. */
export async function heldStill(session: Pick<Session, 'backend' | 'drawnImages'>) {
  for (let image = 0; image < 200; image++) {
    const drawn = session.drawnImages()
    await drawStill(session)
    if (session.drawnImages() === drawn) return true
  }
  return false
}

/** Images of `session` drawn and flushed by `image` (one more of its camera by default), a
 *  millisecond apart so what they asked lands — the code, the targets made again with the subsurface
 *  target, the programs —, until the scattering is drawn or fifty of them; whether it was. */
export async function scatteredUntilDrawn<S extends Pick<Session, 'backend' | 'passes'>>(
  session: S,
  image: (session: S) => Promise<unknown> = (drawn) => draw(drawn.backend, 1),
) {
  const before = scatterings(session)
  for (let at = 0; at < 50 && scatterings(session) === before; at++) {
    await image(session)
    await new Promise((land) => setTimeout(land, 1))
  }
  return scatterings(session) > before
}
