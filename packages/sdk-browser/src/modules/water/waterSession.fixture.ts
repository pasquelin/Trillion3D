// A session of the rest grid's water scene on the kit's device
// (`restGridModuleSession.fixture.ts`): the floor, the caster and, unless left out, a thin water surface between them, under the sun, opened with `settings` over every family's default
// and not yet prepared — what its device recorded of the water's passes, the compiles its frames
// wait for on its own handle of the device, its images drawn and flushed under a still camera, and
// the page's writer of the water's switch. For the water's pass slot's tests (`waterArrival.test.ts`, `waterWanted.test.ts`).
// The device first: the kit's device loads the SDK module before any engine module.
import { memberSession } from '../../frame/restGridModuleSession.fixture.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { SlotGate } from '../../session/world/worldModules.ts'

/** A command of the water's passes as the kit's device records it (`render <label>`,
 *  `compute <label>`): every label of theirs begins with the shading's (`WATER_PASS`). */
const WATER_COMMAND = /^(render|compute) Trillion3D water/

/** The water of the grid, a small one in the middle of its view: of the size whose passes keep to the tiles it covers (`drawsOverTiles`). */
export const pond = () => ({
  ...MEMBERS.water(),
  corners: MEMBERS.water().corners.map((c, i) => (i % 3 === 2 ? c : c * POND)),
})
const POND = 0.25

/** The session of the grid's water scene (or of the same scene without its water, `water` false),
 *  opened with `settings` and, where given, a world's word on its water (`gate`) and what `context` says of the
 *  session (its display, its render scale), not prepared; its water `surface`, a pond unless said. */
export function waterSession(
  settings: Record<string, unknown> = {},
  water = true,
  gate?: SlotGate,
  context: Partial<EngineContext> = {},
  surface: typeof MEMBERS.water = pond,
) {
  const session = memberSession(surface, water, settings, { waterGate: gate, ...context })
  const { gpu, rules } = session
  return {
    ...session,
    /** The commands of the water's passes the device recorded so far. */
    waterCommands: () => gpu.commands.filter((command) => WATER_COMMAND.test(command)).length,
    /** The page's word on the water's switch (`thinWater`), as `world.image` writes it. */
    switchWater: (on: boolean) => rules.setThinWater('thinWater', on),
  }
}
