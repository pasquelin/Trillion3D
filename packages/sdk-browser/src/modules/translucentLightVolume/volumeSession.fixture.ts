// A session of the rest grid's pane scene on the kit's device (`restGridModuleSession.fixture.ts`):
// the floor, the caster and, unless left out, a translucent pane lit from the translucent light
// volume (a material made in code is, `volumeAmbient`), under the sun, opened with
// `settings` over every family's default and not yet prepared — the volume's passes its device
// recorded, what the volume holds on it, the compiles its frames wait for on its own handle of the
// device, its images drawn and flushed under a still camera, and the page's writer of the volume's
// setting. For the volume's pass slot's tests.
// The device first: the kit's device loads the SDK module before any engine module.
import { gridModuleSession } from '../../frame/restGridModuleSession.fixture.ts'
import { MEMBERS } from '../../frame/restGridScenes.fixture.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { createExplorerRuleApi } from '../../api/ruleApi.ts'

/** The volume's own compute pass as the kit's device records it (`TRANSLUCENT_LIGHT_VOLUME_PASS`). */
export const VOLUME_COMMAND = 'compute Trillion3D translucent light volume'

/** Whether a resource the device made is one the volume's code holds, by its label: its textures,
 *  its frame, its lights' ranks, its marks' stand-ins, its spheres' viewers. */
const heldLabel = (label: string | undefined) =>
  !!label && label.startsWith('Trillion3D translucent light volume')

/** The session of the grid's pane scene (or of the same scene without its pane, `pane` false),
 *  opened with `settings` and `context` over its own (a world's word on the module), not
 *  prepared; its device's compiles land a task after they are asked where `later`, as a browser's
 *  do (`gateCompiles`, `auto`), at the call else, as a software adapter's. */
export function volumeSession(
  settings: Record<string, unknown> = {},
  pane = true,
  context: Partial<EngineContext> = {},
  later = false,
) {
  const members = [MEMBERS.floor(), MEMBERS.caster()]
  if (pane) members.push(MEMBERS.pane())
  const session = gridModuleSession(members, settings, context, later)
  const { gpu, backend, context: opened } = session
  const rules = createExplorerRuleApi({ check: () => {}, context: opened, engine: backend })
  return {
    ...session,
    /** The volume's passes the device recorded so far. */
    volumeCommands: () => gpu.commands.filter((command) => command === VOLUME_COMMAND).length,
    /** The volume's buffers and textures the device made and has not destroyed. */
    alive: () =>
      [...gpu.buffers, ...gpu.textures].filter(
        (resource) => heldLabel(resource.label) && !gpu.destroyed.includes(resource),
      ).length,
    /** The dispatches of the entry point `entry` the device recorded so far. */
    dispatched: (entry: string) =>
      gpu.dispatches.filter(({ entryPoint }) => entryPoint === entry).length,
    /** The page's word on the volume's setting (`translucentLightVolume`), as `world.image` writes it. */
    switchVolume: (on: boolean) => rules.setTranslucentLightVolume('translucentLightVolume', on),
    /** The page's writer of the sampled lighting's settings, as `world.image` writes them. */
    writeSampledLights: rules.setSampledLights,
  }
}

/** Images of `session` drawn a millisecond apart, so what its code asks lands, until `done` or
 *  fifty of them. */
export async function drawnUntil(session: ReturnType<typeof volumeSession>, done: () => boolean) {
  for (let image = 0; image < 50 && !done(); image++) {
    await session.draw(1)
    await new Promise((land) => setTimeout(land, 1))
  }
}
