// The world's settings a run sets over a page's own (#1598): `--world '<json>'`, an object of the
// world's public accessors — `{"indirectLight":{…},"reflections":{…}}` —, written once the page's
// own script has run, before the warm-up, each through its accessor (`applyWorldSettings`), every
// setting of a family checked to be that family's, refused by name otherwise. One play, or a side of
// an A/B (`../report/abSides.ts`: a side that is an object is an override of the run's engine). A
// family written whole sets its other settings back to their level: an override names the page's
// own settings of that family it keeps.
import { familyOfSetting, memberOf } from '../../../packages/sdk-core/src/runtime/settingFamilies.ts'
import { applyWorldSettings } from './scenario.ts'

/** The world's settings an override writes, by accessor. */
export type WorldOverride = Record<string, unknown>

const refuse = (text: string): never => {
  throw new Error(`BENCH_WORLD_OVERRIDE: ${text}`)
}

/** Whether a word names an override (a JSON object) rather than a checkout or a commit. */
export const namesOverride = (word: string) => word.trimStart().startsWith('{')

/** `text`, an override as JSON: an object, each member's settings checked to be its family's. */
export function readOverride(text: string): WorldOverride {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return refuse(`${text}: not JSON`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    refuse(`${text}: an object of the world's settings, by accessor`)
  for (const [accessor, settings] of Object.entries(parsed as WorldOverride)) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) continue
    for (const name of Object.keys(settings)) {
      const family = familyOfSetting(name)
      const member = family && memberOf(family)
      if (member !== accessor)
        refuse(
          `world.${accessor} has no setting ${name}${member ? ` (it is world.${member}'s)` : ''}`,
        )
    }
  }
  return parsed as WorldOverride
}

/** Writes `override` into `world`, its page's script over: a member with no setter on it refused by
 *  name (`BENCH_SCENARIO`). The line a play says it in. */
export function applyOverride(world: object, override: WorldOverride) {
  applyWorldSettings(world, { world: override })
  return `world override after the page's script: ${JSON.stringify(override)}`
}
