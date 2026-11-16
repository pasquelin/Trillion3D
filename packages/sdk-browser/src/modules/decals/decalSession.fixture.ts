// The decals in a session of the lit quad (`litSession`, `../../frame/slots/passSlot.fixture.ts`):
// a store holding one decal over the quad, the decals' passes its device recorded, its images drawn
// until what a test waits for, and what its first image recorded of them. For the decals' arrival and module tests.
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { draw, type litSession } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'

type Session = ReturnType<typeof litSession>

/** A store holding one decal over the lit quad, at its centre, that lays and emits. */
export function withSign() {
  const decals = createSceneDecalStore()
  decals.add({ id: 'sign', emissive: [1, 1, 1] })
  return decals
}

/** The decals' passes `session`'s device recorded, by their label (`decalGpu.ts`): those that laid
 *  them over the surfaces, those that added their emission. */
export function decalPasses(session: Pick<Session, 'passes'>) {
  const emitted = session.passes('Trillion3D decals emission')
  return { laid: session.passes('Trillion3D decals') - emitted, emitted }
}

/** Images of `session` drawn, a millisecond apart so what they asked lands, until `done` or two
 *  hundred of them. */
export async function drawnUntil(session: Pick<Session, 'backend'>, done: () => boolean) {
  for (let image = 0; image < 200 && !done(); image++) {
    await draw(session.backend, 1)
    await new Promise((land) => setTimeout(land, 1))
  }
}

/** What `session`'s first image recorded of the decals: images rendered — never flushed, a read
 *  being no image — until one is composed, a millisecond apart so what a frame held on waits for
 *  lands; whether one was, and the decals' passes then. One render can compose more than once (a
 *  view drawn aside for it), so the image is the first render that composes, not one composition. */
export async function firstImage(session: Pick<Session, 'backend' | 'passes' | 'drawnImages'>) {
  for (let tries = 0; tries < 200 && !session.drawnImages(); tries++) {
    session.backend.render(cameraAt(0, 5))
    if (!session.drawnImages()) await new Promise((land) => setTimeout(land, 1))
  }
  const { laid, emitted } = decalPasses(session)
  return { composed: session.drawnImages() > 0, laid, emitted }
}
