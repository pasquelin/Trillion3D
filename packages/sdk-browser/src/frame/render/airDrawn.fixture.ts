// The steps of the tests that draw the air (`atmosphereSwapped.test.ts`, the sky's
// `skyLandingAir.test.ts`): how many images built it, and a session lit by an atmosphere and drawn.
import { validateSceneAtmosphere } from '../../../../sdk-core/src/scene/core/atmosphere.ts'
import { draw, type litSession } from '../slots/passSlot.fixture.ts'

type Session = ReturnType<typeof litSession>

/** The images whose air was built: one compute pass of the air an image. */
export const airBuilt = ({ gpu }: Session) =>
  gpu.commands.filter((command) => command === 'compute Trillion3D air').length

/** The session lit by an atmosphere, prepared and drawn twice: its air built. */
export async function drawnWithAir({ rt, backend }: Session) {
  rt.lights.store.setEnvironment({ exposure: 1, atmosphere: validateSceneAtmosphere(true) })
  await backend.prepare()
  await draw(backend, 2)
}
