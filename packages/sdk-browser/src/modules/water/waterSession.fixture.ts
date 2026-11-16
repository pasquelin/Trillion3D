// A session of the rest grid's water scene on the kit's device
// (`restGridModuleSession.fixture.ts`): the floor, the caster and, unless left out, a single-layer
// water surface between them, under the sun, opened with `settings` over every family's default
// and not yet prepared — what its device recorded of the water's passes, the compiles its frames
// wait for on its own handle of the device, its images drawn and flushed under a still camera, and
// the page's writer of the water's switch. For the water's pass slot's tests (`waterArrival.test.ts`, `waterWanted.test.ts`).
// The device first: the kit's device loads the SDK module before any engine module.
import { gridModuleSession } from '../../frame/restGridModuleSession.fixture.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import { createExplorerRuleApi } from '../../api/ruleApi.ts'
import type { SlotGate } from '../../session/world/worldModules.ts'

/** A command of the water's passes as the kit's device records it (`render <label>`,
 *  `compute <label>`): every label of theirs begins with the shading's (`WATER_PASS`). */
const WATER_COMMAND = /^(render|compute) Trillion3D water/

/** The session of the grid's water scene (or of the same scene without its water, `water` false),
 *  opened with `settings` and, where given, a world's word on its water (`gate`), not prepared. */
export function waterSession(
  settings: Record<string, unknown> = {},
  water = true,
  gate?: SlotGate,
) {
  const members = [MEMBERS.floor(), MEMBERS.caster()]
  if (water) members.push(MEMBERS.water())
  const session = gridModuleSession(members, settings, { waterGate: gate })
  const { gpu, backend, context: opened } = session
  const rules = createExplorerRuleApi({ check: () => {}, context: opened, engine: backend })
  return {
    ...session,
    /** The commands of the water's passes the device recorded so far. */
    waterCommands: () => gpu.commands.filter((command) => WATER_COMMAND.test(command)).length,
    /** The page's word on the water's switch (`singleLayerWater`), as `world.image` writes it. */
    switchWater: (on: boolean) => rules.setSingleLayerWater('singleLayerWater', on),
  }
}
